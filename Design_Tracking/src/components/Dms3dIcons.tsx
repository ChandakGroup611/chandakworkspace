"use client";

import React, { useId } from "react";

interface FolderPalette {
  key: string;
  label: string;
  swatchToken: string;
  backStart: string;
  backEnd: string;
  frontStart: string;
  frontMid: string;
  frontEnd: string;
  stroke: string;
  peekAccent: string;
}

const makePalette = (key: string, label: string, token: string): FolderPalette => ({
  key,
  label,
  swatchToken: token,
  backStart: token,
  backEnd: `color-mix(in srgb, ${token} 70%, var(--text-primary))`,
  frontStart: `color-mix(in srgb, ${token} 36%, var(--bg-surface))`,
  frontMid: token,
  frontEnd: `color-mix(in srgb, ${token} 78%, var(--text-primary))`,
  stroke: `color-mix(in srgb, ${token} 60%, var(--text-primary))`,
  peekAccent: `color-mix(in srgb, ${token} 28%, var(--bg-surface))`,
});

export const DMS_FOLDER_COLORS = [
  { key: "blue", label: "Cobalt Blue", token: "var(--info)" },
  { key: "amber", label: "Warm Amber", token: "var(--warning)" },
  { key: "emerald", label: "Emerald Green", token: "var(--success)" },
  { key: "violet", label: "Royal Accent", token: "var(--accent-primary)" },
  { key: "rose", label: "Crimson Rose", token: "var(--danger)" },
  { key: "teal", label: "Teal Cyan", token: "var(--chart-2)" },
  { key: "indigo", label: "Indigo Steel", token: "var(--chart-4)" },
  { key: "slate", label: "Graphite Slate", token: "var(--text-muted)" },
] as const;

const FOLDER_PALETTES: FolderPalette[] = DMS_FOLDER_COLORS.map((c) =>
  makePalette(c.key, c.label, c.token)
);

function pickFolderPalette(
  folderName?: string | null,
  colorIndex?: number,
  colorToken?: string | null
): FolderPalette {
  const token = String(colorToken || "").trim().toLowerCase();
  if (token) {
    const byKey = FOLDER_PALETTES.find((p) => p.key === token);
    if (byKey) return byKey;
  }
  if (typeof colorIndex === "number" && Number.isFinite(colorIndex)) {
    return FOLDER_PALETTES[Math.abs(Math.floor(colorIndex)) % FOLDER_PALETTES.length];
  }
  const name = String(folderName || "").trim().toLowerCase();
  if (!name) return FOLDER_PALETTES[1]; // Default Warm Amber
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return FOLDER_PALETTES[hash % FOLDER_PALETTES.length];
}

interface Dms3dFolderIconProps {
  open?: boolean;
  selected?: boolean;
  folderName?: string | null;
  colorIndex?: number;
  colorToken?: string | null;
  className?: string;
}

/**
 * High-depth 3D layered folder SVG icon supporting explicit color tokens,
 * twin internal sheet peeks, specular rim highlight, and bevelled front lid.
 */
