/**
 * Turns a spoken activity into values for the Log activity form (29 Dec 2026), for example
 * "Today first half, authority visit for the fire NOC milestone, met the officer, status in progress".
 * Works only from the lists the form already has and never guesses between two matches: what is unclear
 * comes back in `unclear` for the person to pick. It fills the form; the person checks it and saves.
 */
import { peopleNames } from "@/lib/liaison/authority-people";
import { LEAVE_SESSION_TEXT } from "@/lib/liaison/session-notes";

export interface ActivityVoiceLists {
  today: string;
  projects: { id: string; name: string }[];
  milestones: { id: string; project_id: string; case_no: string; title: string; is_closed: boolean }[];
  stages: { id: string; case_id: string; seq: number; name: string; is_closed: boolean }[];
  statuses: string[];
  categories: string[];
  contacts: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  /** What the form shows now, so "first half" alone still finds the milestone in the picked project. */
  project_id?: string;
  case_id?: string;
}

export type VoiceSession = "h1" | "h2" | "fd";
export interface ActivityVoiceResult {
  date?: string;
  project_id?: string;
  case_id?: string;
  stage_id?: string;
  status?: string;
  department_ids?: string[];
  /** What was heard for each part of the day. `people` are the authority people named in it, separated by commas. */
  sessions: Partial<Record<VoiceSession, { category: string; note: string; people?: string }>>;
  /** Form fields that were filled, in form order. */
  filled: string[];
  /** One plain sentence for each thing the person still has to pick or say. */
  unclear: string[];
}

interface Word {
  w: string;
  start: number;
  end: number;
  used: boolean;
}

const NUMBER_WORDS: Record<string, string> = { "1st": "first", "2nd": "second", "3rd": "third" };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** Words that say nothing about which milestone, stage or person is meant. */
const FILLER = new Set("a an the for of on in at to with and is was my our this that from by about regarding".split(" "));
const TITLES = new Set("mr mrs ms miss shri smt sir madam dr officer".split(" "));

/** Other ways to say the built-in categories. Used only for a category that is in the master. */
const CATEGORY_WORDS: Record<string, string[]> = {
  "authority visit": [
    "visited office", "office visit", "site visit", "authority office", "personal visit",
    "follow up visit", "department visit", "dept visit", "sra visit", "bmc visit",
    "mcgm visit", "mhada visit", "mmrda visit", "collector visit", "moef visit",
    "met officer", "met the officer", "in person", "went to", "visited", "visit",
    // Marathi (Romanized + Devanagari)
    "karyalay bhet", "adhikari bhet", "bhet ghetli", "bhet dilli", "bhetlo", "bhetli", "bhet",
    "कार्यालय भेट", "अधिकारी भेट", "भेट घेतली", "भेट दिली", "भेटलो", "भेट",
  ],
  "phone follow up": [
    "follow up call", "reminder call", "conference call", "con call", "call back",
    "phone call", "telephonic", "spoke with", "spoke to", "talked with", "talked to",
    "follow up", "followup", "called", "phoned", "telephone", "phone", "call",
    // Marathi (Romanized + Devanagari)
    "phone kela", "call kela", "bolne zale", "bollo", "boli",
    "फोनवर बोलणे", "फोन केला", "कॉल केला", "बोलणे झाले", "बोललो", "फॉलो अप",
  ],
  "email letter": [
    "sent email", "sent mail", "sent letter", "reminder letter", "reply letter",
    "drafted letter", "draft letter", "written letter", "correspondence",
    "e mail", "emailed", "mailed", "email", "mail", "letter", "notice",
    // Marathi (Romanized + Devanagari)
    "email pathavla", "mail pathavla", "patra pathavle", "patra dille",
    "ईमेल पाठवला", "मेल पाठवला", "पत्र पाठवले", "पत्र दिले", "पत्रव्यवहार",
  ],
  "internal meeting": [
    "internal discussion", "review meeting", "status meeting", "team meeting",
    "hod meeting", "discussion", "briefing", "kickoff", "meeting", "met internally",
    // Marathi (Romanized + Devanagari)
    "antargat baithak", "baithak", "charcha",
    "अंतर्गत बैठक", "बैठक", "चर्चा", "मीटिंग",
  ],
  "document submission": [
    "hard copy submitted", "soft copy submitted", "application submitted", "proposal submitted",
    "re submitted", "resubmitted", "resubmission", "handed over", "submitted",
    "submission", "submit", "inwarded", "inward", "dispatched", "delivered",
    "uploaded", "upload", "filed", "filing", "applied",
    // Marathi (Romanized + Devanagari)
    "kagadpatre dilli", "kagadpatre jama", "file dilli", "file jama", "jama kele", "arj kela",
    "कागदपत्रे सादर", "कागदपत्रे दिली", "फाइल सादर", "फाइल दिली", "फाइल जमा", "सादर केले", "जमा केले", "अर्ज केला",
  ],
};
const LEAVE_WORDS = [
  "on leave", "took leave", "taking leave", "taken leave", "half day leave",
  "sick leave", "casual leave", "planned leave", "chhutti", "absent", "leave",
  // Marathi (Romanized + Devanagari)
  "rajevar", "raja", "sutti", "रजेवर", "रजा", "सुट्टी",
];

