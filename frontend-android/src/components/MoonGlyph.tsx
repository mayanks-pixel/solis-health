// Sprint 10 — Minimalist geometric moon-phase glyph.
//
// One pure-SVG, themable component shared by the cycle-ring core (large)
// and the horizontal timeline strip (tiny).  We accept either the live
// phase name returned by the backend (e.g. "Waning Gibbous") or an age in
// days (0..29.5) and convert it to one of eight discrete glyphs.
//
// Visual language:
//   * Outer ring (lunar disc) drawn at low opacity
//   * Illuminated portion filled with the theme silver
//   * Crescent / gibbous renderings use clipping paths so the glyph stays
//     crisp at any size down to 10 px.
import React from "react";
import Svg, { Circle, Path, Defs, ClipPath } from "react-native-svg";
import { colors } from "@/src/theme";

export type MoonPhaseName =
  | "New Moon"
  | "Waxing Crescent"
  | "First Quarter"
  | "Waxing Gibbous"
  | "Full Moon"
  | "Waning Gibbous"
  | "Last Quarter"
  | "Waning Crescent";

interface Props {
  size?: number;
  phase: string | MoonPhaseName;       // backend label, case-insensitive
  fill?: string;                       // illuminated-side colour
  outline?: string;                    // disc outline colour
  testID?: string;
}

/** Normalise the backend label into the canonical 8-phase enum. */
function normalisePhase(label: string): MoonPhaseName {
  const s = (label || "").toLowerCase().trim();
  if (s.includes("new")) return "New Moon";
  if (s.includes("waxing") && s.includes("crescent")) return "Waxing Crescent";
  if (s.includes("first")) return "First Quarter";
  if (s.includes("waxing") && s.includes("gibbous")) return "Waxing Gibbous";
  if (s.includes("full")) return "Full Moon";
  if (s.includes("waning") && s.includes("gibbous")) return "Waning Gibbous";
  if (s.includes("last") || (s.includes("third") && s.includes("quarter"))) return "Last Quarter";
  if (s.includes("waning") && s.includes("crescent")) return "Waning Crescent";
  return "New Moon";
}

export default function MoonGlyph({
  size = 14,
  phase,
  fill = colors.silver,
  outline = "rgba(42,27,20,0.35)",
  testID,
}: Props) {
  const name = normalisePhase(phase);
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 0.5;
  const clipId = `mg-clip-${size}-${name.replace(/\s+/g, "-")}`;
  const baseDisc = (
    <Circle cx={cx} cy={cy} r={r} stroke={outline} strokeWidth={size > 16 ? 0.9 : 0.7} fill="transparent" />
  );

  // Geometry per-phase. We render the disc (outline) then layer an
  // illuminated path on top.
  let illumination: React.ReactNode = null;
  switch (name) {
    case "New Moon":
      // No illumination — leave the disc empty.
      illumination = null;
      break;
    case "Full Moon":
      illumination = <Circle cx={cx} cy={cy} r={r} fill={fill} />;
      break;
    case "First Quarter":
      // Right semicircle filled.
      illumination = (
        <Path
          d={`M ${cx},${cy - r} A ${r},${r} 0 0 1 ${cx},${cy + r} Z`}
          fill={fill}
        />
      );
      break;
    case "Last Quarter":
      // Left semicircle filled.
      illumination = (
        <Path
          d={`M ${cx},${cy - r} A ${r},${r} 0 0 0 ${cx},${cy + r} Z`}
          fill={fill}
        />
      );
      break;
    case "Waxing Crescent":
      // Thin right-hand crescent.  Drawn as a right semicircle clipped by
      // a half-disc on the left so a sliver remains illuminated.
      illumination = (
        <>
          <Defs>
            <ClipPath id={clipId}>
              <Path d={`M ${cx},${cy - r} A ${r},${r} 0 0 1 ${cx},${cy + r} Z`} />
            </ClipPath>
          </Defs>
          <Path
            d={`M ${cx},${cy - r} A ${r * 0.55},${r} 0 0 1 ${cx},${cy + r} A ${r},${r} 0 0 0 ${cx},${cy - r} Z`}
            fill={fill}
            clipPath={`url(#${clipId})`}
          />
        </>
      );
      break;
    case "Waning Crescent":
      illumination = (
        <>
          <Defs>
            <ClipPath id={clipId}>
              <Path d={`M ${cx},${cy - r} A ${r},${r} 0 0 0 ${cx},${cy + r} Z`} />
            </ClipPath>
          </Defs>
          <Path
            d={`M ${cx},${cy - r} A ${r * 0.55},${r} 0 0 0 ${cx},${cy + r} A ${r},${r} 0 0 1 ${cx},${cy - r} Z`}
            fill={fill}
            clipPath={`url(#${clipId})`}
          />
        </>
      );
      break;
    case "Waxing Gibbous":
      // Full circle minus a left-side oval slice = bulgy right side.
      illumination = (
        <>
          <Circle cx={cx} cy={cy} r={r} fill={fill} />
          <Path
            d={`M ${cx},${cy - r} A ${r * 0.55},${r} 0 0 0 ${cx},${cy + r} A ${r},${r} 0 0 1 ${cx},${cy - r} Z`}
            fill="transparent"
            stroke="transparent"
          />
          {/* Cut-out: render the background-coloured ellipse on the left side. */}
          <Path
            d={`M ${cx},${cy - r} A ${r * 0.55},${r} 0 0 0 ${cx},${cy + r} L ${cx},${cy + r} A ${r},${r} 0 0 0 ${cx},${cy - r} Z`}
            fill={colors.bg}
          />
        </>
      );
      break;
    case "Waning Gibbous":
      illumination = (
        <>
          <Circle cx={cx} cy={cy} r={r} fill={fill} />
          <Path
            d={`M ${cx},${cy - r} A ${r * 0.55},${r} 0 0 1 ${cx},${cy + r} L ${cx},${cy + r} A ${r},${r} 0 0 1 ${cx},${cy - r} Z`}
            fill={colors.bg}
          />
        </>
      );
      break;
  }

  return (
    <Svg width={size} height={size} testID={testID}>
      {/* Background disc colour matches the dashboard background so the
          cut-outs inside gibbous phases feel natural at every size. */}
      {baseDisc}
      {illumination}
      {/* Re-draw the outline on top so the lunar limb is always visible. */}
      <Circle cx={cx} cy={cy} r={r} stroke={outline} strokeWidth={size > 16 ? 0.9 : 0.7} fill="transparent" />
    </Svg>
  );
}
