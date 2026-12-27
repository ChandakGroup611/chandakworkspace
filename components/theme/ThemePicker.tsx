"use client";

/**
 * Enterprise "Appearance" panel.
 * Renders all 12 themes from their real CSS tokens, plus Theme Mode (Light/Dark/System),
 * Accent Colour, Density, Typography (Font, Base/Secondary Size, Weight, Line Height),
 * a real-time Live Preview, and explicit Save Changes / Cancel / Reset controls.
 */
import React, { useEffect, useRef, useState } from "react";
import { Check, RotateCcw, Save, X } from "lucide-react";
import { toast } from "react-toastify";
import { cn } from "@/lib/utils";
import { AppButton } from "@/components/ui/AppButton";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { useTheme, type AccentColorType } from "./ThemeProvider";
import {
  THEMES,
  ACCENTS,
  DENSITIES,
  FONTS,
  WEIGHT_PROFILES,
  LINE_HEIGHTS,
  THEME_MODE_PREFS,
  DEFAULT_THEME,
  type ThemeId,
  type FontId,
  type WeightProfile,
  type LineHeightId,
  type ThemeModePref,
} from "./theme-registry";

type Snapshot = {
  theme: ThemeId;
  modePref: ThemeModePref;
  density: (typeof DENSITIES)[number];
  fontFamily: FontId;
  fontWeightProfile: WeightProfile;
  lineHeight: LineHeightId;
  accentColor: AccentColorType;
  baseFontSize: number;
  subtextFontSize: number;
};

function ThemeTile({
  id,
  label,
  blurb,
  active,
  onSelect,
}: {
  id: ThemeId;
  label: string;
  blurb: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={cn(
        "group rounded-[10px] border bg-surface p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
        active ? "border-primary ring-1 ring-primary" : "border-border hover:border-border-active"
      )}
    >
      <div
        data-theme={id}
        className="pointer-events-none flex h-[84px] overflow-hidden rounded-md border border-border"
        aria-hidden
      >
        <div className="w-[26%] space-y-1 border-r border-sidebar-border bg-sidebar p-1.5">
          <div className="h-1.5 w-3/4 rounded-sm bg-sidebar-muted/50" />
          <div className="h-2.5 rounded-sm border-l-2 border-sidebar-indicator bg-sidebar-active" />
          <div className="h-1.5 w-2/3 rounded-sm bg-sidebar-muted/40" />
          <div className="h-1.5 w-1/2 rounded-sm bg-sidebar-muted/40" />
        </div>
        <div className="flex-1 space-y-1.5 bg-background p-2">
          <div className="flex items-center justify-between">
            <div className="h-1.5 w-1/3 rounded-sm bg-foreground/70" />
            <div className="h-3 w-8 rounded-sm bg-primary" />
          </div>
          <div className="space-y-1 rounded-sm border border-border bg-surface p-1.5">
            <div className="h-1 w-full rounded-sm bg-muted/30" />
            <div className="flex gap-1">
              <span className="h-1.5 w-5 rounded-full bg-success" />
              <span className="h-1.5 w-5 rounded-full bg-warning" />
              <span className="h-1.5 w-5 rounded-full bg-danger" />
            </div>
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-foreground">{label}</span>
        {active && <Check className="h-4 w-4 text-accent-soft-text" aria-hidden />}
      </div>
      <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted">{blurb}</p>
    </button>
  );
}

