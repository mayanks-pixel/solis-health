/**
 * BaselineOriginCard — Phase 1 Roadmap.
 *
 * Optional onboarding step capturing `last_period_date` + `avg_cycle_days`.
 * A clear "Skip / Transition" toggle defaults both to null and flips the
 * profile into atmospheric / search mode (cycle UI suppressed app-wide).
 */
import React, { useState } from "react";
import { useT } from "@/src/lib/i18n";
import { View, Text, StyleSheet, TextInput, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "@/src/theme";

export interface BaselineOriginValues {
  last_period_date: string | null;
  avg_cycle_days: number | null;
  transitional_mode: boolean;
}

export function BaselineOriginCard({
  values,
  onChange,
}: {
  values: BaselineOriginValues;
  onChange: (next: BaselineOriginValues) => void;
}) {
  const t = useT();
  const [dateText, setDateText] = useState(values.last_period_date ?? "");
  const [cycleText, setCycleText] = useState(values.avg_cycle_days ? String(values.avg_cycle_days) : "");

  const setTransitional = (on: boolean) => {
    if (on) {
      setDateText("");
      setCycleText("");
      onChange({ last_period_date: null, avg_cycle_days: null, transitional_mode: true });
    } else {
      onChange({ ...values, transitional_mode: false });
    }
  };

  if (values.transitional_mode) {
    return (
      <View style={styles.card} testID="baseline-origin-card">
        <Text style={styles.overline}>{t("baseline.origin")}</Text>
        <Text style={styles.h1}>{t("baseline.transitionalActive")}</Text>
        <Text style={styles.lede}>{t("baseline.hiddenCalendar")}</Text>
        <TouchableOpacity
          testID="baseline-origin-undo-transition"
          style={styles.undoBtn}
          onPress={() => setTransitional(false)}
          activeOpacity={0.85}
        >
          <Ionicons name="arrow-back-outline" size={16} color={colors.primary} />
          <Text style={styles.undoText}>{t("baseline.switchBack")}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.card} testID="baseline-origin-card">
      <Text style={styles.overline}>{t("baseline.origin")}</Text>
      <Text style={styles.h1}>{t("baseline.whenLastCycle")}</Text>
      <Text style={styles.lede}>{t("baseline.optionalTwo")}</Text>

      <Text style={styles.fieldLabel}>{t("baseline.lastPeriodStart")}</Text>
      <View style={styles.inputRow}>
        <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
        <TextInput
          testID="baseline-origin-date"
          value={dateText}
          onChangeText={(text) => {
            setDateText(text);
            const ok = /^\d{4}-\d{2}-\d{2}$/.test(text);
            onChange({ ...values, last_period_date: ok ? text : null });
          }}
          placeholder="2026-05-22"
          placeholderTextColor={colors.textFaint}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
        />
      </View>

      <Text style={[styles.fieldLabel, { marginTop: 18 }]}>{t("baseline.avgCycleLength")}</Text>
      <View style={styles.inputRow}>
        <Ionicons name="ellipse-outline" size={14} color={colors.textMuted} />
        <TextInput
          testID="baseline-origin-cycle"
          value={cycleText}
          keyboardType="numeric"
          onChangeText={(text) => {
            setCycleText(text);
            const n = parseInt(text, 10);
            onChange({ ...values, avg_cycle_days: isFinite(n) && n > 0 ? n : null });
          }}
          placeholder="28"
          placeholderTextColor={colors.textFaint}
          style={styles.input}
        />
        <Text style={styles.suffix}>days</Text>
      </View>

      <TouchableOpacity
        testID="baseline-origin-skip"
        onPress={() => setTransitional(true)}
        activeOpacity={0.85}
        style={styles.skipBtn}
      >
        <Ionicons name="leaf-outline" size={16} color={colors.primaryDeep} />
        <Text style={styles.skipText}>{t("baseline.skipAtmospheric")}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6, paddingVertical: 6 },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600", marginBottom: 14 },
  h1: { color: colors.textPrimary, fontSize: 26, fontWeight: "300", lineHeight: 32, letterSpacing: -0.4, marginBottom: 10 },
  lede: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 22 },
  fieldLabel: { color: colors.primary, fontSize: 11, letterSpacing: 2, fontWeight: "600", marginBottom: 10 },
  inputRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: colors.border, borderRadius: 14,
    backgroundColor: colors.surface, minHeight: 48,
  },
  input: { flex: 1, color: colors.textPrimary, fontSize: 16, padding: 0 },
  suffix: { color: colors.textMuted, fontSize: 13 },
  skipBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    marginTop: 22, paddingVertical: 13, paddingHorizontal: 18, borderRadius: 999,
    borderWidth: 1, borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.08)", minHeight: 48,
  },
  skipText: { color: colors.primaryDeep, fontSize: 13.5, fontWeight: "600", letterSpacing: 0.3 },
  undoBtn: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 18, padding: 10 },
  undoText: { color: colors.primary, fontSize: 13, fontWeight: "600" },
});
