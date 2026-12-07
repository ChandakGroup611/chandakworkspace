"use client";

/**
 * Package / category icons (owner's request, 7 Dec 2026: "change emoji style").
 * Categories keep the emoji they were saved with (no data change); on screen each one is drawn as
 * a line icon in the app's own style. Unknown or empty values get a neutral layers icon.
 */
import React from "react";
import {
  Building2,
  Construction,
  Zap,
  BrickWall,
  Building,
  Trees,
  Sofa,
  Mountain,
  Flame,
  Leaf,
  Car,
  Monitor,
  Microscope,
  Ruler,
  ClipboardList,
  Settings,
  Folder,
  Snowflake,
  Droplets,
  Lightbulb,
  Layers,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "🏛️": Building2,
  "🏛": Building2,
  "🏗️": Construction,
  "🏗": Construction,
  "⚡": Zap,
  "🧱": BrickWall,
  "🏢": Building,
  "🌳": Trees,
  "🛋️": Sofa,
  "🛋": Sofa,
  "⛰️": Mountain,
  "⛰": Mountain,
  "🔥": Flame,
  "🌱": Leaf,
  "🚗": Car,
  "💻": Monitor,
  "🔬": Microscope,
  "📐": Ruler,
  "📋": ClipboardList,
  "⚙️": Settings,
  "⚙": Settings,
  "📁": Folder,
  "❄️": Snowflake,
  "❄": Snowflake,
  "🚰": Droplets,
  "💡": Lightbulb,
};

/** The emoji choices offered when a category is created or edited (same values as before). */
export const CATEGORY_ICON_CHOICES = ["🏛️", "🏗️", "⚡", "🧱", "🏢", "🌳", "🛋️", "⛰️", "🔥", "🌱", "🚗", "💻", "🔬", "📐", "📋", "⚙️"];

export function CategoryIcon({ icon, className = "h-4 w-4" }: { icon?: string | null; className?: string }) {
  const Icon = (icon && ICONS[icon.trim()]) || Layers;
  return <Icon className={`${className} shrink-0 text-accent-soft-text`} aria-hidden />;
}
