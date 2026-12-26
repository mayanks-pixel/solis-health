import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop, G, Path } from "react-native-svg";
import { colors } from "@/src/theme";
import MoonGlyph from "./MoonGlyph";

interface Props {
  size?: number;
  dayOfCycle: number;
  cycleLength: number;
  ovulationDay: number;
  phaseColor: string;
  phaseLabel: string;
  lifeStage: string;
  // Sprint 10 — moon-phase glyph + label embedded inside the ring core.
  moonPhase?: string | null;
  // Sprint 10 — tap callback for any historical/future day on the ring.
  // The handler receives the day-of-cycle integer (1..cycleLength).
  onDayPress?: (dayOfCycle: number) => void;
}

// Segment paths
function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return [
    "M", start.x, start.y,
    "A", r, r, 0, largeArcFlag, 0, end.x, end.y,
  ].join(" ");
}
function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const a = ((angleDeg - 90) * Math.PI) / 180.0;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

// Same boundaries the ring draws below, so a tapped day's label always
// matches the colour of the segment that was tapped.
export type RingPhase = "menstrual" | "follicular" | "ovulatory" | "luteal";
export function ringPhaseForDay(day: number, ovulationDay: number): RingPhase {
  if (day <= 5) return "menstrual";
  if (day <= ovulationDay - 2) return "follicular";
  if (day <= ovulationDay + 1) return "ovulatory";
  return "luteal";
}
export const RING_PHASE_TITLES: Record<RingPhase, string> = {
  menstrual: "Menstrual Phase",
  follicular: "Follicular Phase",
  ovulatory: "Ovulatory Window",
  luteal: "Luteal Phase",
};

export default function RingCalendar({
  size = 280,
  dayOfCycle,
  cycleLength,
  ovulationDay,
  phaseColor,
  phaseLabel,
  lifeStage,
  moonPhase,
  onDayPress,
}: Props) {
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 18;

  const isMenopause = lifeStage === "menopause";

  // Phase boundary days (1-based)
  const menstrualLen = 5;
  const follicularEnd = ovulationDay - 2;
  const ovulatoryEnd = ovulationDay + 1;
  // Convert day -> angle (0 = top, clockwise)
  const dayToAngle = (d: number) => ((d - 1) / cycleLength) * 360;

  const segments = isMenopause
    ? []
    : [
        { from: 0, to: dayToAngle(menstrualLen + 1), color: colors.phases.menstrual },
        { from: dayToAngle(menstrualLen + 1), to: dayToAngle(follicularEnd + 1), color: colors.phases.follicular },
        { from: dayToAngle(follicularEnd + 1), to: dayToAngle(ovulatoryEnd + 1), color: colors.phases.ovulatory },
        { from: dayToAngle(ovulatoryEnd + 1), to: 360, color: colors.phases.luteal },
      ];

  // Current day indicator
  const indicatorAngle = dayToAngle(dayOfCycle);
  const indicator = polarToCartesian(cx, cy, r, indicatorAngle);

  return (
    <View style={styles.wrap} testID="ring-calendar">
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="core" cx="50%" cy="50%" r="60%">
            <Stop offset="0%" stopColor={phaseColor} stopOpacity="0.18" />
            <Stop offset="60%" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
        </Defs>

        {/* Subtle inner glow */}
        <Circle cx={cx} cy={cy} r={r - 6} fill="url(#core)" />

        {/* Faint base ring */}
        <Circle cx={cx} cy={cy} r={r} stroke="rgba(42,27,20,0.08)" strokeWidth={1.5} fill="none" />

        {/* Phase segments */}
        {segments.map((s, i) => (
          <Path
            key={i}
            d={describeArc(cx, cy, r, s.from, s.to)}
            stroke={s.color}
            strokeWidth={10}
            strokeLinecap="butt"
            fill="none"
            opacity={0.85}
          />
        ))}

        {/* Tick marks every 7 days */}
        {!isMenopause &&
          Array.from({ length: Math.floor(cycleLength / 7) + 1 }).map((_, i) => {
            const a = (i * 7 * 360) / cycleLength;
            const inner = polarToCartesian(cx, cy, r - 14, a);
            const outer = polarToCartesian(cx, cy, r + 4, a);
            return (
              <Path
                key={`tick-${i}`}
                d={`M ${inner.x} ${inner.y} L ${outer.x} ${outer.y}`}
                stroke="rgba(42,27,20,0.18)"
                strokeWidth={1}
              />
            );
          })}

        {/* Current day indicator */}
        {!isMenopause && (
          <G>
            <Circle cx={indicator.x} cy={indicator.y} r={11} fill={colors.bg} stroke={phaseColor} strokeWidth={2} />
            <Circle cx={indicator.x} cy={indicator.y} r={4} fill={phaseColor} />
          </G>
        )}
      </Svg>

      <View style={[styles.center, { pointerEvents: "none" }]}>
        <Text style={styles.overline} testID="ring-phase-label">
          {isMenopause ? "BASELINE" : phaseLabel.toUpperCase()}
        </Text>
        <Text style={styles.day} testID="ring-day-number">
          {isMenopause ? "—" : String(dayOfCycle)}
        </Text>
        <Text style={styles.dayMeta}>
          {isMenopause ? "Longevity Mode" : `Day of cycle`}
        </Text>
        {/* Sprint 10 — minimalist moon glyph + label, embedded directly
            inside the ring core immediately below the day-of-cycle
            counter.  Replaces the header chip we removed. */}
        {moonPhase ? (
          <View style={styles.moonInRing} testID="ring-moon">
            <MoonGlyph size={14} phase={moonPhase} />
            <Text style={styles.moonInRingLabel}>{moonPhase}</Text>
          </View>
        ) : null}
      </View>

      {/* Sprint 10 — invisible tap pads around the ring. Tapping any of
          the cycleLength positions calls onDayPress with that day-of-cycle
          integer. Pads have a generous 22 px hit-slop. */}
      {!isMenopause && onDayPress ? (
        <View style={styles.tapLayer} pointerEvents="box-none">
          {Array.from({ length: cycleLength }).map((_, i) => {
            const day = i + 1;
            // Centre each pad on the MIDDLE of its day's arc so taps near a
            // phase boundary land on the segment that was touched.
            const a = dayToAngle(day + 0.5);
            const pos = polarToCartesian(cx, cy, r, a);
            return (
              <TouchableOpacity
                key={`tap-${day}`}
                testID={`ring-tap-${day}`}
                onPress={() => onDayPress(day)}
                activeOpacity={0.55}
                style={[
                  styles.tapDot,
                  { left: pos.x - 14, top: pos.y - 14 },
                ]}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", justifyContent: "center" },
  center: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  overline: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 3,
    fontWeight: "600",
  },
  day: {
    color: colors.textPrimary,
    fontSize: 72,
    fontWeight: "200",
    marginTop: 4,
    letterSpacing: -2,
  },
  dayMeta: {
    color: colors.textMuted,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  // Sprint 10 — moon-in-ring row.
  moonInRing: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(42,27,20,0.04)",
  },
  moonInRingLabel: {
    color: colors.textMuted,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    fontWeight: "500",
  },
  // Sprint 10 — interactive tap pads layered over the ring.
  tapLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  tapDot: {
    position: "absolute",
    width: 28,
    height: 28,
    borderRadius: 14,
  },
});