export function Dms3dFolderIcon({
  open = false,
  selected = false,
  folderName,
  colorIndex,
  colorToken,
  className = "h-4 w-4 shrink-0",
}: Dms3dFolderIconProps) {
  const uid = useId().replace(/:/g, "");
  const backId = `fld-back-${uid}`;
  const frontId = `fld-front-${uid}`;
  const rimId = `fld-rim-${uid}`;
  const palette = pickFolderPalette(folderName, colorIndex, colorToken);

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={backId} x1="2" y1="3" x2="21" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.backStart} />
          <stop offset="100%" stopColor={palette.backEnd} />
        </linearGradient>
        <linearGradient id={frontId} x1="3" y1="7" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.frontStart} />
          <stop offset="42%" stopColor={palette.frontMid} />
          <stop offset="100%" stopColor={palette.frontEnd} />
        </linearGradient>
        <linearGradient id={rimId} x1="12" y1="8" x2="12" y2="13" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-surface)" stopOpacity="0.85" />
          <stop offset="100%" stopColor="var(--bg-surface)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Soft ground ellipse shadow */}
      <ellipse cx="12" cy="21.0" rx="8.8" ry="1.3" fill="var(--text-primary)" fillOpacity={selected ? "0.26" : "0.16"} />

      {/* Back folder tab & shell */}
      <path
        d="M2.4 5.9C2.4 4.74 3.34 3.8 4.5 3.8H9.1C9.75 3.8 10.36 4.1 10.76 4.6L11.88 6.0C12.14 6.32 12.53 6.5 12.94 6.5H19.5C20.66 6.5 21.6 7.44 21.6 8.6V17.7C21.6 18.86 20.66 19.8 19.5 19.8H4.5C3.34 19.8 2.4 18.86 2.4 17.7V5.9Z"
        fill={`url(#${backId})`}
      />

      {/* Twin internal 3D document sheets peeking out */}
      <rect
        x="5.0"
        y={open ? "5.2" : "6.3"}
        width="14.0"
        height="4.4"
        rx="1.0"
        fill="var(--bg-sunken)"
        stroke={palette.peekAccent}
        strokeWidth="0.6"
      />
      <rect
        x="4.2"
        y={open ? "6.1" : "7.0"}
        width="15.6"
        height="4.8"
        rx="1.15"
        fill="var(--bg-surface)"
        stroke={palette.peekAccent}
        strokeWidth="0.7"
      />
      <rect x="6.0" y={open ? "7.4" : "8.1"} width="7.2" height="0.9" rx="0.45" fill={palette.frontMid} fillOpacity="0.55" />

      {/* Bevelled front flap */}
      {open ? (
        <path
          d="M1.9 10.2C1.78 9.26 2.52 8.45 3.46 8.45H20.54C21.48 8.45 22.22 9.26 22.1 10.2L21.05 18.1C20.9 19.12 20.04 19.88 19.0 19.88H5.0C3.96 19.88 3.1 19.12 2.95 18.1L1.9 10.2Z"
          fill={`url(#${frontId})`}
          stroke={palette.stroke}
          strokeOpacity="0.32"
          strokeWidth="0.65"
        />
      ) : (
        <path
          d="M2.4 9.5C2.4 8.56 3.16 7.8 4.1 7.8H19.9C20.84 7.8 21.6 8.56 21.6 9.5V17.9C21.6 18.95 20.75 19.8 19.7 19.8H4.3C3.25 19.8 2.4 18.95 2.4 17.9V9.5Z"
          fill={`url(#${frontId})`}
          stroke={palette.stroke}
          strokeOpacity="0.32"
          strokeWidth="0.65"
        />
      )}

      {/* Subtle embossed crease + top specular rim highlight */}
      <path
        d={open ? "M3.5 9.0H20.5" : "M3.8 8.4H20.2"}
        stroke={`url(#${rimId})`}
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path
        d={open ? "M5.4 16.9H18.6" : "M5.2 17.2H18.8"}
        stroke={palette.stroke}
        strokeOpacity="0.22"
        strokeWidth="0.7"
        strokeLinecap="round"
      />

      {/* Selected indicator */}
      {selected && <circle cx="18.8" cy="16.8" r="1.35" fill="var(--bg-surface)" fillOpacity="0.95" />}
    </svg>
  );
}

interface Dms3dFileIconProps {
  fileName?: string | null;
  className?: string;
}

interface FileVisualStyle {
  label: string;
  badgeStart: string;
  badgeEnd: string;
  foldColor: string;
  accentTint: string;
}

const makeFileStyle = (label: string, token: string): FileVisualStyle => ({
  label,
  badgeStart: token,
  badgeEnd: `color-mix(in srgb, ${token} 74%, var(--text-primary))`,
  foldColor: `color-mix(in srgb, ${token} 22%, var(--bg-surface))`,
  accentTint: `color-mix(in srgb, ${token} 48%, var(--bg-surface))`,
});

