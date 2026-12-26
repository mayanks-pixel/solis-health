// Insights → health-professional PDF report range: quick ranges plus a
// custom start/end. Ranges over 90 days are Companion+ (server enforces).
import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { ProfileDateField } from "@/src/components/ProfileDateField";
import { colors, radius } from "@/src/theme";

export type ReportRange = { days?: number; start?: string; end?: string };

const QUICK: { label: string; days: number }[] = [
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "1 year", days: 365 },
  { label: "5 years / full", days: 5 * 365 },
];

export function ReportRangePicker({ onChange }: { onChange: (r: ReportRange, label: string) => void }) {
  const [sel, setSel] = useState<number | "custom">(90);
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);

  const [err, setErr] = useState<string | null>(null);
  const pickCustom = (s: string | null, e: string | null) => {
    setStart(s);
    setEnd(e);
    if (s && e && s > e) {
      setErr("Start date must be on or before the end date.");
      return;
    }
    setErr(null);
    if (s && e) onChange({ start: s, end: e }, `${s} – ${e}`);
  };

  return (
    <View testID="report-range-picker" style={{ marginBottom: 10 }}>
      <Text style={styles.h}>Report period</Text>
      <View style={styles.row}>
        {QUICK.map((q) => (
          <TouchableOpacity
            key={q.days}
            testID={`report-range-${q.days}`}
            onPress={() => {
              setSel(q.days);
              onChange({ days: q.days }, q.label);
            }}
            style={[styles.chip, sel === q.days && styles.chipOn]}
          >
            <Text style={[styles.chipText, sel === q.days && styles.chipTextOn]}>{q.label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          testID="report-range-custom"
          onPress={() => {
            setSel("custom");
            // Until both dates are picked, export the default 90 days.
            if (start && end && start <= end) onChange({ start, end }, `${start} – ${end}`);
            else onChange({ days: 90 }, "90 days (choose custom dates)");
          }}
          style={[styles.chip, sel === "custom" && styles.chipOn]}
        >
          <Text style={[styles.chipText, sel === "custom" && styles.chipTextOn]}>Custom</Text>
        </TouchableOpacity>
      </View>
      {sel === "custom" ? (
        <View testID="report-range-custom-fields">
          <ProfileDateField
            testIDPrefix="report-start"
            label="Start date"
            value={start}
            onChange={(iso) => pickCustom(iso, end)}
            minDate={new Date(new Date().getFullYear() - 5, 0, 1)}
            maxDate={new Date()}
          />
          <ProfileDateField
            testIDPrefix="report-end"
            label="End date"
            value={end}
            onChange={(iso) => pickCustom(start, iso)}
            minDate={new Date(new Date().getFullYear() - 5, 0, 1)}
            maxDate={new Date()}
          />
          {err ? <Text style={styles.err} testID="report-range-error">{err}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  h: { color: colors.textMuted, fontSize: 11, letterSpacing: 1.6, fontWeight: "700", textTransform: "uppercase", marginBottom: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textPrimary, fontSize: 13 },
  chipTextOn: { color: colors.surface, fontWeight: "600" },
  err: { color: colors.danger, fontSize: 12.5, marginTop: 4 },
});
