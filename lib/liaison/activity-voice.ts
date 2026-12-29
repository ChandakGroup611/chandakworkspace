/**
 * Turns a spoken activity into values for the Log activity form (29 Dec 2026), for example
 * "Today first half, authority visit for the fire NOC milestone, met the officer, status in progress".
 * Works only from the lists the form already has and never guesses between two matches: what is unclear
 * comes back in `unclear` for the person to pick. It fills the form; the person checks it and saves.
 */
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
  authority_contact_id?: string;
  department_ids?: string[];
  sessions: Partial<Record<VoiceSession, { category: string; note: string }>>;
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
  "authority visit": ["visited", "visit", "site visit"],
  "phone follow up": ["phone call", "follow up call", "called", "call", "phoned", "telephone", "phone"],
  "email letter": ["email", "e mail", "emailed", "mail", "letter"],
  "internal meeting": ["meeting", "met internally"],
  "document submission": ["submitted", "submission", "submit"],
};
const LEAVE_WORDS = ["on leave", "took leave", "taking leave", "taken leave", "sick leave", "casual leave", "leave"];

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

function readDate(words: Word[], today: string): string | undefined {
  const phrases: [string, number][] = [["day before yesterday", -2], ["yesterday", -1], ["today", 0]];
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
  ["h2", "second half"],
  ["fd", "full day"],
  ["fd", "whole day"],
  ["fd", "entire day"],
  ["h1", "morning"],
  ["h2", "afternoon"],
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

  out.date = readDate(words, lists.today);

  // Status: "status in progress", "status should be done", "mark it as done"
  const names = [...lists.statuses].sort((a, b) => b.length - a.length);
  for (let i = 0; i < words.length && !out.status; i++) {
    if (words[i].w !== "status" && words[i].w !== "mark") continue;
    let j = i + 1;
    while (j < words.length && ["is", "as", "to", "should", "be", "it", "the", "now", "changed", "will"].includes(words[j].w)) j += 1;
    const hit = names.find((n) => findRun(words, plain(n), j, j + plain(n).length) === j);
    if (hit) {
      out.status = hit;
      const lead = ["milestone", "stage", "and", "the"];
      let a = i;
      while (a > 0 && lead.includes(words[a - 1].w) && !words[a - 1].used && words[i].w === "status") a -= 1;
      // "for the fire NOC milestone status in progress": the milestone word belongs to the name
      if (a < i && words[a].w === "the" && words[a - 1] && !words[a - 1].used) a = i;
      if (a < i && ["milestone", "stage"].includes(words[a].w) && a > 0 && !words[a - 1].used) a = i;
      use(words, a, j + plain(hit).length);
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
  const isOpen = (x: { is_closed: boolean }) => !x.is_closed;
  const inProject = (id?: string) => lists.milestones.filter((m) => m.project_id === id);
  let milestone = findNamed(words, cues, out.project_id ? inProject(out.project_id) : inProject(lists.project_id), (m) => m.title, isOpen);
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

  // Authority person: the full name, or one part of it next to "officer", "Mr", "sir" and so on.
  // The name stays in the note, because it is part of what happened.
  const people = lists.contacts.map((c) => ({ id: c.id, full: plain(c.name), name: plain(c.name).filter((w) => !TITLES.has(w)) })).filter((c) => c.name.length);
  let hits = people.filter((c) => [c.full, c.name].some((n) => n.length > 1 && findRun(words, n) >= 0));
  if (!hits.length) {
    hits = people.filter((c) =>
      words.some((x, i) => x.w.length >= 3 && c.name.includes(x.w) && (TITLES.has(words[i - 1]?.w) || TITLES.has(words[i + 1]?.w) || (["met", "person"].includes(words[i - 1]?.w) && !FILLER.has(x.w))))
    );
  }
  if (hits.length === 1) out.authority_contact_id = hits[0].id;
  else if (hits.length > 1) out.unclear.push("More than one authority person matches. Pick the person in the form.");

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
    const category = readCategory(part);
    let note = category === "Leave" ? LEAVE_SESSION_TEXT[p.key] : leftOver(text, part);
    if (!note && category) {
      // Only the category was said, so the note is what was said about it: "Authority visit for the fire NOC milestone"
      part.forEach((x, i) => (x.used = before[i]));
      note = leftOver(text, part);
    }
    if (!note && !category) continue;
    const label = p.key === "h1" ? "1st half" : p.key === "h2" ? "2nd half" : "full day";
    const old = out.sessions[p.key];
    out.sessions[p.key] = old ? { category: old.category || category, note: [old.note, note].filter(Boolean).join(", ") } : { category, note };
    if (!(old?.category || category)) out.unclear.push(`No category was heard for the ${label}. Pick it in the form.`);
  }
  if (out.sessions.fd && (out.sessions.h1 || out.sessions.h2)) {
    delete out.sessions.fd;
    out.unclear.push("Full day and half day were both said. Only the half day was filled.");
  }
  if (!marks.length) out.unclear.push('Say "first half", "second half" or "full day", so the note goes in the right place.');

  if (out.date) out.filled.push("Activity date");
  if (out.project_id) out.filled.push("Project");
  if (out.case_id) out.filled.push("Milestone");
  if (out.stage_id) out.filled.push("Stage");
  if (out.status) out.filled.push("Status");
  if (out.authority_contact_id) out.filled.push("Authority person");
  if (out.department_ids?.length) out.filled.push("Internal departments");
  if (out.sessions.h1) out.filled.push("1st half");
  if (out.sessions.h2) out.filled.push("2nd half");
  if (out.sessions.fd) out.filled.push("Full day");
  return out;
}
