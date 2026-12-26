/**
 * Consult Solis from a chart card: one tap opens the Solis tab with the
 * chart's current reading and every daily data point already typed in.
 */
import React from "react";
import { StyleSheet, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { colors, radius } from "@/src/theme";

export interface ConsultPoint {
  date: string;
  display?: string;
}

/** One-line prompt: title, window, latest reading, all daily readings, note. */
export function buildChartPrompt(
  title: string,
  days: number,
  points: ConsultPoint[],
  note?: string,
  where = "chart in Insights",
): string {
  const real = points.filter((p) => p.display);
  const latest = real[real.length - 1];
  const series = real.map((p) => `${p.date} ${p.display}`).join("; ");
  return (
    `Hi Solis, I'm looking at my ${title} ${where}${days > 1 ? ` (last ${days} days)` : ""}.` +
    (latest ? ` Latest: ${latest.display} on ${latest.date}.` : "") +
    (series ? ` Daily readings: ${series}.` : " No readings in this window yet.") +
    (note ? ` Chart note: ${note}` : "") +
    " Can you help me interpret this?"
  );
}

export function ConsultChartButton({
  testID,
  prompt,
  label = "Consult Solis",
}: {
  testID: string;
  prompt: string;
  label?: string;
}) {
  const router = useRouter();
  return (
    <TouchableOpacity
      testID={testID}
      activeOpacity={0.85}
      onPress={() => router.push({ pathname: "/(tabs)/solis", params: { prefill: prompt } })}
      style={styles.btn}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.primaryDeep} />
      <Text style={styles.label}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    marginTop: 8,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  label: { color: colors.primaryDeep, fontSize: 12.5, fontWeight: "700" },
});
