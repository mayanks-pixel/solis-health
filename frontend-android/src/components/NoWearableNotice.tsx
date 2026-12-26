// "No wearable found" notice.
//
// Shown on Today when Solis IS connected to Apple Health / Health Connect but
// none of the last 14 days carried a reading only a wearable can take (skin
// temperature, HRV, resting HR, breathing rate, sleep stages, daylight). The
// check itself is done by the silent startup sync -- see
// src/lib/wearable-detect.ts -- so this component never touches the native
// health layer.
//
// Buttons: open Health Connect / Apple Health, "Not now" (hidden for 14
// days), "I don't have one" (never again on this install). If a wearable
// starts sending data later, the next sync flips the status and the notice
// stays away on its own.

import React, { useCallback, useEffect, useState } from "react";
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useT } from "@/src/lib/i18n";
import { colors, radius } from "@/src/theme";
import { openWearableSettings } from "@/src/lib/wearable-deeplink";
import {
  dismissNoWearableNoticeForever,
  onWearableStatusChanged,
  shouldShowNoWearableNotice,
  snoozeNoWearableNotice,
} from "@/src/lib/wearable-detect";

interface Props {
  /** Hold the notice back while another modal (first-sync) is on screen. */
  enabled: boolean;
}

export function NoWearableNotice({ enabled }: Props) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const store = Platform.OS === "android" ? "Health Connect" : "Apple Health";

  const evaluate = useCallback(async () => {
    try {
      setVisible(enabled && (await shouldShowNoWearableNotice()));
    } catch {
      setVisible(false);
    }
  }, [enabled]);

  useEffect(() => {
    void evaluate();
    // Re-check whenever a sync finishes (startup sync lands a few seconds in).
    return onWearableStatusChanged(() => {
      void evaluate();
    });
  }, [evaluate]);

  const onOpen = async () => {
    setVisible(false);
    await snoozeNoWearableNotice().catch(() => undefined);
    await openWearableSettings().catch(() => undefined);
  };

  const onLater = async () => {
    setVisible(false);
    await snoozeNoWearableNotice().catch(() => undefined);
  };

  const onNever = async () => {
    setVisible(false);
    await dismissNoWearableNoticeForever().catch(() => undefined);
  };

  if (!visible) return null;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => void onLater()}>
      <View style={styles.scrim}>
        <View style={styles.sheet} testID="no-wearable-notice">
          <View style={styles.iconWrap}>
            <Ionicons name="watch-outline" size={28} color={colors.primaryDeep} />
          </View>
          <Text style={styles.title}>{t("wearable.noneTitle")}</Text>
          <Text style={styles.body}>{t("wearable.noneBody", { store })}</Text>
          <TouchableOpacity
            testID="no-wearable-open"
            onPress={onOpen}
            style={styles.primaryBtn}
            activeOpacity={0.85}
          >
            <Ionicons name="open-outline" size={16} color={colors.surface} />
            <Text style={styles.primaryBtnLabel}>{t("wearable.noneOpen", { store })}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="no-wearable-later" onPress={onLater} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnLabel}>{t("wearable.noneLater")}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="no-wearable-never" onPress={onNever} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnLabel}>{t("wearable.noneNever")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: "rgba(31,30,27,0.55)",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  sheet: {
    backgroundColor: colors.bg,
    borderRadius: radius.lg ?? 18,
    padding: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 999,
    backgroundColor: "rgba(212,175,55,0.12)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 10,
    letterSpacing: -0.2,
  },
  body: {
    color: colors.textMuted,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 20,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: colors.primary,
    width: "100%",
    minHeight: 48,
  },
  primaryBtnLabel: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  secondaryBtn: {
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 18,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnLabel: {
    color: colors.textMuted,
    fontSize: 13,
    letterSpacing: 0.2,
  },
});