function getFileStyle(fileName?: string | null): FileVisualStyle {
  const ext = String(fileName || "")
    .trim()
    .split(".")
    .pop()
    ?.toLowerCase();

  switch (ext) {
    case "pdf":
      return makeFileStyle("PDF", "var(--danger)");
    case "xls":
    case "xlsx":
    case "csv":
      return makeFileStyle(ext === "csv" ? "CSV" : "XLS", "var(--success)");
    case "doc":
    case "docx":
    case "txt":
    case "rtf":
      return makeFileStyle("DOC", "var(--info)");
    case "dwg":
    case "dxf":
    case "rvt":
    case "ifc":
      return makeFileStyle("CAD", "var(--accent-primary)");
    case "png":
    case "jpg":
    case "jpeg":
    case "webp":
    case "gif":
    case "svg":
      return makeFileStyle("IMG", "var(--warning)");
    case "zip":
    case "rar":
    case "7z":
      return makeFileStyle("ZIP", "var(--text-muted)");
    default:
      return makeFileStyle("FILE", "var(--chart-2)");
  }
}

/**
 * Dimensional 3D folded-sheet file SVG icon with crisp edge extrusion and extension ribbon.
 */
export function Dms3dFileIcon({ fileName, className = "h-5 w-5 shrink-0" }: Dms3dFileIconProps) {
  const uid = useId().replace(/:/g, "");
  const sheetId = `file-sheet-${uid}`;
  const badgeId = `file-badge-${uid}`;
  const style = getFileStyle(fileName);

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={sheetId} x1="4" y1="2" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-surface)" />
          <stop offset="100%" stopColor="var(--bg-sunken)" />
        </linearGradient>
        <linearGradient id={badgeId} x1="2" y1="12" x2="18" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={style.badgeStart} />
          <stop offset="100%" stopColor={style.badgeEnd} />
        </linearGradient>
      </defs>

      {/* Soft ground shadow */}
      <ellipse cx="12.5" cy="21.5" rx="7.2" ry="1.15" fill="var(--text-primary)" fillOpacity="0.15" />

      {/* Back extruded depth edge */}
      <path
        d="M6.4 3.4H15.8L20.8 8.4V20.2C20.8 20.86 20.26 21.4 19.6 21.4H6.4"
        fill="var(--bg-sunken)"
        stroke="var(--border-subtle)"
        strokeWidth="0.5"
      />

      {/* 3D foreground document sheet */}
      <path
        d="M5.0 2.3C4.34 2.3 3.8 2.84 3.8 3.5V19.6C3.8 20.26 4.34 20.8 5.0 20.8H18.6C19.26 20.8 19.8 20.26 19.8 19.6V7.4L14.7 2.3H5.0Z"
        fill={`url(#${sheetId})`}
        stroke="var(--text-muted)"
        strokeOpacity="0.45"
        strokeWidth="0.7"
      />

      {/* Dog-ear fold + crease shadow */}
      <path d="M14.7 7.4L19.8 7.4L19.8 8.6L15.4 7.9Z" fill="var(--text-primary)" fillOpacity="0.08" />
      <path d="M14.7 2.3V6.2C14.7 6.86 15.24 7.4 15.9 7.4H19.8L14.7 2.3Z" fill={style.foldColor} />
      <path
        d="M14.7 2.3V6.2C14.7 6.86 15.24 7.4 15.9 7.4H19.8"
        stroke="var(--text-muted)"
        strokeOpacity="0.42"
        strokeWidth="0.6"
      />

      {/* Document content lines */}
      <rect x="6.4" y="6.8" width="6.2" height="1.2" rx="0.6" fill={style.accentTint} fillOpacity="0.82" />
      <rect x="6.4" y="9.2" width="10.2" height="1.1" rx="0.55" fill="var(--border-subtle)" />

      {/* 3D wrapped ribbon extension tag */}
      <rect x="2.2" y="12.3" width="14.6" height="6.4" rx="1.65" fill={`url(#${badgeId})`} />
      <rect x="2.5" y="12.5" width="14.0" height="0.75" rx="0.35" fill="var(--btn-primary-text)" fillOpacity="0.38" />
      <text
        x="9.5"
        y="16.9"
        textAnchor="middle"
        fill="var(--btn-primary-text)"
        fontSize="4.7"
        fontWeight="800"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        letterSpacing="0.3"
      >
        {style.label}
      </text>
    </svg>
  );
}
