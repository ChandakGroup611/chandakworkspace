"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ClipboardPaste, Info, Mic, Square } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { VoiceInputArea } from "@/components/voice/VoiceInputArea";

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean } & ArrayLike<{ transcript: string }>>;
}
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: SpeechResultEvent) => void;
  onerror: (e: { error?: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };

const ERRORS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site in your browser, or type it below.",
  "service-not-allowed": "The microphone is blocked. Allow it for this site in your browser, or type it below.",
  "no-speech": "Nothing was heard. Press Speak and try again.",
  "audio-capture": "No microphone was found. You can type it below.",
  network: "The browser could not reach its speech service. Check the internet connection, or type it below.",
};

export interface ActivityFillResult {
  /** How many activities were put in the form. */
  activities: number;
  /** Fields that were filled, when there was one activity. */
  filled: string[];
  /** What the person still has to pick or check. */
  unclear: string[];
}

const VOICE_LANGS = [
  { code: "en-IN", label: "EN" },
  { code: "mr-IN", label: "मराठी" },
  { code: "hi-IN", label: "हिंदी" },
] as const;

/** Names from the form, so that the help shows sentences the person can really say. */
export interface VoiceExample {
  project?: string;
  milestone?: string;
  stage?: string;
  department?: string;
  status?: string;
  /** The form has the authority person fields. */
  people: boolean;
}

/** What to say for each field, with the person's own project and milestone. */
function HowToSay({ example }: { example: VoiceExample }) {
  const project = example.project || "Sky Tower";
  const milestone = example.milestone || "Fire NOC";
  const stage = example.stage || "Submit file";
  const status = (example.status || "In progress").toLowerCase();
  const whole = `Today, project ${project}, milestone ${milestone}, status ${status}. First half, authority visit, met the officer${example.people ? ", authority person Mr Kadam and Mr Patil" : ""}. Second half, document submission, submitted the drawings.`;
  const rows: [string, string][] = [
    ["Activity date", "“today”, “yesterday” or “28 December”"],
    ["Project", `“project ${project}”`],
    ["Milestone", `“milestone ${milestone}”, or its number`],
    ["Stage", `“stage ${stage}”`],
    ["Status", `“status ${status}”`],
    ["Internal departments", `“department ${example.department || "Accounts"}”`],
    ["Day sections", "“first half”, “second half” or “full day”, then the category and what happened"],
    ["On leave", "“first half on leave”"],
    ...(example.people ? ([["Authority person", "“authority person Mr Kadam and Mr Patil”, inside its day section"]] as [string, string][]) : []),
    ["+ button", "“next activity”, then the next one"],
    ["Copy button", "“copy line”, then only what is different"],
  ];
  return (
    <details className="rounded-lg border border-border bg-surface px-3 py-2 text-[12.5px]">
      <summary className="cursor-pointer font-semibold text-foreground">What to say or paste</summary>
      <div className="mt-2 space-y-2.5">
        <p className="rounded-md bg-sunken px-2.5 py-2 text-foreground [overflow-wrap:anywhere]">{whole}</p>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[150px_1fr]">
          {rows.map(([field, say]) => (
            <React.Fragment key={field}>
              <dt className="font-semibold text-foreground">{field}</dt>
              <dd className="mb-1 text-muted [overflow-wrap:anywhere] sm:mb-0">{say}</dd>
            </React.Fragment>
          ))}
        </dl>
        <p className="text-muted">To paste many at once, put each activity on its own line, or copy the rows from Excel with their headings.</p>
      </div>
    </details>
  );
}

/**
 * Speak an activity and the form below fills itself (29 Dec 2026). It never saves: the person checks the
 * form and presses Save. Typed or pasted text, also with several activities, works the same way. Speech to text is the browser's own, as in Tasks and Tickets; a browser without
 * it can still use a typed sentence.
 */
