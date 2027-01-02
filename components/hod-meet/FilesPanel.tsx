"use client";

import React, { useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Download, Paperclip, Trash2 } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { Card, fmtDateTime } from "@/components/hod-meet/bits";
import { deleteHodFile, getHodFileLink, uploadHodFile, type HodFile } from "@/lib/actions/hod-meet";

function size(n: number) {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Files on a task (taskId) or a project (projectId). Up to 20 MB each. */
export function FilesPanel({ files, ready, canUpload, projectId, taskId, canRemoveAny, asCard = true }: { files: HodFile[]; ready: boolean; canUpload: boolean; projectId: string; taskId?: string | null; canRemoveAny: boolean; asCard?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const upload = (list: FileList | null) => {
    if (!list?.length) return;
    start(async () => {
      let added = 0;
      for (const f of Array.from(list)) {
        const fd = new FormData();
        fd.set("file", f);
        fd.set("projectId", projectId);
        if (taskId) fd.set("taskId", taskId);
        const r = await uploadHodFile(fd);
        if (!r.success) showActionError(`${f.name}: ${r.error}`);
        else added++;
      }
      if (added) toast.success(added === 1 ? "File added" : `${added} files added`);
      if (input.current) input.current.value = "";
      router.refresh();
    });
  };

  const body = !ready ? (
    <p className="text-[13px] text-muted">Files are not set up in the database yet.</p>
  ) : (
    <div className="space-y-2">
      {files.length === 0 && <p className="text-[13px] text-muted">No files yet.</p>}
      {files.length > 0 && (
        <ul className="divide-y divide-border">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 py-2 text-[13.5px]">
              <Paperclip className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium" title={f.name}>{f.name}</span>
                <span className="block text-[12px] text-muted">
                  {size(f.size)} · {f.by || "—"} · {fmtDateTime(f.at)}
                  {!taskId && f.task_id && (
                    <>
                      {" · "}
                      <Link href={`/leadership-action-meeting/tasks/${f.task_id}`} className="text-primary hover:underline">{f.task_code || "task"}</Link>
                    </>
                  )}
                </span>
              </span>
              <button
                type="button"
                aria-label={`Download ${f.name}`}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await getHodFileLink(f.id);
                    if (!r.success) return showActionError(r.error);
                    window.location.href = r.data.url;
                  })
                }
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-subtle hover:text-foreground"
              >
                <Download className="h-4 w-4" />
              </button>
              {(f.mine || canRemoveAny) && (
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  disabled={pending}
                  onClick={async () => {
                    if (!(await confirmAction(`Remove ${f.name}?`))) return;
                    start(async () => {
                      const r = await deleteHodFile(f.id);
                      if (!r.success) return showActionError(r.error);
                      toast.success("File removed");
                      router.refresh();
                    });
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-subtle hover:text-danger-text"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <>
          <input ref={input} type="file" multiple className="sr-only" id={`hod-files-${taskId || projectId}`} onChange={(e) => upload(e.target.files)} />
          <label htmlFor={`hod-files-${taskId || projectId}`} className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-[13.5px] font-medium hover:bg-surface-hover sm:h-9 ${pending ? "pointer-events-none opacity-50" : ""}`}>
            <Paperclip className="h-4 w-4" /> {pending ? "Uploading…" : "Add files"}
          </label>
          <p className="text-[12px] text-muted">Up to 20 MB each.</p>
        </>
      )}
    </div>
  );
  return asCard ? <Card title={`Files (${files.length})`}>{body}</Card> : body;
}
