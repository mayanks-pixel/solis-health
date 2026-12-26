// Sprint 1 Punch-list — first-login wearable onboarding modal.
//
// Shown EXACTLY ONCE per device, gated by AsyncStorage flag
// `solis_wearable_modal_dismissed_v1`. The bump-suffixed `v1` lets us
// reset every install at a future ABI break without resurrecting stale
// dismissals.
//
// The modal is purely informational — no native HealthKit permission is
// requested here. Tapping "Open Health Settings" deep-links via
// openWearableSettings(); tapping "Maybe later" just dismisses.

import React, { useEffect, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { colors, radius } from "@/src/theme";
import { openWearableSettings } from "@/src/lib/wearable-deeplink";

const DISMISS_KEY = "solis_wearable_modal_dismissed_v1";

interface Props {
  /** When provided, forces visibility regardless of the dismissed flag.
   *  Used by the Profile screen's "open the prompt again" affordance. */
  forceVisible?: boolean;
  onClose?: () => void;
}

export function WearableOnboardingModal({ forceVisible, onClose }: Props) {
  const t = useT();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (forceVisible) {
      setVisible(true);
      return;
    }
    (async () => {
      try {
        const seen = await AsyncStorage.getItem(DISMISS_KEY);
        if (!seen) setVisible(true);
      } catch {
        // Best-effort — if AsyncStorage is unavailable we don't show.
      }
    })();
  }, [forceVisible]);

  const dismiss = async (markSeen: boolean) => {
    setVisible(false);
    if (markSeen) {
      try {
        await AsyncStorage.setItem(DISMISS_KEY, new Date().toISOString());
      } catch {
        /* swallow */
      }
    }
    onClose?.();
  };

  const onOpenSettings = async () => {
    // Phase 2C — CRITICAL: fire the native HealthKit init hook BEFORE the
    // Settings link. Without this call iOS opens Health but never registers
    // Solis under Privacy → Health → Sources. `requestHealthPermissions`
    // calls `AppleHealthKit.initHealthKit(...)` with the full-parity read
    // + write matrix (cervical mucus, ovulation tests, BBT, RHR, BP,
    // weight, 13-symptom matrix).
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { requestHealthPermissions } = require("@/src/lib/health");
      const perm = await requestHealthPermissions();
      if (perm?.reason === "oauth_required") {
        await dismiss(true);
        return;
      }
    } catch {
      // Silent: Expo Go / web have no native module. The deep-link still
      // proceeds so the user sees Apple Health open.
    }
    await openWearableSettings();
    // We always mark it seen after a deliberate "open" tap so the user
    // isn't nagged again after returning from Settings.
    await dismiss(true);
  };

  const onLater = async () => {
    // Skipped: record no consent (unless she already connected elsewhere).
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const h = require("@/src/lib/health");
      if (!(await h.hasUserConsentedToHealthKit())) await h.setHealthKitConsent(false);
    } catch {
      /* no native module */
    }
    await dismiss(true);
  };

  if (!visible) return null;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => void onLater()}
      testID="wearable-onboarding-modal"
    >
      <View style={styles.scrim}>
        <View style={styles.sheet} testID="wearable-modal-sheet">
          <View style={styles.iconWrap}>
            <Ionicons name="watch-outline" size={28} color={colors.primaryDeep} />
          </View>
          <Text style={styles.title}>{t("wearable.optimize")}</Text>
          <Text style={styles.body}>
            Link your wearable device to unlock accurate health quantification.
            {"\n\n"}
            Solis reads {Platform.OS === "android" ? "Health Connect" : "Apple Health"} and keeps
            the readings encrypted on this phone. They&apos;re never shared without your explicit export.
          </Text>
          <TouchableOpacity
            testID="wearable-modal-open-settings"
            onPress={onOpenSettings}
            style={styles.primaryBtn}
            activeOpacity={0.85}
          >
            <Ionicons name="open-outline" size={16} color={colors.surface} />
            <Text style={styles.primaryBtnLabel}>
              {Platform.OS === "android" ? "Open Health Connect" : "Open Apple Health"}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="wearable-modal-later"
            onPress={onLater}
            style={styles.secondaryBtn}
            activeOpacity={0.7}
          >
            <Text style={styles.secondaryBtnLabel}>{t("common.maybeLater")}</Text>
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
    marginTop: 12,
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