export function ThemePicker() {
  const {
    theme,
    modePref,
    density,
    fontFamily,
    fontWeightProfile,
    lineHeight,
    accentColor,
    baseFontSize,
    subtextFontSize,
    setTheme,
    setModePref,
    setDensity,
    setFontFamily,
    setFontWeightProfile,
    setLineHeight,
    setAccentColor,
    setBaseFontSize,
    setSubtextFontSize,
    resetToDefaults,
    hydrated,
    applySnapshot,
  } = useTheme();

  const [savedSnapshot, setSavedSnapshot] = useState<Snapshot>(() => ({
    theme,
    modePref,
    density,
    fontFamily,
    fontWeightProfile,
    lineHeight,
    accentColor,
    baseFontSize,
    subtextFontSize,
  }));
  const didSyncSnapshot = useRef(false);
  const [saving, setSaving] = useState(false);

  // Sync the baseline snapshot once DB hydration completes so Cancel restores real saved values
  // and "Unsaved changes" is never shown falsely on initial load.
  useEffect(() => {
    if (!hydrated || didSyncSnapshot.current) return;
    didSyncSnapshot.current = true;
    setSavedSnapshot({
      theme,
      modePref,
      density,
      fontFamily,
      fontWeightProfile,
      lineHeight,
      accentColor,
      baseFontSize,
      subtextFontSize,
    });
  }, [hydrated, theme, modePref, density, fontFamily, fontWeightProfile, lineHeight, accentColor, baseFontSize, subtextFontSize]);

  const isDirty =
    didSyncSnapshot.current &&
    (savedSnapshot.theme !== theme ||
      savedSnapshot.modePref !== modePref ||
      savedSnapshot.density !== density ||
      savedSnapshot.fontFamily !== fontFamily ||
      savedSnapshot.fontWeightProfile !== fontWeightProfile ||
      savedSnapshot.lineHeight !== lineHeight ||
      savedSnapshot.accentColor !== accentColor ||
      savedSnapshot.baseFontSize !== baseFontSize ||
      savedSnapshot.subtextFontSize !== subtextFontSize);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  async function handleSave() {
    setSaving(true);
    try {
      const { saveDesignPreferences } = await import("@/lib/actions/preferences");
      const next: Snapshot = {
        theme,
        modePref,
        density,
        fontFamily,
        fontWeightProfile,
        lineHeight,
        accentColor,
        baseFontSize,
        subtextFontSize,
      };
      const res = await saveDesignPreferences(next as unknown as Record<string, unknown>);
      if (!res?.success) {
        toast.error(res?.error || "Could not save appearance preferences.");
        return;
      }
      setSavedSnapshot(next);
      toast.success("Appearance settings saved");
    } catch {
      toast.error("Could not save appearance preferences.");
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    applySnapshot(savedSnapshot);
  }

  async function handleReset() {
    const ok = await confirmAction({
      title: "Reset appearance to defaults?",
      description: `Restores ${THEMES.find((t) => t.id === DEFAULT_THEME)?.label || "default"} theme, Inter font, Normal line height, and Comfortable density.`,
      confirmLabel: "Reset defaults",
    });
    if (!ok) return;
    resetToDefaults();
    toast.success("Appearance reset to defaults");
  }

  const groups = ["Light", "Dark", "Accessibility"] as const;

  return (
    <div className="space-y-7">
      {/* A. Theme Mode */}
      <section className="space-y-2.5">
        <h3 className="theme-label">Theme mode</h3>
        <div role="radiogroup" aria-label="Theme mode" className="flex flex-wrap gap-2">
          {THEME_MODE_PREFS.map((m) => {
            const active = modePref === m;
            return (
              <AppButton
                key={m}
                type="button"
                role="radio"
                aria-checked={active}
                size="md"
                variant={active ? "primary" : "outline"}
                className="capitalize"
                onClick={() => setModePref(m)}
              >
                {m === "system" ? "System (auto)" : m}
              </AppButton>
            );
          })}
        </div>
        <p className="text-[12px] text-muted">
          Switching mode preserves your font family, text sizes, weight, line height, density, and accent colour.
        </p>
      </section>

      {/* B. Theme Selection (12 Themes) */}
      {groups.map((g) => (
        <section key={g} aria-labelledby={`theme-group-${g}`} className="space-y-3">
          <h3 id={`theme-group-${g}`} className="theme-label">
            {g} themes ({THEMES.filter((t) => t.group === g).length})
          </h3>
          <div
            role="radiogroup"
            aria-label={`${g} themes`}
            className="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-3"
          >
            {THEMES.filter((t) => t.group === g).map((t) => (
              <ThemeTile
                key={t.id}
                id={t.id}
                label={t.label}
                blurb={t.blurb}
                active={theme === t.id}
                onSelect={() => setTheme(t.id)}
              />
            ))}
          </div>
        </section>
      ))}

      {/* C. Accent Colour */}
      <section className="space-y-3">
        <h3 className="theme-label">Accent colour</h3>
        <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => {
            const active = accentColor === a.id;
            return (
              <AppButton
                key={a.id}
                type="button"
                role="radio"
                aria-checked={active}
                size="md"
                variant={active ? "secondary" : "outline"}
                onClick={() => setAccentColor(a.id)}
              >
                {a.swatch ? (
                  <span className="h-3.5 w-3.5 rounded-full" style={{ background: a.swatch }} />
                ) : (
                  <span className="h-3.5 w-3.5 rounded-full border border-border-active bg-sunken" />
                )}
                {a.label}
              </AppButton>
            );
          })}
        </div>
      </section>

      {/* D. Density & Line Height */}
      <div className="grid gap-6 sm:grid-cols-2">
        <section className="space-y-2.5">
          <h3 className="theme-label">Interface density</h3>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Density">
            {DENSITIES.map((d) => (
              <AppButton
                key={d}
                type="button"
                role="tab"
                aria-selected={density === d}
                size="md"
                variant={density === d ? "primary" : "outline"}
                className="capitalize"
                onClick={() => setDensity(d)}
              >
                {d}
              </AppButton>
            ))}
          </div>
          <p className="text-[12px] text-muted">Dense fits about 40% more table rows on screen.</p>
        </section>

        <section className="space-y-2.5">
          <h3 className="theme-label">Line height</h3>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Line height">
            {(Object.keys(LINE_HEIGHTS) as LineHeightId[]).map((lh) => (
              <AppButton
                key={lh}
                type="button"
                role="tab"
                aria-selected={lineHeight === lh}
                size="md"
                variant={lineHeight === lh ? "primary" : "outline"}
                onClick={() => setLineHeight(lh)}
              >
                {LINE_HEIGHTS[lh].label}
              </AppButton>
            ))}
          </div>
          <p className="text-[12px] text-muted">Controls vertical rhythm across paragraphs and lists.</p>
        </section>
      </div>

      {/* E. Typography */}
      <section className="space-y-4 rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <h3 className="theme-label">Typography</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-foreground">Font family</span>
            <select
              id="theme-font-family"
              name="fontFamily"
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value)}
              className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-3 text-[13.5px] text-foreground"
            >
              {(Object.keys(FONTS) as FontId[]).map((f) => (
                <option key={f} value={f}>
                  {FONTS[f].label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-foreground">Font weight</span>
            <select
              id="theme-font-weight"
              name="fontWeightProfile"
              value={fontWeightProfile}
              onChange={(e) => setFontWeightProfile(e.target.value as WeightProfile)}
              className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-3 text-[13.5px] capitalize text-foreground"
            >
              {(Object.keys(WEIGHT_PROFILES) as WeightProfile[]).map((w) => (
                <option key={w} value={w}>
                  {w.charAt(0).toUpperCase() + w.slice(1)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-foreground">Base text size · {baseFontSize}px</span>
            <input
              id="base-font-size"
              name="baseFontSize"
              type="range"
              min={12}
              max={20}
              step={1}
              value={baseFontSize}
              onChange={(e) => setBaseFontSize(Number(e.target.value))}
              className="w-full accent-[var(--btn-primary-bg)]"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-foreground">
              Secondary text size · {subtextFontSize}px
            </span>
            <input
              id="subtext-font-size"
              name="subtextFontSize"
              type="range"
              min={10}
              max={18}
              step={1}
              value={subtextFontSize}
              onChange={(e) => setSubtextFontSize(Number(e.target.value))}
              className="w-full accent-[var(--btn-primary-bg)]"
            />
          </label>
        </div>
      </section>

      {/* F. Live Preview */}
      <section className="space-y-3 rounded-[var(--radius-card)] border border-border bg-sunken/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="theme-label">Live preview</h3>
          <span className="text-[12px] text-muted">Updates immediately with active theme tokens</span>
        </div>
        <div className="rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[15px] font-semibold text-heading">Quarterly Project Summary</p>
              <p className="text-[12.5px] text-muted">Active milestones, approvals, and SLA status across modules.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <AppButton type="button" size="md" variant="outline">
                Cancel
              </AppButton>
              <AppButton type="button" size="md" variant="primary">
                Primary Action
              </AppButton>
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <input
              id="theme-preview-input"
              name="previewInput"
              type="text"
              readOnly
              value="Sample form input field"
              className="h-[var(--control-h,36px)] rounded-[var(--radius-input)] border border-border bg-surface px-3 text-[13.5px] text-foreground"
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-success-text">
                On track
              </span>
              <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-warning-text">
                Pending
              </span>
              <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-danger-text">
                Overdue
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* G. Save / Cancel / Reset Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            type="button"
            size="md"
            variant="ghost"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={handleReset}
          >
            Reset to defaults
          </AppButton>
          {isDirty && (
            <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-warning-text">
              Unsaved changes
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            type="button"
            size="md"
            variant="outline"
            leftIcon={<X className="h-4 w-4" />}
            disabled={!isDirty || saving}
            onClick={handleCancel}
          >
            Cancel
          </AppButton>
          <AppButton
            type="button"
            size="md"
            variant="primary"
            isLoading={saving}
            leftIcon={<Save className="h-4 w-4" />}
            onClick={handleSave}
          >
            Save changes
          </AppButton>
        </div>
      </div>
    </div>
  );
}
