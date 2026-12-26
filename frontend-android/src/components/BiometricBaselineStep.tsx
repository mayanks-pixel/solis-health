/**
 * BiometricBaselineStep — Phase 14d-Final Master Directive.
 *
 * Minimalist Physical Baseline input.  Height + Weight, with cm/ft·in
 * and kg/lbs unit switches.  No sliders, no guessing mechanics — just
 * numeric text entries, all values stored canonically as cm + kg.
 */
import React, { useState } from "react";
import { View, Text, StyleSheet, TextInput, TouchableOpacity } from "react-native";

import { useT } from "@/src/lib/i18n";
import { colors } from "@/src/theme";

type HeightUnit = "cm" | "ftin";
type WeightUnit = "kg" | "lbs";

export interface BaselineValues {
  height_cm: number | null;
  weight_kg: number | null;
}

export function BiometricBaselineStep({
  values,
  onChange,
}: {
  values: BaselineValues;
  onChange: (next: BaselineValues) => void;
}) {
  const t = useT();
  const [hUnit, setHUnit] = useState<HeightUnit>("cm");
  const [wUnit, setWUnit] = useState<WeightUnit>("kg");
  const [cmText, setCmText] = useState<string>(values.height_cm ? String(Math.round(values.height_cm)) : "");
  const [ftText, setFtText] = useState<string>("");
  const [inText, setInText] = useState<string>("");
  const [kgText, setKgText] = useState<string>(values.weight_kg ? String(Math.round(values.weight_kg * 10) / 10) : "");
  const [lbsText, setLbsText] = useState<string>("");

  const commitHeight = (cm: number | null) => onChange({ ...values, height_cm: cm });
  const commitWeight = (kg: number | null) => onChange({ ...values, weight_kg: kg });

  return (
    <View testID="biometric-baseline-step">
      {/* Sprint 6 — Rule of Three: duplicate header + onboarding greeting
          removed from the permanent profile view. The "PHYSICAL ATTRIBUTES"
          section header above this component in profile.tsx is now the
          single source of truth. */}

      {/* Height ------------------------------------------------------------- */}
      <Text style={styles.fieldLabel}>{t("profile.height")}</Text>
      <View style={styles.unitRow}>
        <TouchableOpacity
          testID="baseline-height-cm"
          onPress={() => setHUnit("cm")}
          style={[styles.unitChip, hUnit === "cm" && styles.unitChipActive]}
          activeOpacity={0.85}
        >
          <Text style={[styles.unitText, hUnit === "cm" && styles.unitTextActive]}>cm</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="baseline-height-ftin"
          onPress={() => setHUnit("ftin")}
          style={[styles.unitChip, hUnit === "ftin" && styles.unitChipActive]}
          activeOpacity={0.85}
        >
          <Text style={[styles.unitText, hUnit === "ftin" && styles.unitTextActive]}>ft · in</Text>
        </TouchableOpacity>
      </View>
      {hUnit === "cm" ? (
        <View style={styles.inputRow}>
          <TextInput
            testID="baseline-height-cm-input"
            keyboardType="numeric"
            value={cmText}
            onChangeText={(t) => {
              setCmText(t);
              const n = parseFloat(t);
              commitHeight(isFinite(n) && n > 0 ? n : null);
            }}
            placeholder="e.g. 168"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
          />
          <Text style={styles.suffix}>cm</Text>
        </View>
      ) : (
        <View style={styles.dualInputRow}>
          <View style={[styles.inputRow, { flex: 1 }]}>
            <TextInput
              testID="baseline-height-ft-input"
              keyboardType="numeric"
              value={ftText}
              onChangeText={(t) => {
                setFtText(t);
                const ft = parseFloat(t);
                const inc = parseFloat(inText);
                if (isFinite(ft) && ft > 0) {
                  const inches = isFinite(inc) ? inc : 0;
                  commitHeight(Math.round(((ft * 12) + inches) * 2.54));
                } else {
                  commitHeight(null);
                }
              }}
              placeholder="5"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
            />
            <Text style={styles.suffix}>ft</Text>
          </View>
          <View style={[styles.inputRow, { flex: 1 }]}>
            <TextInput
              testID="baseline-height-in-input"
              keyboardType="numeric"
              value={inText}
              onChangeText={(t) => {
                setInText(t);
                const ft = parseFloat(ftText);
                const inc = parseFloat(t);
                if (isFinite(ft) && ft > 0) {
                  const inches = isFinite(inc) ? inc : 0;
                  commitHeight(Math.round(((ft * 12) + inches) * 2.54));
                }
              }}
              placeholder="6"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
            />
            <Text style={styles.suffix}>in</Text>
          </View>
        </View>
      )}

      {/* Weight ------------------------------------------------------------- */}
      <Text style={[styles.fieldLabel, { marginTop: 24 }]}>{t("profile.weight")}</Text>
      <View style={styles.unitRow}>
        <TouchableOpacity
          testID="baseline-weight-kg"
          onPress={() => setWUnit("kg")}
          style={[styles.unitChip, wUnit === "kg" && styles.unitChipActive]}
          activeOpacity={0.85}
        >
          <Text style={[styles.unitText, wUnit === "kg" && styles.unitTextActive]}>kg</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="baseline-weight-lbs"
          onPress={() => setWUnit("lbs")}
          style={[styles.unitChip, wUnit === "lbs" && styles.unitChipActive]}
          activeOpacity={0.85}
        >
          <Text style={[styles.unitText, wUnit === "lbs" && styles.unitTextActive]}>lbs</Text>
        </TouchableOpacity>
      </View>
      {wUnit === "kg" ? (
        <View style={styles.inputRow}>
          <TextInput
            testID="baseline-weight-kg-input"
            keyboardType="numeric"
            value={kgText}
            onChangeText={(t) => {
              setKgText(t);
              const n = parseFloat(t);
              commitWeight(isFinite(n) && n > 0 ? n : null);
            }}
            placeholder="e.g. 62.5"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
          />
          <Text style={styles.suffix}>kg</Text>
        </View>
      ) : (
        <View style={styles.inputRow}>
          <TextInput
            testID="baseline-weight-lbs-input"
            keyboardType="numeric"
            value={lbsText}
            onChangeText={(t) => {
              setLbsText(t);
              const n = parseFloat(t);
              commitWeight(isFinite(n) && n > 0 ? Math.round(n * 0.45359237 * 10) / 10 : null);
            }}
            placeholder="e.g. 138"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
          />
          <Text style={styles.suffix}>lbs</Text>
        </View>
      )}

      <Text style={styles.privacy}>{t("profile.storedLocally")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600", marginBottom: 14 },
  h1: { color: colors.textPrimary, fontSize: 26, fontWeight: "300", lineHeight: 32, letterSpacing: -0.4, marginBottom: 10 },
  lede: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 22 },
  fieldLabel: { color: colors.primary, fontSize: 11, letterSpacing: 2, fontWeight: "600", textTransform: "uppercase", marginBottom: 10 },
  unitRow: { flexDirection: "row", gap: 6, marginBottom: 10 },
  unitChip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    minHeight: 36,
  },
  unitChipActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.10)" },
  unitText: { color: colors.textMuted, fontSize: 12, fontWeight: "500" },
  unitTextActive: { color: colors.primaryDeep, fontWeight: "700" },
  inputRow: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 12,
    borderWidth: 1, borderColor: colors.border, borderRadius: 14,
    backgroundColor: colors.surface,
    gap: 8, minHeight: 48,
  },
  dualInputRow: { flexDirection: "row", gap: 10 },
  input: { flex: 1, color: colors.textPrimary, fontSize: 18, padding: 0 },
  suffix: { color: colors.textMuted, fontSize: 14, letterSpacing: 0.3 },
  privacy: { color: colors.textMuted, fontSize: 11, lineHeight: 16, marginTop: 18, textAlign: "center" },
});
