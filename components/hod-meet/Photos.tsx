"use client";

import React, { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Camera } from "lucide-react";
import { showActionError } from "@/components/hod-meet/shared/actionError";
import { Card, fieldClass, fmtDateTime } from "@/components/hod-meet/bits";
import { addHodPhoto, type HodPhoto } from "@/lib/actions/hod-meet";

/** Shrinks a phone photo to at most 1600 px on the long side so it uploads quickly on mobile data. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** Site photos on a task: take one with the phone camera or pick from the gallery, with a caption. */
export function PhotosCard({ taskId, photos, canAdd }: { taskId: string; photos: HodPhoto[]; canAdd: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [caption, setCaption] = useState("");
  const [view, setView] = useState<HodPhoto | null>(null);
  const cam = useRef<HTMLInputElement>(null);
  const send = (files: FileList | null) => {
    if (!files?.length) return;
    start(async () => {
      for (const f of Array.from(files)) {
        const fd = new FormData();
        fd.set("file", await shrink(f));
        fd.set("taskId", taskId);
        fd.set("caption", caption);
        const r = await addHodPhoto(fd);
        if (!r.success) return showActionError(r.error);
      }
      toast.success(files.length === 1 ? "Photo added" : `${files.length} photos added`);
      setCaption("");
      if (cam.current) cam.current.value = "";
      router.refresh();
    });
  };
  return (
    <Card title={`Site photos${photos.length ? ` (${photos.length})` : ""}`}>
      {photos.length > 0 ? (
        <div className="grid grid-cols-3 gap-1.5">
          {photos.map((p) => (
            <button key={p.id} type="button" onClick={() => setView(p)} className="aspect-square overflow-hidden rounded-md border border-border bg-surface-hover" aria-label={`Open ${p.name}`}>
              {p.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.url} alt={p.name} className="h-full w-full object-cover" loading="lazy" />
              ) : (
                <span className="text-[11px] text-muted">No preview</span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-muted">No photos yet.</p>
      )}
      {canAdd && (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          <input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={300} placeholder="Caption, e.g. Slab casting done, 5th floor" aria-label="Photo caption" className={fieldClass} />
          <input ref={cam} id={`hod-photo-${taskId}`} type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={(e) => send(e.target.files)} />
          <label htmlFor={`hod-photo-${taskId}`} className={`inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-primary px-4 text-[14px] font-semibold text-primary-foreground sm:h-9 ${pending ? "pointer-events-none opacity-50" : ""}`}>
            <Camera className="h-4 w-4" /> {pending ? "Uploading…" : "Take or add photo"}
          </label>
          <p className="text-[12px] text-muted">Photos are shrunk before upload and posted as an update.</p>
        </div>
      )}
      {view && (
        <div role="dialog" aria-label={view.name} className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setView(null)}>
          <figure className="max-h-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
            {view.url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={view.url} alt={view.name} className="max-h-[80vh] w-auto rounded-md" />
            )}
            <figcaption className="mt-2 flex items-center justify-between gap-3 text-[13px] text-white">
              <span>{view.by || "—"} · {view.at ? fmtDateTime(view.at) : ""}</span>
              <button type="button" onClick={() => setView(null)} className="inline-flex h-10 items-center rounded-md border border-white/40 px-3">Close</button>
            </figcaption>
          </figure>
        </div>
      )}
    </Card>
  );
}
