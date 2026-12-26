import React from "react";
import Svg, {
  Circle,
  G,
  Line,
  Path,
  Polyline,
  Rect,
} from "react-native-svg";

import { colors } from "@/src/theme";

/**
 * SOLIS Brand Icon Set
 *
 * Custom SVG glyphs matching the "Solar Serenity" palette and the
 * sun/wordmark lockup. All icons share a 24px viewBox, a 1.6 default
 * stroke weight, round caps, and an optional `filled` flag where the
 * design called for a solid disc accent (e.g., Solis orb).
 *
 * Usage:  <Icon.Sun size={24} color={colors.primary} />
 */

export interface IconProps {
  size?: number;
  color?: string;
  /** When true, draws an accent fill (only respected by icons that have one) */
  filled?: boolean;
}

const DEFAULT_SIZE = 24;
const DEFAULT_STROKE = 1.6;

/** Sun with 8 evenly-spaced rays — Today tab. */
function Sun({ size = DEFAULT_SIZE, color = colors.textPrimary, filled }: IconProps) {
  const c = 12;
  const r = 4.2;
  const inner = 6.6;
  const outer = 10.2;
  const rays = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={c} cy={c} r={r} stroke={color} strokeWidth={DEFAULT_STROKE} fill={filled ? color : "none"} />
      {rays.map((a, i) => {
        const x1 = c + Math.cos(a) * inner;
        const y1 = c + Math.sin(a) * inner;
        const x2 = c + Math.cos(a) * outer;
        const y2 = c + Math.sin(a) * outer;
        return (
          <Line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={color}
            strokeWidth={DEFAULT_STROKE}
            strokeLinecap="round"
          />
        );
      })}
    </Svg>
  );
}

/** Heartbeat/pulse waveform — Insights tab. */
function Pulse({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline
        points="2,12 6,12 8,7 11,17 14,9 16,12 22,12"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** Notebook with edit line — Somatic Consultation Notes tab. Distinct from
 *  the Insights heartbeat/waveform so the two tabs read at a glance. */
function Notebook({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Outer cover with bound spine */}
      <Path
        d="M6 3 H18 A1 1 0 0 1 19 4 V20 A1 1 0 0 1 18 21 H6 A1 1 0 0 1 5 20 V4 A1 1 0 0 1 6 3 Z"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinejoin="round"
        fill="none"
      />
      <Line x1={5} y1={7} x2={19} y2={7} stroke={color} strokeWidth={DEFAULT_STROKE} strokeOpacity={0.4} />
      {/* Bookmark ribbon */}
      <Path d="M14 3 V9 L15.5 7.6 L17 9 V3" stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinejoin="round" fill="none" />
      {/* Two edit lines */}
      <Line x1={8} y1={13} x2={16} y2={13} stroke={color} strokeWidth={DEFAULT_STROKE * 0.9} strokeLinecap="round" />
      <Line x1={8} y1={16.5} x2={13} y2={16.5} stroke={color} strokeWidth={DEFAULT_STROKE * 0.9} strokeLinecap="round" />
    </Svg>
  );
}

/** Filled gold orb with halo + spark — Solis tab. */
function Orb({ size = DEFAULT_SIZE, color = colors.primary, filled = true }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx={12}
        cy={12}
        r={9}
        stroke={color}
        strokeOpacity={0.35}
        strokeWidth={1}
        fill="none"
      />
      <Circle cx={12} cy={12} r={6} fill={filled ? color : "none"} stroke={color} strokeWidth={DEFAULT_STROKE} />
      <Path
        d="M12 8 L12.6 11 L15 12 L12.6 13 L12 16 L11.4 13 L9 12 L11.4 11 Z"
        fill={filled ? "rgba(255,253,247,0.85)" : color}
        opacity={0.92}
      />
    </Svg>
  );
}

