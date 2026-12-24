export function formatFileSize(bytes?: number | null): string {
  const n = Number(bytes || 0);
  if (!n || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatPageCount(pageCount?: number | null): string | null {
  if (pageCount == null || !Number.isFinite(pageCount) || pageCount <= 0) return null;
  const n = Math.trunc(pageCount);
  return `${n} ${n === 1 ? "Page" : "Pages"}`;
}

export function formatSizeWithPages(bytes?: number | null, pageCount?: number | null): string {
  const size = formatFileSize(bytes);
  const pages = formatPageCount(pageCount);
  return pages ? `${size} | ${pages}` : size;
}

export function isDocumentNumberField(field?: { fieldKey?: string; fieldLabel?: string } | null): boolean {
  if (!field) return false;
  const k = String(field.fieldKey || "").trim().toLowerCase();
  const l = String(field.fieldLabel || "").trim().toLowerCase();
  return (
    k === "doc_no" ||
    k === "document_no" ||
    k === "document_number" ||
    k === "doc_number" ||
    l === "document number" ||
    l === "doc number" ||
    l === "doc no" ||
    l === "document no"
  );
}