export function ActivityVoiceBar({ onFill, example }: { onFill: (text: string) => ActivityFillResult; example: VoiceExample }) {
  const [supported, setSupported] = useState(true);
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ActivityFillResult | null>(null);
  // Speaking fills the form when it stops. After pasting or typing, the button does it.
  const [filledOnce, setFilledOnce] = useState(false);
  const recognizer = useRef<Recognizer | null>(null);
  // The recognizer calls back later, so it needs the newest lists and picked project
  const fillRef = useRef(onFill);
  useEffect(() => {
    fillRef.current = onFill;
  });

  useEffect(() => {
    const w = window as SpeechWindow;
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      const r = recognizer.current;
      if (!r) return;
      r.onend = () => {};
      r.abort();
    };
  }, []);

  const fill = (speech: string) => {
    if (!speech.trim()) return;
    setResult(fillRef.current(speech));
    setFilledOnce(true);
  };

  const [lang, setLang] = useState<(typeof VOICE_LANGS)[number]["code"]>("en-IN");
  const start = () => {
    const w = window as SpeechWindow;
    const Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
    setOpen(true);
    setError(null);
    setResult(null);
    if (!Speech) return;
    const r = new Speech();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    let heard = "";
    r.onresult = (e) => {
      let now = "";
      heard = "";
      for (let i = 0; i < e.results.length; i++) {
        const part = e.results[i][0]?.transcript || "";
        if (e.results[i].isFinal) heard += `${part.trim()} `;
        else now += part;
      }
      setText(`${heard}${now}`.trim());
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") setError(ERRORS[e.error || ""] || "The voice entry stopped. Press Speak and try again.");
    };
    r.onend = () => {
      recognizer.current = null;
      setListening(false);
      fill(heard);
    };
    recognizer.current = r;
    setText("");
    setListening(true);
    try {
      r.start();
    } catch {
      recognizer.current = null;
      setListening(false);
      setError("The microphone did not start. Try again.");
    }
  };

  return (
    <section aria-label="Speak or paste" className="space-y-2 rounded-xl border border-primary/25 bg-accent-soft/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-60 text-[12px] leading-snug text-muted">
          <span className="font-semibold text-foreground">Speak or paste.</span>{" "}
          {supported ? "Say your activities, or paste them as text. The form fills itself and you save." : "This browser can't listen. Use Chrome or Edge to speak, or paste your activities as text."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {supported && (
            <div role="radiogroup" aria-label="Voice language" className="inline-flex overflow-hidden rounded-md border border-border bg-surface">
              {VOICE_LANGS.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  role="radio"
                  aria-checked={lang === l.code}
                  disabled={listening}
                  onClick={() => setLang(l.code)}
                  className={`min-h-10 px-2.5 text-[12px] font-medium transition-colors sm:min-h-8 ${
                    lang === l.code ? "bg-primary text-primary-foreground" : "text-subtle hover:bg-surface-hover"
                  } disabled:opacity-50`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          )}
          {supported && (
            <AppButton
              type="button"
              size="sm"
              variant={listening ? "destructive" : "primary"}
              className="min-h-10 sm:min-h-0"
              onClick={() => (listening ? recognizer.current?.stop() : start())}
              leftIcon={listening ? <Square className="h-3.5 w-3.5" aria-hidden /> : <Mic className="h-3.5 w-3.5" aria-hidden />}
            >
              {listening ? "Stop and fill" : "Speak"}
            </AppButton>
          )}
          {!open && (
            <AppButton type="button" size="sm" variant="outline" className="min-h-10 sm:min-h-0" onClick={() => setOpen(true)} leftIcon={<ClipboardPaste className="h-3.5 w-3.5" aria-hidden />}>
              Paste text
            </AppButton>
          )}
        </div>
      </div>

      {open && (
        <>
          <VoiceInputArea
            value={text}
            onChange={setText}
            listening={listening}
            placeholder="Speak, type or paste your activities here, one on each line"
          />
          {!listening && text.trim() && (
            <AppButton type="button" size="sm" variant={filledOnce ? "outline" : "primary"} className="min-h-10 sm:min-h-0" onClick={() => fill(text)}>
              {filledOnce ? "Fill the form again" : "Fill the form"}
            </AppButton>
          )}
          <HowToSay example={example} />
        </>
      )}
      {error && <p role="alert" className="text-[12px] font-medium text-danger-text">{error}</p>}
      {result && !listening && (
        <div role="status" className="space-y-1 text-[12px]">
          <p className="flex items-start gap-1.5 text-success-text">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              {result.activities > 1
                ? `${result.activities} activities are in the form, one tab each. Check them, then save.`
                : result.filled.length
                  ? `Filled: ${result.filled.join(", ")}. Check the form, then save.`
                  : "Nothing was filled."}
            </span>
          </p>
          {result.unclear.map((u) => (
            <p key={u} className="flex items-start gap-1.5 text-warning-text">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{u}</span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