/** Vault / archway — Vault tab. Stylised as a domed entrance with a key dot. */
function Vault({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 20 V11 a8 8 0 0 1 16 0 V20"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinecap="round"
        fill="none"
      />
      <Line x1={2.5} y1={20} x2={21.5} y2={20} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
      <Path
        d="M9 20 V14 a3 3 0 0 1 6 0 V20"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx={12} cy={16.5} r={0.9} fill={color} />
    </Svg>
  );
}

/** Crescent moon — cycle/luna accent for menstrual-phase indicators. */
function Moon({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 14.5 A8 8 0 1 1 9.5 5 A6 6 0 0 0 19 14.5 Z"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/** 3-line hamburger with subtle taper — top-left nav trigger. */
function Menu({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={5} y1={7} x2={19} y2={7} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={5} y1={12} x2={17} y2={12} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={5} y1={17} x2={15} y2={17} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/** X — drawer close. */
function Close({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={6} y1={6} x2={18} y2={18} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Line x1={18} y1={6} x2={6} y2={18} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/** Person silhouette — Profile drawer entry. */
function Person({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8.5} r={3.5} stroke={color} strokeWidth={DEFAULT_STROKE} fill="none" />
      <Path
        d="M4.5 20 a7.5 7.5 0 0 1 15 0"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/** Quill / feather — Log entry. */
function Quill({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 4 C13 5 7 9 5 16 C4.5 17.8 4 19 4 20 L8 20 C9 20 10.2 19.5 12 19 C19 17 21 11 20 4 Z"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinejoin="round"
        fill="none"
      />
      <Line x1={4} y1={20} x2={11} y2={13} stroke={color} strokeWidth={1.2} strokeLinecap="round" />
    </Svg>
  );
}

/** Crown — Subscription tier. */
function Crown({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 17 L4.5 8 L9 12 L12 6 L15 12 L19.5 8 L21 17 Z"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinejoin="round"
        fill="none"
      />
      <Line x1={4} y1={19.5} x2={20} y2={19.5} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
    </Svg>
  );
}

/** Gear — Settings. */
function Gear({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  const teeth = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {teeth.map((a, i) => {
        const x1 = 12 + Math.cos(a) * 7;
        const y1 = 12 + Math.sin(a) * 7;
        const x2 = 12 + Math.cos(a) * 10;
        const y2 = 12 + Math.sin(a) * 10;
        return (
          <Line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={1.8} strokeLinecap="round" />
        );
      })}
      <Circle cx={12} cy={12} r={6.5} stroke={color} strokeWidth={DEFAULT_STROKE} fill="none" />
      <Circle cx={12} cy={12} r={2.2} stroke={color} strokeWidth={DEFAULT_STROKE} fill="none" />
    </Svg>
  );
}

/** Info circle — About. */
function Info({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={DEFAULT_STROKE} fill="none" />
      <Line x1={12} y1={11} x2={12} y2={16.5} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
      <Circle cx={12} cy={7.6} r={1.05} fill={color} />
    </Svg>
  );
}

/** Life ring — Help. */
function Help({ size = DEFAULT_SIZE, color = colors.textPrimary }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={DEFAULT_STROKE} fill="none" />
      <Circle cx={12} cy={12} r={3.5} stroke={color} strokeWidth={DEFAULT_STROKE} fill="none" />
      <Line x1={5.5} y1={5.5} x2={9.4} y2={9.4} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
      <Line x1={18.5} y1={5.5} x2={14.6} y2={9.4} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
      <Line x1={5.5} y1={18.5} x2={9.4} y2={14.6} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
      <Line x1={18.5} y1={18.5} x2={14.6} y2={14.6} stroke={color} strokeWidth={DEFAULT_STROKE} strokeLinecap="round" />
    </Svg>
  );
}

/** Chevron right — list affordance. */
function ChevronRight({ size = DEFAULT_SIZE, color = colors.textFaint }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polyline
        points="9,6 15,12 9,18"
        stroke={color}
        strokeWidth={DEFAULT_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export const Icon = {
  Sun,
  Pulse,
  Notebook,
  Orb,
  Vault,
  Moon,
  Menu,
  Close,
  Person,
  Quill,
  Crown,
  Gear,
  Info,
  Help,
  ChevronRight,
};