const split = (text: string): Word[] => {
  const out: Word[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    const w = m[0].toLowerCase();
    out.push({ w: NUMBER_WORDS[w] || w, start: m.index!, end: m.index! + m[0].length, used: false });
  }
  // "N O C" and "n.o.c." are heard for NOC
  const joined: Word[] = [];
  for (const x of out) {
    const prev = joined[joined.length - 1];
    if (prev && /^\p{L}$/u.test(x.w) && /^\p{L}+$/u.test(prev.w) && spelled.has(prev)) {
      prev.w += x.w;
      prev.end = x.end;
    } else {
      joined.push(x);
      if (/^\p{L}$/u.test(x.w) && x.w !== "a") spelled.add(x);
    }
  }
  return joined;
};
const spelled = new WeakSet<Word>();
const plain = (text: string) => split(text).map((x) => x.w);

/** Where these words stand next to each other, or -1. */
function findRun(words: Word[], run: string[], from = 0, to = words.length): number {
  if (!run.length) return -1;
  for (let i = from; i + run.length <= to; i++) {
    if (run.every((r, k) => words[i + k].w === r)) return i;
  }
  return -1;
}
const use = (words: Word[], from: number, to: number) => {
  for (let i = Math.max(0, from); i < Math.min(words.length, to); i++) words[i].used = true;
};

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "27-12-2026", "27/12/26" or "2026-12-27". */
function readNumericDate(text: string, words: Word[]): string | undefined {
  const m = /(?<!\d)(?:(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|\d\d)|(20\d\d)-(\d{2})-(\d{2}))(?!\d)/.exec(text);
  if (!m) return undefined;
  const [y, mo, d] = m[4] ? [m[4], m[5], m[6]] : [m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]];
  const date = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const real = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== date) return undefined;
  words.forEach((x, i) => {
    if (x.start < m.index || x.end > m.index + m[0].length) return;
    x.used = true;
    if (["on", "for", "dated"].includes(words[i - 1]?.w)) words[i - 1].used = true;
  });
  return date;
}

