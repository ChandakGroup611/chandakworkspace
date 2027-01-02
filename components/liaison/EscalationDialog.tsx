"use client";

import React, { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppButton } from "@/components/ui/AppButton";
import { getEscalationForm, raiseEscalation, type EscalationForm } from "@/lib/actions/liaison-escalations";
import { ESCALATION_TEXT_MAX, type EscalationLevel } from "@/lib/liaison/escalation-rules";
import { EscalationThread, escalationTextClass } from "./EscalationThread";
import { fieldClass } from "./bits";

/** Ask L1 or L2 for help on one milestone or stage, and see the answers to earlier requests. */
export function EscalationDialog({ lineId, onClose }: { /** Milestone or stage id. */ lineId: string; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState<EscalationForm | null>(null);
  const [error, setError] = useState("");
  const [level, setLevel] = useState<EscalationLevel | null>(null);
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const res = await getEscalationForm(lineId).catch(() => ({ success: false as const, error: "Could not load. Check your connection and try again." }));
    if (!res.success) return setError(res.error);
    setError("");
    setForm(res.data);
    const free = (["L1", "L2"] as const).filter((l) => res.data[l === "L1" ? "l1" : "l2"] && !res.data.open_levels.includes(l));
    // Someone was already asked: a second request is a deliberate choice, so nothing is picked.
    setLevel(res.data.open_levels.length ? null : free[0] || null);
  }, [lineId]);
  useEffect(() => {
    void load();
  }, [load]);

  const send = () => {
    if (!level) return;
    start(async () => {
      const res = await raiseEscalation({ line_id: lineId, level, help_text: text, authority_contact_id: contact || null });
      if (!res.success) return void toast.error(res.error);
      toast.success(`Sent to ${res.data.assigned_to_name}`);
      router.refresh();
      onClose();
    });
  };

  const canAsk = !!form && !form.closed;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{form ? `Escalate: ${form.title}` : "Escalate"}</DialogTitle>
          <DialogDescription>{form?.where || "Ask your manager for help"}</DialogDescription>
        </DialogHeader>
        {error ? (
          <div role="alert" className="flex flex-col items-start gap-2 py-2">
            <p className="text-[13.5px] text-danger-text">{error}</p>
            <AppButton type="button" variant="outline" size="sm" onClick={() => void load()}>
              Retry
            </AppButton>
          </div>
        ) : !form ? (
          <div className="flex items-center justify-center gap-2 py-6 text-[13.5px] text-muted">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
            <span>Loading escalation details…</span>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            {form.history.length > 0 && (
              <div className="divide-y divide-border rounded-lg border border-border">
                {form.history.map((h) => (
                  <div key={h.id} className="p-3">
                    <EscalationThread
                      row={h}
                      onDone={() => {
                        router.refresh();
                        void load();
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
            {form.closed && <p className="text-[13.5px] text-muted">This is closed, so it cannot be escalated.</p>}
            {canAsk && (
              <>
                <fieldset>
                  <legend className="mb-1 text-[12px] font-medium text-subtle">Send to</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(["L1", "L2"] as const).map((l) => {
                      const who = l === "L1" ? form.l1 : form.l2;
                      const asked = form.open_levels.includes(l);
                      const off = !who || asked;
                      return (
                        <label
                          key={l}
                          className={`flex min-h-11 items-center gap-2.5 rounded-lg border px-3 py-2 text-[13.5px] ${level === l ? "border-primary bg-primary/5" : "border-border"} ${off ? "cursor-not-allowed text-muted" : "cursor-pointer text-foreground"}`}
                        >
                          <input type="radio" name="escalation-level" checked={level === l} disabled={off} onChange={() => setLevel(l)} className="h-4 w-4 shrink-0 accent-primary" />
                          <span className="min-w-0">
                            <span className="font-semibold">{l}</span> {who?.name}
                            {asked ? <span className="block text-[12px]">Already asked, waiting for an answer</span> : !who ? <span className="block text-[12px]">No manager set in Users</span> : null}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                {level && (
                  <>
                    <label className="block space-y-1">
                      <span className="text-[12px] font-medium text-subtle">
                        What help do you need?<span className="text-danger-text"> *</span>
                      </span>
                      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={ESCALATION_TEXT_MAX} className={escalationTextClass} />
                    </label>
                    {!form.is_stage && (
                      <div className="space-y-1">
                        <label className="block space-y-1">
                          <span className="text-[12px] font-medium text-subtle">Authority person</span>
                          <select value={contact} onChange={(e) => setContact(e.target.value)} disabled={!form.contacts.length} className={fieldClass}>
                            <option value="">{form.contacts.length ? "Not chosen" : "No authority contacts yet"}</option>
                            {form.contacts.map((c) => (
                              <option key={c.id} value={c.id}>{c.label}</option>
                            ))}
                          </select>
                        </label>
                        {!form.contacts.length && form.can_add_contacts && (
                          <Link href="/liaison/masters" className="inline-flex min-h-10 items-center text-[12.5px] font-medium text-primary hover:underline sm:min-h-0">Add contacts in Masters</Link>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          {canAsk && level ? (
            <>
              <AppButton type="button" variant="outline" size="sm" className="max-sm:min-h-11" onClick={onClose}>Cancel</AppButton>
              <AppButton type="button" variant="primary" size="sm" className="max-sm:min-h-11" isLoading={pending} disabled={!text.trim()} onClick={send}>
                Send to {level}
              </AppButton>
            </>
          ) : form ? (
            <AppButton type="button" variant="outline" size="sm" className="max-sm:min-h-11" onClick={onClose}>Done</AppButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
