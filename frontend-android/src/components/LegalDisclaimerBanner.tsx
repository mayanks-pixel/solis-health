/**
 * LegalDisclaimerBanner — Phase 14d-Final Master Directive.
 *
 * Permanent, undismissable medical/regulatory notice.  Mounts at the head
 * of the Vault interface and at the head of the Onboarding sequence.
 *
 * Copy meets Apple App Store Review Guidelines (Section 1.4.1),
 * Google Play Policy, and MHRA/FDA healthcare-software framing.
 */
import React from "react";
import { useT } from "@/src/lib/i18n";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "@/src/theme";

export const LEGAL_DISCLAIMER_TEXT =
  "Solis is an educational platform and lifestyle database mapping nutritional and atmospheric baselines. " +
  "Solis does not provide medical advice, diagnosis, or treatment protocols. All resource materials, " +
  "including historical archives from the Doctor Yourself database, are surfaced strictly for educational, " +
  "informational, and research purposes. Users must consult a qualified healthcare professional before " +
  "implementing high-dose nutritional strategies or altering any medical regimens.";

export function LegalDisclaimerBanner({
  compact = false,
  testID = "legal-disclaimer-banner",
}: {
  compact?: boolean;
  testID?: string;
}) {
  const t = useT();
  return (
    <View style={[styles.banner, compact && styles.bannerCompact]} testID={testID}>
      <View style={styles.iconWrap}>
        <Ionicons name="shield-checkmark" size={14} color={colors.primaryDeep} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{t("disclaimer.banner")}</Text>
        <Text style={styles.body} numberOfLines={compact ? 3 : undefined}>
          {LEGAL_DISCLAIMER_TEXT}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row", gap: 10, alignItems: "flex-start",
    padding: 14, marginBottom: 14,
    borderRadius: 14,
    borderWidth: 1, borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceWarm,
  },
  bannerCompact: { padding: 12 },
  iconWrap: {
    width: 22, height: 22, borderRadius: 999,
    backgroundColor: "rgba(212,175,55,0.16)",
    alignItems: "center", justifyContent: "center", marginTop: 1,
  },
  title: {
    color: colors.primaryDeep, fontSize: 10, fontWeight: "700",
    letterSpacing: 1.6, marginBottom: 5,
  },
  body: { color: colors.textPrimary, fontSize: 11.5, lineHeight: 16.5 },
});
