"use client";

/**
 * Robust Client-Side AMC Mutation Helpers
 * Communicates via REST API to ensure 100% resilience across server redeployments
 * and eliminate Next.js Server Action hash mismatch errors ("failed-to-find-server-action").
 */

export async function saveAMCEntity(tableName: string, payload: any, editId?: string) {
  try {
    const res = await fetch("/api/amc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        tableName,
        payload,
        editId
      })
    });

    const data = await res.json();
    return data;
  } catch (err: any) {
    console.error("[AMC Client Mutation Error]:", err);
    return { success: false, error: err.message || "Failed to communicate with server." };
  }
}

export interface AMCExistingAttachment {
  id: string | null;
  name: string;
  displayName: string;
  filePath: string;
  fileType: string;
  uploadedAt: string | null;
  uploadedByName: string | null;
  viewUrl: string | null;
  downloadUrl: string | null;
}

export async function fetchAMCData() {
  try {
    const res = await fetch("/api/amc/records", { cache: "no-store" });
    return await res.json();
  } catch (err: any) {
    console.error("[AMC Client Fetch Error]:", err);
    return { success: false, error: err.message || "Failed to load AMC records." };
  }
}

export async function listAMCAttachments(amcId: string): Promise<{ success: boolean; attachments: AMCExistingAttachment[]; error?: string }> {
  try {
    const res = await fetch(`/api/amc/attachments?amcId=${encodeURIComponent(amcId)}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      return { success: false, attachments: [], error: data?.error || "Failed to load attachments." };
    }
    return { success: true, attachments: data.attachments || [] };
  } catch (err: any) {
    console.error("[AMC Attachments List Error]:", err);
    return { success: false, attachments: [], error: err.message || "Failed to load attachments." };
  }
}

export async function uploadAMCAttachment(
  amcId: string,
  file: File,
  docName: string,
  options?: { skipDb?: boolean }
): Promise<{ success: boolean; filePath?: string; row?: any; error?: string }> {
  try {
    const fd = new FormData();
    fd.append("amcId", amcId);
    fd.append("docName", docName || "Contract Document");
    if (options?.skipDb) fd.append("skipDb", "1");
    fd.append("file", file);

    const res = await fetch("/api/amc/attachments", { method: "POST", body: fd });
    return await res.json();
  } catch (err: any) {
    console.error("[AMC Attachment Upload Error]:", err);
    return { success: false, error: err.message || "Failed to upload attachment." };
  }
}

export async function deleteAMCAttachment(opts: { id?: string | null; filePath?: string | null }): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch("/api/amc/attachments", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts),
    });
    return await res.json();
  } catch (err: any) {
    console.error("[AMC Attachment Delete Error]:", err);
    return { success: false, error: err.message || "Failed to delete attachment." };
  }
}

export async function resolveAMCAttachmentUrl(filePath: string, download = false): Promise<{ success: boolean; url?: string; error?: string }> {
  try {
    const res = await fetch(
      `/api/amc/attachments?path=${encodeURIComponent(filePath)}${download ? "&download=1" : ""}`,
      { cache: "no-store" }
    );
    return await res.json();
  } catch (err: any) {
    console.error("[AMC Attachment URL Error]:", err);
    return { success: false, error: err.message || "Could not open attachment." };
  }
}

export async function deleteAMCEntity(tableName: string, id: string, hardDelete = false) {
  try {
    const res = await fetch("/api/amc", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        tableName,
        id,
        hardDelete
      })
    });

    const data = await res.json();
    return data;
  } catch (err: any) {
    console.error("[AMC Client Delete Error]:", err);
    return { success: false, error: err.message || "Failed to communicate with server." };
  }
}
