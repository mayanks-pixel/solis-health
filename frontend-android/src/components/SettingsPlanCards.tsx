// Settings: plan allowances (with an upgrade button into the StoreKit paywall)
// and a step-by-step guide to the high-quality system voices Solis speaks with.
import React, { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { colors, radius, softShadow } from "@/src/theme";
import { req } from "@/src/lib/api";
import { FAIR_USAGE_NOTE, PLAN_ALLOWANCES } from "@/src/lib/plan-limits";
import { useVaultCount, withVaultCount } from "@/src/lib/vault-count";

const IOS_STEPS = [
  "Open the iPhone/iPad Settings app.",
  "Go to Accessibility > Spoken Content > Voices.",
  "Tap English, then choose a voice marked Enhanced or Premium (e.g. Samantha (Enhanced), Ava (Premium)).",
  "Tap the download icon and wait for it to finish.",
  "Reopen Solis. She uses the best installed voice automatically.",
];

const ANDROID_STEPS = [
  "Open the Settings app.",
  "Go to Accessibility > Text-to-speech output.",
  "Tap the gear next to the preferred engine (Google or Samsung).",
  "Tap Install voice data, choose English, and download a high-quality / expanded voice pack.",
  "Reopen Solis. She uses the best installed voice automatically.",
];

export function PlanLimitsCard() {
  const vaultCount = useVaultCount();
  const [allow, setAllow] = useState<{ remaining: number | null; resetsAt: string } | null>(null);
  useEffect(() => {
    req<{ tts_minutes_remaining: number | null; resets_at: string }>("/usage/status")
      .then((u) => setAllow({ remaining: u.tts_minutes_remaining, resetsAt: u.resets_at }))
      .catch(() => {});
  }, []);
  const resetLabel = allow
    ? new Date(allow.resetsAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
  return (
    <View style={styles.card} testID="settings-plan-limits">
      <Text style={styles.label}>Voice allowance & subscription</Text>
      {allow ? (
        <View style={styles.allowance} testID="settings-allowance">
          <Ionicons name="mic-outline" size={16} color={colors.primary} />
          <Text style={styles.allowanceText}>
            {allow.remaining === null
              ? `Unlimited native voice • Renews ${resetLabel}`
              : `${Math.floor(allow.remaining)} mins remaining • Resets ${resetLabel}`}
          </Text>
        </View>
      ) : null}
      {PLAN_ALLOWANCES.map((p) => (
        <View key={p.tierId} style={styles.tier} testID={`settings-plan-${p.tierId}`}>
          <View style={styles.tierHead}>
            <Text style={styles.tierName}>{p.name}</Text>
            <Text style={styles.tierPrice}>{p.price}</Text>
          </View>
          {p.items.map((i) => (
            <Text key={i} style={styles.item}>• {withVaultCount(i, vaultCount)}</Text>
          ))}
        </View>
      ))}
      <Text style={styles.note}>{FAIR_USAGE_NOTE}</Text>
      <TouchableOpacity
        testID="settings-upgrade-cta"
        style={styles.cta}
        onPress={() => router.push("/subscription")}
        accessibilityRole="button"
        activeOpacity={0.85}
      >
        <Ionicons name="sparkles-outline" size={16} color={colors.surface} />
        <Text style={styles.ctaText}>Upgrade to Resonance / Companion</Text>
      </TouchableOpacity>
    </View>
  );
}

export function PremiumVoiceGuide() {
  const [open, setOpen] = useState(false);
  const [os, setOs] = useState<"ios" | "android">(Platform.OS === "android" ? "android" : "ios");
  const steps = os === "ios" ? IOS_STEPS : ANDROID_STEPS;
  return (
    <View style={styles.card} testID="settings-voice-guide">
      <TouchableOpacity
        testID="settings-voice-guide-toggle"
        style={styles.toggle}
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Premium system voices</Text>
          <Text style={styles.item}>Give Solis an ultra-high-quality voice in a few steps.</Text>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
      </TouchableOpacity>
      {open ? (
        <View testID="settings-voice-guide-body">
          <View style={styles.seg}>
            {(["ios", "android"] as const).map((k) => (
              <TouchableOpacity
                key={k}
                testID={`settings-voice-guide-${k}`}
                onPress={() => setOs(k)}
                style={[styles.segBtn, os === k && styles.segOn]}
              >
                <Text style={[styles.segText, os === k && styles.segTextOn]}>
                  {k === "ios" ? "iPhone / iPad" : "Android"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {steps.map((s, i) => (
            <Text key={s} style={styles.step}>{i + 1}. {s}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...softShadow({ opacity: 0.05 }),
  },
  label: { fontSize: 10, letterSpacing: 2, textTransform: "uppercase", color: colors.textMuted, fontWeight: "700", marginBottom: 8 },
  allowance: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.bg, marginBottom: 10 },
  allowanceText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", flex: 1 },
  tier: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  tierHead: { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  tierName: { color: colors.textPrimary, fontSize: 15, fontWeight: "700" },
  tierPrice: { color: colors.primary, fontSize: 14, fontWeight: "600" },
  item: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  note: { color: colors.textFaint, fontSize: 12, marginTop: 8, lineHeight: 17 },
  cta: {
    marginTop: 12,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ctaText: { color: colors.surface, fontSize: 15, fontWeight: "700" },
  toggle: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  seg: { flexDirection: "row", gap: 8, marginVertical: 10 },
  segBtn: { flex: 1, minHeight: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  segText: { color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
  segTextOn: { color: colors.surface },
  step: { color: colors.textPrimary, fontSize: 13.5, lineHeight: 20, marginBottom: 6 },
});
