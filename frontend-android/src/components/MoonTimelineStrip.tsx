// Sprint 10 — Horizontal moon-phase timeline strip.
//
// One-row swipeable date track that sits directly under the dashboard
// date header.  Each cell shows the abbreviated weekday + day-of-month +
// a tiny minimalist moon glyph for that date's lunar phase. For days the
// user logged any menstrual flow, we layer a soft-gold radiant ring
// behind the moon glyph — beautiful and clinical-free.
//
// Range: 30 days back → 14 days forward, anchored on the requested
// "today" date.  We render via a horizontal ScrollView with a known cell
// width so we can auto-scroll the "today" cell to the visual centre.
import React, { useEffect, useMemo, useRef } from "react";
import {
  ScrollView, View, Text, TouchableOpacity, StyleSheet, Platform,
} from "react-native";

import { colors, radius } from "@/src/theme";
import MoonGlyph from "./MoonGlyph";
import { moonPhaseName } from "@/src/lib/moon";

interface FlowDay { date: string; flow: "none" | "spotting" | "light" | "medium" | "heavy" }

interface Props {
  today: string;                 // YYYY-MM-DD anchor
  cycleStart?: string | null;    // YYYY-MM-DD last_period_start
  cycleLength: number;
  flowDays?: FlowDay[];          // recent flow logs (optional)
  onDayPress: (iso: string) => void;
  testID?: string;
}

const CELL_WIDTH = 48;
const CELL_GAP = 4;
// Phase 2C — 90-day rolling window: 45 days back + 45 days forward for
// deeper context. Users can freely scan either direction from today.
const DAYS_BEFORE = 45;
const DAYS_AFTER = 45;

// Phase 2C — deep-crimson period accent (replaces washed-out gold ring
// that was too easily confused with the today-highlight).  This colour
// is intentionally out-of-palette so period days pop instantly.
const PERIOD_CRIMSON = "#8E1B1B";
const PERIOD_CRIMSON_BG = "rgba(142,27,27,0.14)";
const PERIOD_CRIMSON_BG_HEAVY = "rgba(142,27,27,0.28)";

// The phase engine lives in src/lib/moon.ts so this strip, the Today card
// and the backend all name the same phase for a given day. The copy that
// used to live here also missed the New-Moon wrap-around, so the two days
// before every new moon read "Waning Crescent".
const dayMoonPhaseName = moonPhaseName;

function offsetIso(anchor: string, days: number): string {
  const [y, m, d] = anchor.split("-").map((p) => parseInt(p, 10));
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function weekdayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map((p) => parseInt(p, 10));
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { weekday: "narrow" });
}

export default function MoonTimelineStrip({
  today,
  cycleStart,
  cycleLength,
  flowDays = [],
  onDayPress,
  testID,
}: Props) {
  const scrollRef = useRef<ScrollView>(null);

  const flowByIso = useMemo(() => {
    const out: Record<string, FlowDay["flow"]> = {};
    for (const f of flowDays) {
      if (f.flow && f.flow !== "none") out[f.date] = f.flow;
    }
    return out;
  }, [flowDays]);

  // Also infer flow days from the cycleStart anchor (first 5 days of cycle
  // == menstrual phase) so the timeline lights up even when individual
  // flow logs haven't been written.
  const inferredFlow = useMemo(() => {
    if (!cycleStart) return new Set<string>();
    const set = new Set<string>();
    // Synthesise across the visible window (3 historical cycles).
    for (let c = -3; c <= 1; c++) {
      for (let dd = 0; dd < 5; dd++) {
        set.add(offsetIso(cycleStart, c * cycleLength + dd));
      }
    }
    return set;
  }, [cycleStart, cycleLength]);

  const cells = useMemo(() => {
    const out: { iso: string; isToday: boolean; flow: FlowDay["flow"] | null }[] = [];
    for (let d = -DAYS_BEFORE; d <= DAYS_AFTER; d++) {
      const iso = offsetIso(today, d);
      const flow = flowByIso[iso] ?? (inferredFlow.has(iso) ? "light" : null);
      out.push({ iso, isToday: d === 0, flow });
    }
    return out;
  }, [today, flowByIso, inferredFlow]);

  // Auto-centre on "today" the first time the strip mounts.
  useEffect(() => {
    const idx = DAYS_BEFORE;
    const x = Math.max(0, idx * (CELL_WIDTH + CELL_GAP) - 160);
    // Defer to next tick so the layout settles first.
    const t = setTimeout(() => scrollRef.current?.scrollTo({ x, animated: false }), 60);
    return () => clearTimeout(t);
  }, [today]);

  return (
    <View testID={testID ?? "moon-timeline-strip"} style={styles.wrap}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        decelerationRate="fast"
      >
        {cells.map((c) => {
          const dayNum = parseInt(c.iso.slice(-2), 10);
          const moonName = dayMoonPhaseName(c.iso);
          const hasFlow = c.flow !== null;
          return (
            <TouchableOpacity
              key={c.iso}
              testID={`timeline-day-${c.iso}`}
              onPress={() => onDayPress(c.iso)}
              activeOpacity={0.7}
              style={[
                styles.cell,
                c.isToday && styles.cellToday,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Open daily summary for ${c.iso}`}
            >
              <Text style={[styles.weekday, c.isToday && styles.weekdayToday]}>
                {weekdayLabel(c.iso)}
              </Text>
              <Text style={[styles.day, c.isToday && styles.dayToday]}>{dayNum}</Text>
              {/* Soft-gold radiant ring layered behind the moon for flow days. */}
              <View style={styles.glyphWrap}>
                {hasFlow ? <View style={[styles.flowRing, c.flow === "heavy" && styles.flowRingHeavy]} /> : null}
                <MoonGlyph size={14} phase={moonName} />
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 4,
    marginBottom: 6,
    marginHorizontal: -20, // bleed past parent padding so the strip touches the device edges
  },
  scroll: { paddingHorizontal: 20, gap: CELL_GAP, alignItems: "center" },
  cell: {
    width: CELL_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  cellToday: {
    backgroundColor: "rgba(212,175,55,0.10)",
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.35)",
  },
  weekday: { color: colors.textMuted, fontSize: 10, letterSpacing: 1.5, fontWeight: "600" },
  weekdayToday: { color: colors.primary },
  day: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: Platform.OS === "ios" ? "500" : "600",
    marginTop: 2,
    letterSpacing: 0.2,
  },
  dayToday: { color: colors.primary },
  glyphWrap: {
    marginTop: 6,
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  flowRing: {
    position: "absolute",
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.6,
    borderColor: PERIOD_CRIMSON,
    backgroundColor: PERIOD_CRIMSON_BG,
  },
  flowRingHeavy: {
    borderWidth: 2.2,
    backgroundColor: PERIOD_CRIMSON_BG_HEAVY,
  },
});
