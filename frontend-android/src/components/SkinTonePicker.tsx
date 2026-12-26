/**
 * SkinTonePicker — the user picks their Fitzpatrick skin type (I–VI) from a
 * list, with a plain-language description of each.
 *
 * This replaced the camera-based ForearmScanner at the owner's request. The
 * scanner only ever auto-classified on web (canvas pixel sampling); on iOS it
 * took a photo, ignored it and pre-selected Type III, so the "scan" was a
 * manual choice with extra steps and a camera permission prompt.
 *
 * The chosen type feeds the backend's daily_sun_battery_target_minutes()
 * (cycle_engine.py). SUN_MINUTES_AT_UV5 mirrors _FITZPATRICK_BASE_MIN_AT_UV5
 * there so the info line matches what the Sun Battery actually asks for.
 */
import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { colors } from "@/src/theme";
import { Fitzpatrick } from "@/src/lib/api";
import { useT } from "@/src/lib/i18n";

type SkinType = Exclude<Fitzpatrick, "unset">;

export const SKIN_TYPES: SkinType[] = ["I", "II", "III", "IV", "V", "VI"];

export const SKIN_SWATCH: Record<Fitzpatrick, string> = {
  I: "#F5D7C2",
  II: "#E9C3A2",
  III: "#D7A77E",
  IV: "#B17C53",
  V: "#7A4B2C",
  VI: "#3F2418",
  unset: "#ccc",
};

// Keep in step with _FITZPATRICK_BASE_MIN_AT_UV5 in backend/cycle_engine.py.
const SUN_MINUTES_AT_UV5: Record<SkinType, number> = {
  I: 8,
  II: 12,
  III: 18,
  IV: 25,
  V: 35,
  VI: 55,
};

interface Props {
  onConfirm: (fitz: Fitzpatrick) => void;
  onCancel?: () => void;
  initialFitz?: Fitzpatrick;
}

export function SkinTonePicker({ onConfirm, onCancel, initialFitz = "unset" }: Props) {
  const t = useT();
  const [selected, setSelected] = useState<Fitzpatrick>(initialFitz);

  const save = () => {
    if (selected === "unset") return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onConfirm(selected);
  };

  return (
    <View style={styles.wrap} testID="skin-tone-picker">
      <Text style={styles.intro}>{t("skinTone.intro")}</Text>

      {SKIN_TYPES.map((key) => {
        const active = selected === key;
        return (
          <TouchableOpacity
            key={key}
            testID={`skin-tone-${key}`}
            onPress={() => setSelected(key)}
            style={[styles.row, active && styles.rowActive]}
            activeOpacity={0.85}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
          >
            <View style={styles.rowHead}>
              <View style={[styles.swatch, { backgroundColor: SKIN_SWATCH[key] }]} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, active && { color: colors.primaryDeep }]}>
                  {t("skinTone.typeLabel", { type: key })}
                </Text>
                <Text style={styles.rowDesc}>{t(`skinTone.desc${key}`)}</Text>
              </View>
              <Ionicons
                name={active ? "radio-button-on" : "radio-button-off"}
                size={18}
                color={active ? colors.primary : colors.textFaint}
              />
            </View>
            {active ? (
              <View style={styles.info} testID={`skin-tone-info-${key}`}>
                <Ionicons name="sunny-outline" size={13} color={colors.primaryDeep} />
                <Text style={styles.infoText}>
                  {t("skinTone.sunInfo", { minutes: SUN_MINUTES_AT_UV5[key] })}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}

      <Text style={styles.footnote}>{t("skinTone.footnote")}</Text>

      <View style={styles.actions}>
        {onCancel ? (
          <TouchableOpacity
            testID="skin-tone-cancel"
            onPress={onCancel}
            style={styles.secondaryBtn}
            activeOpacity={0.85}
          >
            <Text style={styles.secondaryBtnText}>{t("skinTone.cancel")}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          testID="skin-tone-save"
          onPress={save}
          disabled={selected === "unset"}
          style={[styles.primaryBtn, selected === "unset" && { opacity: 0.45 }]}
          activeOpacity={0.85}
        >
          <Ionicons name="checkmark" size={18} color={colors.bg} />
          <Text style={styles.primaryBtnText}>{t("skinTone.save")}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
    padding: 14,
    marginVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  intro: { color: colors.textMuted, fontSize: 13, lineHeight: 19, marginBottom: 4 },
  row: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  rowActive: { borderColor: colors.borderStrong, backgroundColor: colors.surfaceWarm },
  rowHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowText: { flex: 1 },
  rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  rowDesc: { color: colors.textMuted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  info: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  infoText: { flex: 1, color: colors.textPrimary, fontSize: 12.5, lineHeight: 18 },
  footnote: { color: colors.textFaint, fontSize: 11.5, lineHeight: 16, marginTop: 4 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 6 },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  primaryBtnText: { color: colors.bg, fontSize: 13.5, fontWeight: "700" },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: { color: colors.textMuted, fontSize: 13.5, fontWeight: "600" },
});