function readDate(words: Word[], today: string): string | undefined {
  const phrases: [string, number][] = [
    ["day before yesterday", -2],
    ["day before", -2],
    ["parso", -2],
    ["parva", -2],
    ["परवा", -2],
    ["yesterday", -1],
    ["kaal", -1],
    ["kal", -1],
    ["काल", -1],
    ["today", 0],
    ["aaj", 0],
    ["आज", 0],
  ];
  for (const [phrase, delta] of phrases) {
    const run = phrase.split(" ");
    const i = findRun(words, run);
    if (i >= 0) {
      use(words, i, i + run.length);
      return addDays(today, delta);
    }
  }
  for (let i = 0; i < words.length; i++) {
    const month = MONTHS.findIndex((m) => words[i].w === m || (m.length > 3 && words[i].w === m.slice(0, 3)));
    if (month < 0) continue;
    const day = (x?: Word) => {
      const word = x ? { first: "1", second: "2", third: "3" }[x.w] || x.w : "";
      const n = /^\d{1,2}(st|nd|rd|th)?$/.test(word) ? parseInt(word, 10) : 0;
      return n >= 1 && n <= 31 ? n : 0;
    };
    let from = i - 1;
    if (words[from]?.w === "of") from -= 1;
    const before = day(words[from]);
    const n = before || day(words[i + 1]);
    if (!n) continue;
    let end = before ? i + 1 : i + 2;
    let year = Number(today.slice(0, 4));
    const said = /^20\d\d$/.test(words[end]?.w || "") ? Number(words[end].w) : 0;
    const iso = (y: number) => `${y}-${String(month + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
    if (said) {
      year = said;
      end += 1;
    } else if (iso(year) > today) year -= 1; // An activity is something already done
    const date = iso(year);
    if (addDays(date, 0) !== date) return undefined;
    let start = before ? from : i;
    if (["on", "for", "dated"].includes(words[start - 1]?.w)) start -= 1;
    use(words, start, end);
    return date;
  }
  return undefined;
}

type Found<T> = { item: T; from: number; to: number } | { several: true; said: string } | null;

/**
 * The item a person named next to the cue word ("fire NOC milestone", "milestone fire NOC"), or, with no
 * cue, one whose whole name was spoken. More than one possible item is reported, never picked.
 */
function findNamed<T>(words: Word[], cues: string[], items: T[], nameOf: (x: T) => string, isOpen: (x: T) => boolean = () => true): Found<T> {
  const named = items.map((item) => ({ item, name: plain(nameOf(item)) })).filter((x) => x.name.length);
  let whole: { item: T; from: number; to: number } | null = null;
  let tie = false;
  for (const { item, name } of named) {
    const i = findRun(words, name);
    if (i < 0) continue;
    const size: number = whole ? whole.to - whole.from : 0;
    if (name.length > size) {
      whole = { item, from: i, to: i + name.length };
      tie = false;
    } else if (name.length === size) {
      // The same name twice: an open one wins over a closed one
      if (isOpen(item) && !isOpen(whole!.item)) whole = { item, from: i, to: i + name.length };
      else if (isOpen(item) || !isOpen(whole!.item)) tie = true;
    }
  }
  if (whole && !tie) return whole;
  if (whole && tie) return { several: true, said: words.slice(whole.from, whole.to).map((x) => x.w).join(" ") };

  for (let c = 0; c < words.length; c++) {
    if (!cues.includes(words[c].w)) continue;
    // Longest phrase first, before the cue and then after it. Every word that matters must be in the name.
    const spans: [number, number][] = [];
    for (let n = 6; n >= 1; n--) if (c - n >= 0) spans.push([c - n, c]);
    for (let n = 6; n >= 1; n--) if (c + 1 + n <= words.length) spans.push([c + 1, c + 1 + n]);
    for (const [a, b] of spans) {
      const part = words.slice(a, b);
      if (part.some((x) => x.used)) continue;
      const said = part.map((x) => x.w).filter((w) => !FILLER.has(w));
      if (!said.length || FILLER.has(part[0].w) || FILLER.has(part[part.length - 1].w)) continue;
      if (!said.some((w) => w.length >= 3)) continue;
      const all = named.filter((x) => said.every((w) => x.name.includes(w)));
      const open = all.filter((x) => isOpen(x.item));
      const hits = open.length ? open : all;
      if (hits.length === 1) return { item: hits[0].item, from: a, to: b };
      if (hits.length > 1) return { several: true, said: said.join(" ") };
    }
  }
  return null;
}

/** Marks the name, its cue word and the small words in front ("for the … milestone") as understood. */
function useNamed(words: Word[], from: number, to: number, cues: string[]) {
  let a = from;
  let b = to;
  if (cues.includes(words[b]?.w)) b += 1;
  if (cues.includes(words[a - 1]?.w)) a -= 1;
  while (a > 0 && ["for", "the", "of", "on", "in", "at", "to", "under", "project", "named", "called"].includes(words[a - 1].w) && !words[a - 1].used) a -= 1;
  use(words, a, b);
}

const SESSION_RUNS: [VoiceSession, string][] = [
  ["h1", "first half"],
  ["h1", "first session"],
  ["h1", "before lunch"],
  ["h1", "pre lunch"],
  ["h1", "half 1"],
  ["h1", "h1"],
  ["h1", "morning"],
  ["h1", "subah"],
  ["h1", "pahila bhag"],
  ["h1", "pahilya ardhya"],
  ["h1", "pahila ardh"],
  ["h1", "sakali"],
  ["h1", "sakaal"],
  ["h1", "पहिला भाग"],
  ["h1", "पहिल्या अर्ध्या"],
  ["h1", "पहिला अर्ध"],
  ["h1", "जेवणापूर्वी"],
  ["h1", "सकाळी"],
  ["h1", "सकाळ"],
  ["h2", "second half"],
  ["h2", "second session"],
  ["h2", "after lunch"],
  ["h2", "post lunch"],
  ["h2", "half 2"],
  ["h2", "h2"],
  ["h2", "afternoon"],
  ["h2", "evening"],
  ["h2", "dopahar"],
  ["h2", "shaam"],
  ["h2", "dusra bhag"],
  ["h2", "dusrya ardhya"],
  ["h2", "dusra ardh"],
  ["h2", "sandhyakali"],
  ["h2", "dupari"],
  ["h2", "dupar"],
  ["h2", "दुसरा भाग"],
  ["h2", "दुसऱ्या अर्ध्या"],
  ["h2", "दुसरा अर्ध"],
  ["h2", "जेवणानंतर"],
  ["h2", "संध्याकाळी"],
  ["h2", "दुपारी"],
  ["h2", "दुपार"],
  ["fd", "full day"],
  ["fd", "whole day"],
  ["fd", "entire day"],
  ["fd", "all day"],
  ["fd", "complete day"],
  ["fd", "pura din"],
  ["fd", "purna divas"],
  ["fd", "sampurna divas"],
  ["fd", "akha divas"],
  ["fd", "पूर्ण दिवस"],
  ["fd", "संपूर्ण दिवस"],
  ["fd", "आखा दिवस"],
];

/** What is left of a part of the sentence, as a note. */
function leftOver(text: string, words: Word[]): string {
  let out = "";
  let run: Word[] = [];
  const flush = () => {
    if (run.length) out += `${out ? ", " : ""}${text.slice(run[0].start, run[run.length - 1].end)}`;
    run = [];
  };
  for (const x of words) {
    if (x.used) flush();
    else run.push(x);
  }
  flush();
  const pieces = out
    .split(/\s*[,.;]\s*/)
    .map((p) => {
      let t = p.trim();
      for (let prev = ""; prev !== t; ) {
        prev = t;
        t = t.replace(/^(and|also|then|with|for|the|of|on|in|at|to|is|was|a|an|i|we|about|regarding)(\s+|$)/i, "").replace(/(^|\s+)(and|also|then|with|for|the|of|on|in|at|to|is|was|a|an|i|we|about|regarding)$/i, "").trim();
      }
      // "I met …" keeps its meaning without the "I"
      return t;
    })
    .filter(Boolean);
  const note = pieces.join(", ");
  return note ? note[0].toUpperCase() + note.slice(1) : "";
}

/** Words that end a list of names: what comes next is another field. */
const NAME_STOP = new Set(
  "status milestone milestones project stage stages category department departments dept internal date note notes remark remarks first second full half day morning afternoon met visited submitted discussed called sent received gave asked said told regarding about today yesterday next copy new add sir madam".split(" ")
);
const NAME_TITLES = new Set("mr mrs ms miss shri smt dr".split(" "));

/**
 * The authority people that were named: after "authority person", with a title ("Mr Kadam", "Patil sir"),
 * or by a full name from the Authority contacts master. Names with a title stay in the note as well,
 * because they are part of what happened.
 */
function readPeopleSaid(text: string, words: Word[], contacts: { id: string; name: string }[]): { name: string; at: number }[] {
  const found: { name: string; at: number }[] = [];
  const raw = (a: number, b: number) => text.slice(words[a].start, words[b - 1].end);
  const capital = (i: number) => /^\p{Lu}/u.test(text[words[i].start]);
  const gap = (i: number) => (words[i + 1] ? text.slice(words[i].end, words[i + 1].start) : "");
  const taken = new Set<number>();
  /** The end of one name that starts here: up to three words, cut by a comma, "and" or the next field. */
  const nameEnd = (from: number) => {
    let to = from;
    while (to < words.length && to - from < 4 && !words[to].used && !FILLER.has(words[to].w) && !NAME_STOP.has(words[to].w) && !/^\d+$/.test(words[to].w)) {
      to += 1;
const after = gap(to - 1);
      if (/[,;:|\n]/.test(after) || (after.includes(".") && !NAME_TITLES.has(words[to - 1].w))) break;
    }
    return to;
  };

  for (let i = 0; i < words.length; i++) {
    const cue = words[i].w === "authority" && /^(person|persons|people|name|names|officer|officers)$/.test(words[i + 1]?.w || "") && !words[i].used;
    if (!cue) continue;
    let j = i + 2;
    while (["is", "was", "are", "were", "name", "names"].includes(words[j]?.w)) j += 1;
    let any = false;
    while (j < words.length) {
      const to = nameEnd(j);
      if (to === j) break;
      found.push({ name: raw(j, to), at: i });
      for (let k = j; k < to; k++) taken.add(k);
      any = true;
      j = to;
      if (["and", "comma"].includes(words[j]?.w)) {
        j += 1;
        continue;
      }
      // After a comma the list goes on only with something that looks like a name
      if (!/,/.test(gap(j - 1)) || !words[j] || !(NAME_TITLES.has(words[j].w) || (capital(j) && nameEnd(j) - j <= 3 && Array.from({ length: nameEnd(j) - j }, (_, k) => capital(j + k)).every(Boolean)))) break;
    }
    if (any) use(words, i, j);
  }

  for (let i = 0; i < words.length; i++) {
    if (taken.has(i)) continue;
    if (NAME_TITLES.has(words[i].w) && words[i + 1] && !taken.has(i + 1) && !FILLER.has(words[i + 1].w) && !NAME_STOP.has(words[i + 1].w)) {
      const to = words[i + 2] && !/[,;:|\n]/.test(gap(i + 1)) && capital(i + 1) && capital(i + 2) && !FILLER.has(words[i + 2].w) && !NAME_STOP.has(words[i + 2].w) ? i + 3 : i + 2;
      found.push({ name: raw(i, to), at: i });
      for (let k = i; k < to; k++) taken.add(k);
    } else if (["sir", "madam"].includes(words[i].w) && i > 0 && !taken.has(i - 1) && words[i - 1].w.length >= 3 && !words[i - 1].used && !FILLER.has(words[i - 1].w) && !NAME_STOP.has(words[i - 1].w)) {
      found.push({ name: raw(i - 1, i + 1), at: i - 1 });
      taken.add(i - 1);
      taken.add(i);
    }
  }
  for (const c of contacts) {
    const name = plain(c.name).filter((w) => !TITLES.has(w));
    const at = name.length > 1 ? findRun(words, name) : -1;
    if (at >= 0 && !Array.from({ length: name.length }, (_, k) => at + k).some((k) => taken.has(k))) found.push({ name: c.name, at });
  }
  return found.map((x) => ({ ...x, name: x.name.replace(/\s+/g, " ").trim() })).sort((a, b) => a.at - b.at);
}

export function parseActivitySpeech(speech: string, lists: ActivityVoiceLists): ActivityVoiceResult {
  const text = speech.trim();
  const words = split(text);
  const out: ActivityVoiceResult = { sessions: {}, filled: [], unclear: [] };
  if (!words.length) return out;

  // Sessions first, because "first half" and "second half" also cut the sentence into parts.
  const marks: { key: VoiceSession; from: number; to: number }[] = [];
  for (const [key, phrase] of SESSION_RUNS) {
    const run = phrase.split(" ");
    for (let i = findRun(words, run); i >= 0; i = findRun(words, run, i + 1)) {
      if (words[i].used) continue;
      use(words, i, i + run.length);
      marks.push({ key, from: i, to: i + run.length });
    }
  }
  marks.sort((a, b) => a.from - b.from);

  // "Date: …", "Note: …" and "Remark: …" in pasted text are labels, not part of the note
  words.forEach((x) => {
    if (["date", "note", "notes", "remark", "remarks"].includes(x.w) && /^\s*[:=]/.test(text.slice(x.end))) x.used = true;
  });
  out.date = readNumericDate(text, words) || readDate(words, lists.today);

  // Status: "status in progress", "status should be done", "mark it as done", "update to completed"
  const STATUS_ALIASES: Record<string, string[]> = {
    done: ["completed", "complete", "finished", "closed", "purn zale", "purna", "zale", "पूर्ण झाले", "पूर्ण", "झाले"],
    "in progress": ["ongoing", "started", "wip", "inprogress", "chalu ahe", "chalu", "चालू आहे", "चालू"],
    "on hold": ["hold", "paused", "stalled", "thambavle", "thambavla", "थांबवले", "होल्ड"],
    open: ["pending", "not started", "baki", "बाकी", "प्रलंबित"],
  };
  const names = [...lists.statuses].sort((a, b) => b.length - a.length);
  const matchStatus = (at: number): { name: string; len: number } | null => {
    for (const n of names) {
      const p = plain(n);
      if (findRun(words, p, at, at + p.length) === at) return { name: n, len: p.length };
    }
    for (const n of names) {
      const aliases = STATUS_ALIASES[plain(n).join(" ")] || [];
      for (const a of aliases) {
        const p = a.split(" ");
        if (findRun(words, p, at, at + p.length) === at) return { name: n, len: p.length };
      }
    }
    return null;
  };
  for (let i = 0; i < words.length && !out.status; i++) {
    if (!["status", "mark", "update", "set"].includes(words[i].w)) continue;
    let j = i + 1;
    while (j < words.length && ["is", "as", "to", "should", "be", "it", "the", "now", "changed", "will"].includes(words[j].w)) j += 1;
    const hit = matchStatus(j);
    if (hit) {
      out.status = hit.name;
      const lead = ["milestone", "stage", "and", "the"];
      let a = i;
      while (a > 0 && lead.includes(words[a - 1].w) && !words[a - 1].used && words[i].w === "status") a -= 1;
      // "for the fire NOC milestone status in progress": the milestone word belongs to the name
      if (a < i && words[a].w === "the" && words[a - 1] && !words[a - 1].used) a = i;
      if (a < i && ["milestone", "stage"].includes(words[a].w) && a > 0 && !words[a - 1].used) a = i;
      use(words, a, j + hit.len);
    } else if (words[i].w === "status") {
      out.unclear.push("The status was not understood. Pick it in the form.");
      break;
    }
  }

  // Project, then a milestone in it, then a stage of that milestone
  const project = findNamed(words, ["project"], lists.projects, (p) => p.name);
  if (project && "item" in project) {
    out.project_id = project.item.id;
    useNamed(words, project.from, project.to, ["project"]);
  } else if (project) out.unclear.push(`More than one project matches "${project.said}". Pick the project in the form.`);

  const cues = ["milestone", "milestones"];
  // "MS-0007": its number names a milestone on its own
  const numbered = lists.milestones.find((m) => plain(m.case_no).length > 1 && findRun(words, plain(m.case_no)) >= 0);
  const isOpen = (x: { is_closed: boolean }) => !x.is_closed;
  const inProject = (id?: string) => lists.milestones.filter((m) => m.project_id === id);
  const numberAt = numbered ? findRun(words, plain(numbered.case_no)) : -1;
  let milestone: Found<(typeof lists.milestones)[number]> = numbered ? { item: numbered, from: numberAt, to: numberAt + plain(numbered.case_no).length } : null;
  if (!milestone) milestone = findNamed(words, cues, out.project_id ? inProject(out.project_id) : inProject(lists.project_id), (m) => m.title, isOpen);
  if (!milestone && !out.project_id) milestone = findNamed(words, cues, lists.milestones, (m) => m.title, isOpen);
  if (milestone && "item" in milestone && milestone.item.is_closed) {
    out.unclear.push(`The milestone "${milestone.item.title}" is closed, so it was not picked.`);
    useNamed(words, milestone.from, milestone.to, cues);
  } else if (milestone && "item" in milestone) {
    out.case_id = milestone.item.id;
    if (!out.project_id) out.project_id = milestone.item.project_id;
    useNamed(words, milestone.from, milestone.to, cues);
  } else if (milestone) out.unclear.push(`More than one milestone matches "${milestone.said}". Pick the milestone in the form.`);
  else if (words.some((x) => cues.includes(x.w) && !x.used)) out.unclear.push("The milestone was not found in the open milestones. Pick it in the form.");

  const caseId = out.case_id || (out.project_id && out.project_id !== lists.project_id ? undefined : lists.case_id);
  const stageCues = ["stage", "stages"];
  const stage = caseId ? findNamed(words, stageCues, lists.stages.filter((s) => s.case_id === caseId), (s) => s.name, isOpen) : null;
  if (stage && "item" in stage && stage.item.is_closed) {
    out.unclear.push(`The stage "${stage.item.name}" is closed, so it was not picked.`);
    useNamed(words, stage.from, stage.to, stageCues);
  } else if (stage && "item" in stage && !words.slice(stage.from, stage.to).some((x) => x.used)) {
    out.stage_id = stage.item.id;
    if (!out.case_id) out.case_id = caseId;
    if (!out.project_id) out.project_id = lists.milestones.find((m) => m.id === caseId)?.project_id;
    useNamed(words, stage.from, stage.to, stageCues);
  } else if (stage && "several" in stage) out.unclear.push(`More than one stage matches "${stage.said}". Pick the stage in the form.`);
  else if (words.some((x) => stageCues.includes(x.w) && !x.used)) out.unclear.push("The stage was not found. Pick it in the form.");

  // Internal departments: the names said around the word "department"
  const deptCue = words.flatMap((x, i) => (/^(departments?|depts?)$/.test(x.w) ? [i] : []));
  if (deptCue.length) {
    const ids: string[] = [];
    for (const d of [...lists.departments].sort((a, b) => plain(b.name).length - plain(a.name).length)) {
      const name = plain(d.name).filter((w) => !/^(departments?|depts?)$/.test(w));
      for (const c of deptCue) {
        const i = findRun(words, name, Math.max(0, c - 8), Math.min(words.length, c + 9));
        if (i < 0 || words.slice(i, i + name.length).some((x) => x.used)) continue;
        ids.push(d.id);
        useNamed(words, i, i + name.length, []);
        if (["with", "and", "internal"].includes(words[i - 1]?.w)) words[i - 1].used = true;
        break;
      }
    }
    if (ids.length) {
      out.department_ids = ids;
      for (const c of deptCue) {
        words[c].used = true;
        for (let k = c - 1; k >= 0 && ["internal", "with", "and", "the"].includes(words[k].w); k--) words[k].used = true;
        if (["is", "are"].includes(words[c + 1]?.w)) words[c + 1].used = true;
      }
    } else out.unclear.push("The internal department was not found. Pick it in the form.");
  }

  const people = readPeopleSaid(text, words, lists.contacts);

  // Category and note of each session
  const parts = marks.length ? marks.map((m, i) => ({ key: m.key, from: i === 0 ? 0 : m.from, to: marks[i + 1]?.from ?? words.length })) : [];
  const categories = lists.categories.map((name) => ({ name, run: plain(name) }));
  const readCategory = (part: Word[]): string => {
    const free = (i: number, n: number) => i >= 0 && !part.slice(i, i + n).some((x) => x.used);
    let best: { name: string; at: number; n: number } | null = null;
    for (const { name, run } of categories) {
      if (name.toLowerCase() === "leave" || name.toLowerCase() === "other") continue;
      const i = findRun(part, run);
      if (free(i, run.length) && (!best || i < best.at || (i === best.at && run.length > best.n))) best = { name, at: i, n: run.length };
    }
    if (best) {
      use(part, best.at, best.at + best.n);
      if (part[best.at - 1]?.w === "category") part[best.at - 1].used = true;
      return best.name;
    }
    if (categories.some((c) => c.name.toLowerCase() === "leave") && LEAVE_WORDS.some((l) => l !== "leave" ? findRun(part, l.split(" ")) >= 0 : part.filter((x) => !x.used).every((x) => x.w === "leave" || FILLER.has(x.w)) && part.some((x) => x.w === "leave"))) return "Leave";
    for (const { name, run } of categories) {
      for (const alias of CATEGORY_WORDS[run.join(" ")] || []) {
        const a = alias.split(" ");
        const i = findRun(part, a);
        if (free(i, a.length) && (!best || i < best.at || (i === best.at && a.length > best.n))) best = { name, at: i, n: a.length };
      }
    }
    return best ? best.name : "";
  };

  for (const p of parts) {
    const part = words.slice(p.from, p.to);
    const before = part.map((x) => x.used);
    const met = peopleNames(people.filter((x) => x.at >= p.from && x.at < p.to).map((x) => x.name).join(",")).join(", ");
    const category = readCategory(part);
    let note = category === "Leave" ? LEAVE_SESSION_TEXT[p.key] : leftOver(text, part);
    if (!note && category) {
      // Only the category was said, so the note is what was said about it: "Authority visit for the fire NOC milestone"
      part.forEach((x, i) => (x.used = before[i]));
      note = leftOver(text, part);
    }
    if (!note && !category && !met) continue;
    const label = p.key === "h1" ? "1st half" : p.key === "h2" ? "2nd half" : "full day";
    const old = out.sessions[p.key];
    const persons = peopleNames([old?.people, met].filter(Boolean).join(",")).join(", ");
    out.sessions[p.key] = {
      category: old?.category || category,
      note: [old?.note, note].filter(Boolean).join(", "),
      ...(persons && { people: persons }),
    };
    if (!(old?.category || category) && note) out.unclear.push(`No category was heard for the ${label}. Pick it in the form.`);
  }
  if (out.sessions.fd && (out.sessions.h1 || out.sessions.h2)) {
    delete out.sessions.fd;
    out.unclear.push("Full day and half day were both said. Only the half day was filled.");
  }
  // One field said on its own ("status done") is fine. A note needs to know which part of the day it belongs to.
  if (!marks.length && (people.length || leftOver(text, words))) out.unclear.push('Say "first half", "second half" or "full day", so the note goes in the right place.');

  if (out.date) out.filled.push("Activity date");
  if (out.project_id) out.filled.push("Project");
  if (out.case_id) out.filled.push("Milestone");
  if (out.stage_id) out.filled.push("Stage");
  if (out.status) out.filled.push("Status");
  if (Object.values(out.sessions).some((x) => x?.people)) out.filled.push("Authority person");
  if (out.department_ids?.length) out.filled.push("Internal departments");
  if (out.sessions.h1) out.filled.push("1st half");
  if (out.sessions.h2) out.filled.push("2nd half");
  if (out.sessions.fd) out.filled.push("Full day");
  return out;
}

const LABELS: Record<string, string> = {
  date: "Date", "activity date": "Date", project: "Project", "project name": "Project", milestone: "Milestone", "milestone name": "Milestone", "milestone no": "Milestone",
  stage: "Stage", status: "Status", category: "Category", activity: "Note", "authority person": "Authority person", "authority name": "Authority person", officer: "Authority person",
  department: "Department", departments: "Department", "internal department": "Department", "internal departments": "Department",
  "1st half": "First half", "first half": "First half", morning: "First half", "2nd half": "Second half", "second half": "Second half", afternoon: "Second half",
  "full day": "Full day", note: "Note", notes: "Note", remark: "Note", remarks: "Note", details: "Note",
};
const labelOf = (cell: string) => LABELS[cell.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()] || "";
const lineLabel = (line: string) => {
  const m = /^([^:=\t]{2,30})\s*[:=]/.exec(line);
  return m ? labelOf(m[1]) : "";
};

const NEXT_RE = /[\s,.;]*\b(?:and\s+)?(?:next|new|another|add(?:\s+(?:a|one))?(?:\s+(?:new|more|another))?)\s+(?:activity(?:\s+line)?|line|entry)\b[\s,.:;-]*/gi;
const COPY_RE = /[\s,.;]*\b(?:and\s+)?copy\s+(?:(?:the|this|last|above|same)\s+)*(?:activity(?:\s+line)?|line|entry)\b[\s,.:;-]*/gi;

export interface ActivityPart {
  text: string;
  /** Starts as a copy of the activity before it, for "copy line". */
  copy: boolean;
}

/**
 * Cuts spoken, typed or pasted text into activities. Spoken: "next activity" and "copy line". Pasted: a
 * table from Excel with its headings, blocks with a blank line between them, or one activity on each line.
 * Lines such as "Status: Done" stay with the activity above them.
 */
export function splitActivityText(input: string): ActivityPart[] {
  const text = input.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  const rows = text.split("\n");
  let blocks: string[];
  const heads = rows[0].includes("\t") ? rows[0].split("\t").map(labelOf) : [];
  if (heads.filter(Boolean).length >= 2 && rows.length > 1) {
    blocks = rows
      .slice(1)
      .filter((r) => r.trim())
      .map((r) =>
        r
          .split("\t")
          .map((cell, i) => ({ head: heads[i] || "", cell: cell.trim() }))
          .filter((x) => x.cell && !/^[-—]$/.test(x.cell))
          // The part of the day is told before its category and note, whatever the order of the columns
          .sort((a, b) => Number(["Category", "Note", "Authority person"].includes(a.head)) - Number(["Category", "Note", "Authority person"].includes(b.head)))
          .map((x) => (x.head ? `${x.head}: ${x.cell}` : x.cell))
          .join("; ")
      );
  } else {
    blocks = [];
    for (const chunk of text.split(/\n\s*\n/)) {
      let used = new Set<string>();
      let at = -1;
      for (const row of chunk.split("\n")) {
        const line = row.replace(/\t+/g, "; ").replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, "").trim();
        if (!line) continue;
        const label = lineLabel(line);
        if (at < 0 || !label || used.has(label)) {
          at = blocks.push(line) - 1;
          used = new Set(label ? [label] : []);
        } else {
          blocks[at] += `; ${line}`;
          used.add(label);
        }
      }
    }
  }
  const out: ActivityPart[] = [];
  for (const block of blocks) {
    const marked = block.replace(COPY_RE, "\u0001c").replace(NEXT_RE, "\u0001n");
    marked.split("\u0001").forEach((piece, i) => {
      const copy = i > 0 && piece[0] === "c";
      const body = (i > 0 ? piece.slice(1) : piece).trim();
      if (body || copy) out.push({ text: body, copy });
    });
  }
  return out;
}
