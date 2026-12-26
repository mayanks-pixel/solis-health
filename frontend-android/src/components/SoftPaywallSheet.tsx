import React, { useEffect, useRef } from "react";
import { useT } from "@/src/lib/i18n";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePathname, useRouter } from "expo-router";

import { colors, radius, softShadow } from "@/src/theme";
import { Icon } from "@/src/components/SolisIcons";
import { useSoftPaywall } from "@/src/components/SoftPaywallContext";

/**
 * Soft-paywall bottom sheet — surfaces once the free Tier-1 (Sanctuary)
 * user crosses the 30-second TTS taster.  Dismissible: voice continues
 * to play up to the 10-minute monthly free allowance; this is a nudge, not a wall.
 */
export default function SoftPaywallSheet() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { visible: requested, hide, status } = useSoftPaywall();
  // Never interrupt an active conversation: hold the nudge while the Solis
  // chat is on screen and show it once the user navigates away.
  const pathname = usePathname();
  const inChat = pathname === "/solis" || pathname.endsWith("/solis");
  const visible = requested && !inChat;

  const translateY = useRef(new Animated.Value(400)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: visible ? 0 : 400,
        duration: 320,
        easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: visible ? 1 : 0,
        duration: 320,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, translateY, backdropOpacity]);

  if (!visible && status == null) return null;

  const goSubscribe = () => {
    hide();
    setTimeout(() => router.push("/subscription"), 120);
  };

  const usedSeconds = status?.tts_seconds_used ?? 30;
  const tasterSeconds = status?.soft_paywall_seconds ?? 30;

  return (
    <View
      pointerEvents={visible ? "auto" : "none"}
      style={StyleSheet.absoluteFill}
      testID="soft-paywall-root"
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.backdrop,
          { opacity: backdropOpacity },
        ]}
      >
        <Pressable
          accessibilityLabel="Dismiss upgrade prompt"
          onPress={hide}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          softShadow({ opacity: 0.2, radius: 22, offsetY: -2, elevation: 14 }),
          {
            paddingBottom: insets.bottom + 22,
            transform: [{ translateY }],
          },
        ]}
        testID="soft-paywall-sheet"
      >
        <View style={styles.handle} />

        <View style={styles.crownRow}>
          <View style={styles.crownPill}>
            <Icon.Crown size={20} color={colors.primaryDeep} />
          </View>
          <Text style={styles.headline}>{t("paywall.enjoying")}</Text>
        </View>

        <Text style={styles.body}>
          You&apos;ve listened for about {Math.round(usedSeconds)} seconds this month.
          That&apos;s your free Sanctuary taster ({tasterSeconds}s).{"\n\n"}
          Free includes 10 minutes of native voice a month. Companion unlocks 60 minutes,
          and Resonance 120 minutes — no prompts during a long reply.
        </Text>

        <View style={styles.actions}>
          <Pressable
            onPress={hide}
            accessibilityRole="button"
            style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.secondaryLabel}>{t("common.maybeLater")}</Text>
          </Pressable>
          <Pressable
            onPress={goSubscribe}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primary, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.primaryLabel}>{t("paywall.viewPlans")}</Text>
          </Pressable>
        </View>

        <Text style={styles.footnote}>{t("paywall.sixtyMin")}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: "rgba(20,12,8,0.45)",
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 10,
  },
  handle: {
    alignSelf: "center",
    width: 44,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.borderStrong,
    opacity: 0.5,
    marginBottom: 14,
  },
  crownRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  crownPill: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceWarm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  headline: {
    fontSize: 19,
    fontWeight: "700",
    color: colors.textPrimary,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textMuted,
    marginBottom: 18,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
  },
  secondary: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: radius.pill,
    alignItems: "center",
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryLabel: {
    color: colors.textMuted,
    fontWeight: "600",
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  primary: {
    flex: 1.4,
    paddingVertical: 14,
    borderRadius: radius.pill,
    alignItems: "center",
    backgroundColor: colors.primary,
  },
  primaryLabel: {
    color: colors.surface,
    fontWeight: "700",
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  footnote: {
    fontSize: 11,
    color: colors.textFaint,
    fontStyle: "italic",
    textAlign: "center",
    lineHeight: 16,
  },
});
