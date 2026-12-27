/**
 * Enterprise File Security Guard
 * Prevents malware, ransomware, executable drops, and malicious file uploads
 * across all Chandak Workspace modules.
 */

export const DANGEROUS_EXTENSIONS = new Set([
  // Executables & Installers
  "exe", "msi", "msp", "com", "scr", "pif", "application", "gadget", "app", "dmg", "pkg",
  // Scripts & Interpreters
  "bat", "cmd", "sh", "bash", "zsh", "ps1", "ps2", "ps1xml", "psc1", "psc2",
  "vbs", "vbe", "js", "jse", "ws", "wsf", "wsc", "wsh", "hta", "cpl", "msc", "inf", "reg", "scf", "lnk",
  // Dangerous System Binaries & Drivers
  "dll", "sys", "drv", "bin", "jar", "apk",
  // Server-side & scriptable web formats
  "php", "phtml", "php3", "php4", "php5", "phps", "jsp", "asp", "aspx", "cgi",
  "mjs", "cjs", "py", "rb", "pl", "xhtml", "shtml",
  // Word / PowerPoint macro-enabled templates & docs
  "docm", "dotm", "pptm", "potm", "ppam",
  // Disk Images (often used for ransomware payload container smuggling)
  "iso", "img", "vhd", "vhdx"
]);

export const MAX_SAFE_FILE_SIZE = 100 * 1024 * 1024; // 100 MB max

/**
 * Validates a file name and size for malware and executable risks.
 * Returns safe: true or throws/returns detailed security error.
 */
export function validateFileSecurity(
  fileName: string,
  fileSize?: number
): { safe: boolean; error?: string } {
  if (!fileName || typeof fileName !== "string") {
    return { safe: false, error: "Invalid or missing file name." };
  }

  // 1. Check for null bytes or directory traversal characters
  if (fileName.includes("\0") || fileName.includes("/") || fileName.includes("\\")) {
    return { safe: false, error: "File name contains illegal path traversal characters." };
  }

  // 2. Check file size
  if (fileSize !== undefined && fileSize > MAX_SAFE_FILE_SIZE) {
    return { safe: false, error: `File exceeds maximum allowed size of 100 MB.` };
  }

  const cleanName = fileName.trim().toLowerCase();

  // 3. Extract final extension
  const parts = cleanName.split(".");
  if (parts.length < 2) {
    // Files without extensions are suspicious for attachments
    return { safe: true };
  }

  const finalExt = parts[parts.length - 1];

  // Check if final extension is explicitly blocked
  if (DANGEROUS_EXTENSIONS.has(finalExt)) {
    return {
      safe: false,
      error: `Upload blocked: Executable or script files (.${finalExt}) are strictly prohibited for system security.`
    };
  }

  // 4. Double extension detection (e.g. "invoice.pdf.exe" or "report.exe.pdf")
  for (let i = 0; i < parts.length - 1; i++) {
    const intermediateExt = parts[i];
    if (DANGEROUS_EXTENSIONS.has(intermediateExt)) {
      return {
        safe: false,
        error: `Upload blocked: Double or masked executable extension (.${intermediateExt}) detected in file name.`
      };
    }
  }

  return { safe: true };
}

/**
 * Throws an Error if the file fails security validation.
 */
export function assertFileSecurity(fileName: string, fileSize?: number): void {
  const result = validateFileSecurity(fileName, fileSize);
  if (!result.safe) {
    throw new Error(result.error || "File upload blocked by security guard.");
  }
}

/**
 * Sanitizes file name into an alphanumeric ASCII string with safe dots and dashes.
 */
export function sanitizeFileName(fileName: string): string {
  return fileName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_{2,}/g, "_")
    .slice(-150);
}

const MIME_BY_EXT: Record<string, string> = {
  // Documents & Text
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  xlsb: "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  txt: "text/plain",
  log: "text/plain",
  md: "text/markdown",
  json: "application/json",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  html: "text/html",
  htm: "text/html",
  eml: "message/rfc822",
  msg: "application/vnd.ms-outlook",
  // Images
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  tiff: "image/tiff",
  tif: "image/tiff",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  // Design & CAD / Engineering
  psd: "image/vnd.adobe.photoshop",
  ai: "application/postscript",
  eps: "application/postscript",
  dwg: "application/acad",
  dxf: "application/dxf",
  step: "application/step",
  stp: "application/step",
  stl: "model/stl",
  ifc: "application/x-step",
  // Archives
  zip: "application/zip",
  rar: "application/x-rar-compressed",
  "7z": "application/x-7z-compressed",
  tar: "application/x-tar",
  gz: "application/gzip",
  bz2: "application/x-bzip2",
  // Audio / Video
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
};

/**
 * Resolves a content MIME type from file extension when browser omits it or reports octet-stream.
 */
export function resolveMimeFromExtension(fileName: string, clientMime?: string | null): string {
  const cleanClient = (clientMime || "").trim();
  if (cleanClient && cleanClient !== "application/octet-stream") {
    return cleanClient;
  }
  const ext = (fileName || "").split(".").pop()?.toLowerCase() || "";
  return MIME_BY_EXT[ext] || "application/octet-stream";
}
