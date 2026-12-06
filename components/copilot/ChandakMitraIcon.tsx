import React from "react";

interface ChandakMitraIconProps {
  className?: string;
  size?: number | string;
  animated?: boolean;
}

/**
 * Chandak Mitra Mascot Icon — High-Visibility, Ultra-Crisp & Friendly
 * 
 * Engineered for maximum visibility across dark and light themes:
 * - Bright ivory face base with 100% contrast against any background
 * - Bold #0F172A expressive facial features (wink + shine eye + joyful open smile)
 * - Cheerful golden-amber real estate hardhat with 3D brim & Chandak apex mark
 * - Vibrant electric-cyan helper beacon sparkle
 */
export function ChandakMitraIcon({ className = "h-5 w-5", size, animated = false }: ChandakMitraIconProps) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={size ? { width: size, height: size } : undefined}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cm-helmet-grad" x1="18" y1="4" x2="18" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--warning-soft)" />
          <stop offset="100%" stopColor="var(--warning)" />
        </linearGradient>
        <linearGradient id="cm-face-grad" x1="18" y1="16" x2="18" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--bg-surface)" />
          <stop offset="100%" stopColor="var(--bg-sunken)" />
        </linearGradient>
      </defs>

      {/* Outer soft ambient glow ring for instant recognition */}
      <circle cx="18" cy="18" r="17.2" fill="var(--warning-soft)" stroke="var(--warning-border)" strokeWidth="0.8" />

      {/* Head / Face Base */}
      <circle cx="18" cy="21.5" r="11" fill="url(#cm-face-grad)" stroke="var(--warning-border)" strokeWidth="1.2" />

      {/* Cute Rosy Blush Cheeks */}
      <ellipse cx="11" cy="24.5" rx="2" ry="1.2" fill="var(--danger)" fillOpacity="0.65" />
      <ellipse cx="25" cy="24.5" rx="2" ry="1.2" fill="var(--danger)" fillOpacity="0.65" />

      {/* Left Eye: Playful, Cheerful Wink */}
      <path
        d="M 12 21 C 13 19 15.5 19 16.5 21"
        stroke="var(--text-primary)"
        strokeWidth="2.2"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M 11.8 21.2 L 10.5 20"
        stroke="var(--text-primary)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* Right Eye: Big, Curious Eye with Double Twinkle */}
      <circle cx="22.5" cy="20.5" r="2.8" fill="var(--text-primary)" />
      <circle cx="23.6" cy="19.4" r="1" fill="var(--bg-surface)" />
      <circle cx="21.7" cy="21.6" r="0.45" fill="var(--bg-surface)" />

      {/* Warm, Joyful Open Smile */}
      <path
        d="M 14.2 24.5 C 14.2 29.2 21.8 29.2 21.8 24.5 Z"
        fill="var(--danger-solid)"
        stroke="var(--text-primary)"
        strokeWidth="1.2"
      />
      {/* Top Teeth */}
      <path
        d="M 14.8 24.5 Q 18 25.8 21.2 24.5"
        fill="var(--bg-surface)"
        stroke="var(--bg-surface)"
        strokeWidth="1"
      />
      {/* Friendly Tongue */}
      <path
        d="M 16 27.2 Q 18 26 20 27.2 C 20 28.5 16 28.5 16 27.2 Z"
        fill="var(--danger)"
      />

      {/* Real Estate Safety Hardhat Dome */}
      <path
        d="M 7.5 15.5 C 7.5 7.8 12 4 18 4 C 24 4 28.5 7.8 28.5 15.5 Z"
        fill="url(#cm-helmet-grad)"
        stroke="var(--warning-text)"
        strokeWidth="0.8"
      />

      {/* Hardhat Center Spine / Ridge Highlight */}
      <path
        d="M 16.8 4.2 C 16.8 4.2 18 3.8 19.2 4.2 V 13 H 16.8 V 4.2 Z"
        fill="var(--warning-soft)"
      />

      {/* Hardhat Lower Brim: Crisp extruded visor */}
      <rect x="5.5" y="14.2" width="25" height="3.2" rx="1.6" fill="var(--warning-text)" />
      <line x1="7.5" y1="15.2" x2="28.5" y2="15.2" stroke="var(--warning-soft)" strokeWidth="0.9" strokeLinecap="round" />

      {/* Chandak Apex Triangle Mark on Helmet */}
      <polygon points="18,7.5 15.5,11.5 20.5,11.5" fill="var(--text-primary)" />
      <polygon points="18,8.5 16.3,10.8 19.7,10.8" fill="var(--warning-soft)" />

      {/* Helper Sparkle Beacon */}
      <path
        d="M 30 1.5 L 31 4.5 L 34 5.5 L 31 6.5 L 30 9.5 L 29 6.5 L 26 5.5 L 29 4.5 Z"
        fill="var(--info)"
        className={animated ? "animate-pulse origin-center" : ""}
      />
      <circle cx="30" cy="5.5" r="0.75" fill="var(--bg-surface)" />
    </svg>
  );
}
