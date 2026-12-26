// Solis design tokens — "Solar Serenity" palette
// Light, minimalist ivory / alabaster / cream canvases with warm amber,
// champagne gold, rose quartz, and muted terracotta accents.
// Typography uses deep charcoal and rich espresso inks for editorial readability.

import { Platform } from "react-native";

export const colors = {
  // Surfaces
  bg: "#FAF6EE",           // warm cream
  surface: "#FFFDF7",      // ivory
  surfaceAlt: "#F3ECDF",   // warm alabaster
  surfaceWarm: "#FDF3E6",  // soft champagne tint
  border: "rgba(58,36,24,0.10)",
  borderStrong: "rgba(201,151,53,0.45)",

  // Accents
  primary: "#C9A24E",      // champagne gold
  primaryDeep: "#A87E2C",  // amber-gold
  // Text-safe accents (>= 4.5:1 on the cream/ivory canvases) for small
  // labels, outlines and filled buttons with light text.
  primaryInk: "#7A5714",   // deep gold
  terracottaInk: "#8E4634",
  sageInk: "#4F6334",
  amber: "#E08A3C",        // warm amber
  rose: "#D8A5A1",         // rose quartz
  terracotta: "#B05E48",   // muted terracotta
  sage: "#9CAF7A",         // sage moss
  taupe: "#A88F7F",        // warm taupe

  // Inks
  textPrimary: "#2A1B14",  // rich espresso
  textMuted: "#6B5747",    // deep charcoal warm
  textFaint: "rgba(42,27,20,0.42)",

  // Legacy aliases kept for backwards-compat with components
  silver: "#9CAF7A",       // (was lunar silver — now sage on light theme)

  // Phase palette — readable on cream backgrounds
  phases: {
    menstrual: "#B05E48",
    follicular: "#9CAF7A",
    ovulatory: "#C9A24E",
    luteal: "#C49E97",
    baseline: "#8A7E72",
  } as Record<string, string>,

  danger: "#C04A2C",
} as const;

export const radius = {
  sm: 8,
  md: 14,
  lg: 22,
  pill: 999,
} as const;

export const spacing = (n: number) => n * 8;

export const fonts = {
  heading: undefined as undefined,
  body: undefined as undefined,
} as const;


// ---------------------------------------------------------------------------
// Phase 14d-Final Sprint C — Cross-platform shadow helper.
// React Native Web warns when `shadow*` style props are present; iOS still
// supports them; Android needs `elevation`.  This helper emits the right
// shape per platform so console warnings are eliminated without losing the
// native blur/glow behavior.
// ---------------------------------------------------------------------------

export function softShadow(opts: {
  color?: string;
  opacity?: number;
  radius?: number;
  offsetX?: number;
  offsetY?: number;
  elevation?: number;
}) {
  const color = opts.color ?? "#000";
  const opacity = opts.opacity ?? 0.08;
  const radius = opts.radius ?? 12;
  const ox = opts.offsetX ?? 0;
  const oy = opts.offsetY ?? 4;
  const elevation = opts.elevation ?? 2;

  if (Platform.OS === "web") {
    // Convert alpha into an rgba string the browser will accept.
    return { boxShadow: `${ox}px ${oy}px ${radius}px ${rgba(color, opacity)}` };
  }
  if (Platform.OS === "android") {
    return { elevation };
  }
  // iOS — native shadow* props are still the canonical surface.
  return {
    shadowColor: color,
    shadowOpacity: opacity,
    shadowRadius: radius,
    shadowOffset: { width: ox, height: oy },
  };
}

function rgba(color: string, opacity: number): string {
  // Accepts #RRGGBB, #RGB, or rgba(...) and forces opacity.
  if (color.startsWith("rgba")) return color;
  if (color.startsWith("rgb(")) return color.replace("rgb(", "rgba(").replace(")", `, ${opacity})`);
  let hex = color.replace("#", "");
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}
