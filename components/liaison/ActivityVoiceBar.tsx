"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Info, Mic, Square } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { VoiceInputArea } from "@/components/voice/VoiceInputArea";
import type { ActivityVoiceResult } from "@/lib/liaison/activity-voice";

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
  "not-allowed": "The microphone is blocked. Allow it for this site in your browser, or type the sentence below.",
  "service-not-allowed": "The microphone is blocked. Allow it for this site in your browser, or type the sentence below.",
  "no-speech": "Nothing was heard. Press Speak and try again.",
  "audio-capture": "No microphone was found. You can type the sentence below.",
  network: "The browser could not reach its speech service. Check the internet connection, or type the sentence below.",
};

/**
 * Speak an activity and the form below fills itself (29 Dec 2026). It never saves: the person checks the
 * form and presses Save. Speech to text is the browser's own, as in Tasks and Tickets; a browser without
 * it can still use a typed sentence.
 */
export function ActivityVoiceBar({ onFill }: { onFill: (speech: string) => ActivityVoiceResult }) {
  const [supported, setSupported] = useState(true);
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ActivityVoiceResult | null>(null);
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
    if (speech.trim()) setResult(fillRef.current(speech));
  };

  const start = () => {
    const w = window as SpeechWindow;
    const Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
    setOpen(true);
    setError(null);
    setResult(null);
    if (!Speech) return;
    const r = new Speech();
    r.lang = "en-IN";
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
    <section aria-label="Voice entry" className="space-y-2 rounded-xl border border-primary/25 bg-accent-soft/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-60 text-[12px] leading-snug text-muted">
          <span className="font-semibold text-foreground">Fill by voice.</span>{" "}
          {supported
            ? "Say the date, half or full day, category, milestone, what happened and the status."
            : "This browser can't listen. Use Chrome or Edge, or type the sentence."}
        </p>
        <div className="flex items-center gap-2">
          {supported ? (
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
          ) : (
            !open && (
              <AppButton type="button" size="sm" variant="outline" className="min-h-10 sm:min-h-0" onClick={() => setOpen(true)}>
                Type a sentence
              </AppButton>
            )
          )}
        </div>
      </div>

      {open && (
        <>
          <VoiceInputArea
            value={text}
            onChange={setText}
            listening={listening}
            placeholder="Today first half, authority visit for the fire NOC milestone, met the officer, status in progress"
          />
          {!listening && text.trim() && (
            <AppButton type="button" size="sm" variant="outline" className="min-h-10 sm:min-h-0" onClick={() => fill(text)}>
              Fill the form again
            </AppButton>
          )}
        </>
      )}
      {error && <p role="alert" className="text-[12px] font-medium text-danger-text">{error}</p>}
      {result && !listening && (
        <div role="status" className="space-y-1 text-[12px]">
          <p className="flex items-start gap-1.5 text-success-text">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              {result.filled.length ? `Filled: ${result.filled.join(", ")}. Check the form, then save.` : "Nothing was filled."}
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
