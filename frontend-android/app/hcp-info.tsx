/**
 * app/hcp-info.tsx — "Your Healthcare Professional" boundary primer.
 *
 * Deep-linked from the Vault tab (`/hcp-info`). Missing this file caused
 * an "Unmatched route" crash whenever the user tapped the
 * `Your Healthcare Professional` card.
 *
 * Content strategy: three verbatim SOLIS pillars — how Solis sits alongside
 * a physician, what the exportable PDF contains, and the strict escalation
 * matrix. No numerical thresholds; SOLIS never diagnoses.
 */
import React from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { colors, radius } from "@/src/theme";
import MedicalDisclaimerFooter from "@/src/components/MedicalDisclaimerFooter";
import { LegalDisclaimerBanner } from "@/src/components/LegalDisclaimerBanner";
import ScreenChrome from "@/src/components/ScreenChrome";
import { useVaultCount, withVaultCount } from "@/src/lib/vault-count";

const PILLARS: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  {
    icon: "heart-outline",
    title: "SOLIS SITS ALONGSIDE YOUR PHYSICIAN",
    body:
      "Solis is not a substitute for a licensed clinician. Every insight is peer-referenced " +
      "from the {activeVaultCount}-authority Master Vault Registry and framed as educational synthesis — " +
      "never a diagnosis, dose, or prescription. Bring your physician into any decision that " +
      "touches medication, surgery, pregnancy, or an ongoing pathology.",
  },
  {
    icon: "document-text-outline",
    title: "THE PDF YOU CAN BRING",
    body:
      "Tap Produce Summary for Health Professional in the Vault tab to compile the last " +
      "90 days of biometrics, flow, symptoms, and daylight into a clean, statistical PDF. " +
      "It is a history of your lived signal — not a medical record — and it opens the door " +
      "to a more informed appointment with your GP, endocrinologist, or gynecologist.",
  },
  {
    icon: "alert-circle-outline",
    title: "WHEN TO ESCALATE",
    body:
      "Contact a licensed clinician (or emergency services) if you experience: sudden severe " +
      "pain, syncope, uncontrolled bleeding, chest pain, breathlessness, or any new symptom " +
      "that feels sharply out-of-character for your body. Solis is a peer, not a paramedic — " +
      "she will always ask you to escalate before her voice is heard on a red-flag signal.",
  },
];

export default function HcpInfoScreen() {
  const t = useT();
  const router = useRouter();
  const vaultCount = useVaultCount();
  return (
    <ScreenChrome title={t("hcp.title")}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 80, paddingBottom: 140 }}>
        <LegalDisclaimerBanner />

        <Text style={styles.overline}>{t("hcp.header")}</Text>
        <Text style={styles.h1}>{t("hcp.lede")}</Text>
        <Text style={styles.lede}>{t("hcp.pillars")}</Text>

        {PILLARS.map((p) => (
          <View key={p.title} style={styles.card} testID={`hcp-pillar-${p.title}`}>
            <View style={styles.cardHead}>
              <Ionicons name={p.icon} size={18} color={colors.primaryDeep} />
              <Text style={styles.cardTitle}>{p.title}</Text>
            </View>
            <Text style={styles.cardBody}>{withVaultCount(p.body, vaultCount)}</Text>
          </View>
        ))}

        <View style={styles.proof} testID="hcp-info-proof">
          <Ionicons name="shield-checkmark-outline" size={14} color={colors.primary} />
          <Text style={styles.proofText}>{t("hcp.disclaimer")}</Text>
        </View>

        <TouchableOpacity
          testID="hcp-info-back-to-vault"
          onPress={() => router.push("/(tabs)/vault")}
          style={styles.consultBtn}
          activeOpacity={0.85}
        >
          <Ionicons name="library-outline" size={16} color={colors.surface} />
          <Text style={styles.consultLabel}>{t("hcp.backToVault")}</Text>
        </TouchableOpacity>
      </ScrollView>
      <MedicalDisclaimerFooter inset={80} testID="hcp-info-disclaimer-footer" />
    </ScreenChrome>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 18 },
  backText: { color: colors.textMuted, fontSize: 14 },
  overline: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 3,
    fontWeight: "600",
    marginTop: 4,
  },
  h1: {
    color: colors.textPrimary,
    fontSize: 26,
    fontWeight: "300",
    marginTop: 8,
    letterSpacing: -0.4,
    lineHeight: 32,
  },
  lede: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
    marginBottom: 8,
  },
  card: {
    marginTop: 16,
    padding: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceWarm,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  cardTitle: {
    color: colors.primaryDeep,
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: "700",
    flex: 1,
  },
  cardBody: {
    color: colors.textPrimary,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: "300",
  },
  proof: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    marginTop: 24,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: "rgba(212,175,55,0.06)",
  },
  proofText: { color: colors.textMuted, fontSize: 12, flex: 1, marginLeft: 6 },
  consultBtn: {
    marginTop: 22,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  consultLabel: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
});
