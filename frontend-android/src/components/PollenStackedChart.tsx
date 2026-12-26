/**
 * Stacked daily pollen chart: Tree / Grass / Weed per day, one bar per
 * calendar day. Tap a bar for exact counts; tap a legend chip to show or
 * hide that pollen type.
 */
import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { colors, radius } from "@/src/theme";

// Data-series colours: identical in light and dark themes so each pollen
// type keeps one recognisable colour.
export const POLLEN_TYPES = [
  { key: "tree", label: "Tree", color: "#7C9A6B" },
  { key: "grass", label: "Grass", color: "#D4AF37" },
  { key: "weed", label: "Weed", color: "#C0734D" },
] as const;
type PollenKey = (typeof POLLEN_TYPES)[number]["key"];

const CHART_H = 120;

export default function PollenStackedChart({
  axis,
  series,
  testID = "pollen-stacked",
}: {
  axis: string[];
  series: Record<PollenKey, (number | null)[]>;
  testID?: string;
}) {
  const [shown, setShown] = useState<Record<PollenKey, boolean>>({ tree: true, grass: true, weed: true });
  const [selDate, setSelDate] = useState<string | null>(null);
  // Open on the latest days (like the other charts), not the oldest.
  const scrollRef = useRef<ScrollView>(null);

  const val = (k: PollenKey, i: number) => {
    const v = series[k][i];
    return typeof v === "number" ? v : 0;
  };
  const hasDay = (i: number) => POLLEN_TYPES.some((t) => typeof series[t.key][i] === "number");
  const totals = axis.map((_, i) => POLLEN_TYPES.reduce((s, t) => s + (shown[t.key] ? val(t.key, i) : 0), 0));
  const max = Math.max(1, ...totals);
  const lastIdx = [...axis.keys()].reverse().find(hasDay);
  // Selection is kept by date so it survives a 7/30-day window switch.
  const selIdx = selDate ? axis.indexOf(selDate) : -1;
  const idx = selIdx >= 0 ? selIdx : lastIdx ?? null;
  const visible = POLLEN_TYPES.filter((t) => shown[t.key]);
  // 30 bars would shrink below a tappable width -- scroll instead.
  const wide = axis.length > 14;
  const labelIdx = new Set([0, Math.floor((axis.length - 1) / 2), axis.length - 1]);

  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.legend}>
        {POLLEN_TYPES.map((t) => (
          <TouchableOpacity
            key={t.key}
            testID={`${testID}-toggle-${t.key}`}
            onPress={() => setShown((s) => ({ ...s, [t.key]: !s[t.key] }))}
            style={[styles.chip, { borderColor: t.color }, shown[t.key] && { backgroundColor: t.color }]}
            accessibilityRole="switch"
            accessibilityState={{ checked: shown[t.key] }}
          >
            <Text style={[styles.chipText, shown[t.key] && styles.chipTextOn]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.plot}>
        <View style={styles.yAxis}>
          <Text style={styles.tick}>{Math.round(max)}</Text>
          <Text style={styles.tick}>{Number.isInteger(max / 2) ? max / 2 : (max / 2).toFixed(1)}</Text>
          <Text style={styles.tick}>0</Text>
        </View>
        <ScrollView
          ref={scrollRef}
          onContentSizeChange={() => wide && scrollRef.current?.scrollToEnd({ animated: false })}
          horizontal
          scrollEnabled={wide}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.scrollPad, !wide && styles.fill]}
          testID={`${testID}-scroll`}
        >
          <View style={wide ? undefined : styles.fill}>
            <View style={[styles.bars, wide ? { width: axis.length * 22 } : null]}>
              {axis.map((date, i) => (
                <TouchableOpacity
                  key={date}
                  testID={`${testID}-bar-${date}`}
                  onPress={() => setSelDate(selDate === date ? null : date)}
                  style={styles.barHit}
                  accessibilityLabel={`Pollen on ${date}`}
                >
                  <View style={[styles.barCol, idx === i && styles.barColSel]}>
                    {visible.map((t) => {
                      const pollenValue = (val(t.key, i) / max) * CHART_H;
                      // 2px floor keeps tiny readings visible and tappable
                      const renderedBarHeight = Math.max(pollenValue, 2);
                      return pollenValue > 0 ? (
                        <View key={t.key} style={{ height: renderedBarHeight, backgroundColor: t.color, width: "100%" }} />
                      ) : null;
                    })}
                    {/* A day with a reading but a zero total gets one 2px baseline
                        (not one per pollen type, which would stack into fake height). */}
                    {hasDay(i) && visible.length > 0 && visible.every((t) => val(t.key, i) <= 0) ? (
                      <View
                        testID={`${testID}-baseline-${date}`}
                        style={{ height: 2, backgroundColor: colors.textMuted, opacity: 0.4, width: "100%" }}
                      />
                    ) : null}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
            <View style={[styles.xAxis, wide ? { width: axis.length * 22 } : null]}>
              {axis.map((date, i) => (
                <Text key={date} style={styles.xTick} numberOfLines={1}>
                  {labelIdx.has(i) ? date.slice(5) : ""}
                </Text>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>

      {idx !== null ? (
        <Text style={styles.readout} testID={`${testID}-readout`}>
          {axis[idx]}
          {hasDay(idx)
            ? visible.length
              ? ` — ${visible.map((t) => `${t.label} ${Math.round(val(t.key, idx))}`).join(" · ")} (total ${Math.round(
                  visible.reduce((s, t) => s + val(t.key, idx), 0),
                )})`
              : " — all types hidden"
            : " — no reading"}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  legend: { flexDirection: "row", gap: 8, marginBottom: 12 },
  plot: { flexDirection: "row" },
  yAxis: { height: CHART_H + 4, justifyContent: "space-between", marginRight: 6, alignItems: "flex-end" },
  tick: { color: colors.textMuted, fontSize: 10 },
  fill: { flexGrow: 1 },
  // Same horizontal inset in the 7-day (fill) and 30-day (scroll) layouts,
  // matching BiometricChart.
  scrollPad: { paddingHorizontal: 4 },
  xAxis: { flexDirection: "row", gap: 2, marginTop: 4 },
  xTick: { flex: 1, color: colors.textMuted, fontSize: 10, overflow: "visible" },
  chip: {
    minHeight: 44,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: "600" },
  chipTextOn: { color: colors.bg },
  bars: { flexDirection: "row", alignItems: "flex-end", height: CHART_H + 4, gap: 2 },
  barHit: { flex: 1, height: "100%", justifyContent: "flex-end" },
  barCol: { width: "100%", flexDirection: "column-reverse", borderRadius: 3, overflow: "hidden" },
  barColSel: { borderWidth: 1, borderColor: colors.textPrimary },
  readout: { marginTop: 10, color: colors.textPrimary, fontSize: 12.5, fontWeight: "600" },
});
