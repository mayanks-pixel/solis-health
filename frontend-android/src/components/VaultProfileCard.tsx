/**
 * VaultProfileCard — the one card layout for every Vault entry: the
 * Foundational Block articles and the professional matrix.
 *
 *   Foundational Block · <Category>          [ Academic | Clinical | Lunar ]
 *   Title
 *   1 Core Clinical/Traditional Philosophy
 *   2 Key Mechanisms & Pathways
 *   3 Studied Interventions
 *   4 Cross-Functional Links
 *   [ SHOW ME THE PROOF ]  -> source modal (only when a source exists)
 *   [ Consult Solis about this ]
 *   legal footer
 */
import React, { useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";

export type VaultPill = "academic" | "clinical" | "lunar" | "traditional" | "community";
export interface VaultProof {
  label: string;
  citation: string;
  url?: string | null;
  title?: string;
  authors?: string;
  journal?: string;
  year?: string;
  verified?: boolean;
  source_type?: string;
  note?: string | null;
}
export interface VaultProfileFields {
  philosophy: string;
  mechanisms: string;
  interventions: string;
  cross_links: string;
}

const PILL_LABEL: Record<VaultPill, string> = {
  academic: "Academic", clinical: "Clinical", lunar: "Lunar", traditional: "Traditional", community: "Community",
};
const SECTIONS: { key: keyof VaultProfileFields; label: string }[] = [
  { key: "philosophy", label: "Core Clinical/Traditional Philosophy" },
  { key: "mechanisms", label: "Key Mechanisms & Pathways" },
  { key: "interventions", label: "Studied Interventions" },
  { key: "cross_links", label: "Cross-Functional Links" },
];
/** Publication year of the verified source, for the recency badge. */
export function sourceYear(proof?: VaultProof | null): string | null {
  if (!proof || proof.verified === false) return null;
  const m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(proof.year || "");
  return m ? m[1] : null;
}

export const VAULT_LEGAL_FOOTER =
  "Solis provides peer-level baseline validation and lifestyle data logging, not clinical medical advice or diagnostics.";

interface Props {
  testID?: string;
  tierLabel: string;
  pill: VaultPill;
  title: string;
  subtitle?: string;
  fields: VaultProfileFields;
  proof?: VaultProof | null;
  onConsult: () => void;
  consultLabel: string;
  /** Matrix list: collapsible. Article detail: always open. */
  open?: boolean;
  onToggle?: () => void;
}

export default function VaultProfileCard({
  testID, tierLabel, pill, title, subtitle, fields, proof, onConsult, consultLabel, open = true, onToggle,
}: Props) {
  const [proofOpen, setProofOpen] = useState(false);
  const Head = onToggle ? TouchableOpacity : View;
  return (
    <View style={styles.card} testID={testID ?? "vault-profile-card"}>
      <Head
        style={styles.head}
        {...(onToggle ? { onPress: onToggle, activeOpacity: 0.85, accessibilityRole: "button" as const,
          accessibilityState: { expanded: open } } : {})}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.tier} testID="vault-card-tier">{tierLabel}</Text>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        <View style={styles.badges}>
          <View style={[styles.pill, styles[`pill_${pill}`]]} testID={`vault-card-pill-${pill}`}>
            <Text style={[styles.pillText, styles[`pillText_${pill}`]]}>{PILL_LABEL[pill]}</Text>
          </View>
          {sourceYear(proof) ? (
            <View style={styles.yearBadge} testID="vault-card-year" accessibilityLabel={`Source published ${sourceYear(proof)}`}>
              <Text style={styles.yearText}>{sourceYear(proof)}</Text>
            </View>
          ) : null}
        </View>
        {onToggle ? (
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.textMuted} style={{ marginLeft: 8 }} />
        ) : null}
      </Head>

      {open ? (
        <View testID="vault-card-sections">
          {SECTIONS.map((s, i) => (
            <View key={s.key} style={styles.section}>
              <Text style={styles.sectionLabel}>{`${i + 1}. ${s.label}`}</Text>
              <Text style={styles.sectionText}>{fields[s.key] || "—"}</Text>
            </View>
          ))}
          {proof ? (
            <TouchableOpacity
              testID="vault-card-proof"
              style={styles.proofBtn}
              onPress={() => setProofOpen(true)}
              accessibilityRole="button"
            >
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.primaryInk} />
              <Text style={styles.proofText}>SHOW ME THE PROOF</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      <TouchableOpacity
        testID="vault-card-consult"
        style={styles.consultBtn}
        onPress={onConsult}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Consult Solis about ${title}`}
      >
        <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.surface} />
        <Text style={styles.consultText}>{consultLabel}</Text>
      </TouchableOpacity>
      <Text style={styles.footer} testID="vault-card-footer">{VAULT_LEGAL_FOOTER}</Text>

      {proof ? (
        <Modal visible={proofOpen} transparent animationType="fade" onRequestClose={() => setProofOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setProofOpen(false)}>
            <Pressable style={styles.modalCard} testID="vault-proof-modal" onPress={() => undefined}>
              <Text style={styles.modalTier}>{proof.label}</Text>
              {proof.source_type && proof.source_type !== proof.label ? (
                <Text style={styles.modalSourceType} testID="vault-proof-source-type">{proof.source_type}</Text>
              ) : null}
              {proof.title ? (
                <View testID="vault-proof-meta">
                  <Text style={styles.modalTitle}>{proof.title}</Text>
                  {proof.authors ? <Text style={styles.modalMeta}>{proof.authors}</Text> : null}
                  <Text style={styles.modalMeta}>{[proof.journal, proof.year].filter(Boolean).join(" · ")}</Text>
                  {proof.note ? <Text style={styles.modalMeta}>{proof.note}</Text> : null}
                </View>
              ) : (
                <Text style={styles.modalCitation}>{proof.citation}</Text>
              )}
              {proof.url && proof.verified !== false ? (
                <TouchableOpacity
                  testID="vault-proof-open"
                  style={styles.modalLink}
                  onPress={() => Linking.openURL(proof.url as string).catch(() => undefined)}
                  accessibilityRole="link"
                >
                  <Text style={styles.modalLinkText}>Open this source</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity testID="vault-proof-close" style={styles.modalClose} onPress={() => setProofOpen(false)}>
                <Text style={styles.modalCloseText}>Close</Text>
              </TouchableOpacity>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1,
    borderColor: colors.border, padding: 16, marginBottom: 14,
  },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  tier: { fontSize: 10, letterSpacing: 1.6, textTransform: "uppercase", color: colors.textMuted, marginBottom: 6 },
  title: { fontSize: 18, fontWeight: "600", color: colors.textPrimary, lineHeight: 24 },
  subtitle: { fontSize: 12, color: colors.textMuted, marginTop: 4 },
  badges: { alignItems: "flex-end", gap: 6 },
  yearBadge: {
    borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3,
    backgroundColor: colors.surfaceWarm, borderWidth: 1, borderColor: colors.border,
  },
  yearText: { fontSize: 11, fontWeight: "600", color: colors.textMuted, letterSpacing: 0.4 },
  pill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
  pill_academic: { borderColor: colors.primaryInk },
  pill_clinical: { borderColor: colors.textMuted },
  pill_lunar: { borderColor: colors.primaryInk },
  pill_traditional: { borderColor: colors.terracottaInk },
  pill_community: { borderColor: colors.sageInk },
  pillText: { fontSize: 11, fontWeight: "600" },
  pillText_academic: { color: colors.primaryInk },
  pillText_clinical: { color: colors.textMuted },
  pillText_lunar: { color: colors.primaryInk },
  pillText_traditional: { color: colors.terracottaInk },
  pillText_community: { color: colors.sageInk },
  section: { marginTop: 16 },
  sectionLabel: { fontSize: 11, letterSpacing: 1.2, textTransform: "uppercase", color: colors.primaryInk, fontWeight: "600", marginBottom: 6 },
  sectionText: { fontSize: 14, lineHeight: 21, color: colors.textPrimary },
  proofBtn: {
    marginTop: 18, minHeight: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.primaryInk,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, width: "100%",
  },
  proofText: { color: colors.primaryInk, fontSize: 13, fontWeight: "700", letterSpacing: 1.2 },
  consultBtn: {
    marginTop: 12, minHeight: 48, borderRadius: radius.pill, backgroundColor: colors.primaryInk,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  consultText: { color: colors.surface, fontSize: 14, fontWeight: "600" },
  footer: { marginTop: 12, fontSize: 11, lineHeight: 16, color: colors.textMuted, textAlign: "center" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: 24 },
  modalCard: { width: "100%", maxWidth: 420, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20 },
  modalTier: { fontSize: 11, letterSpacing: 1.4, textTransform: "uppercase", color: colors.primaryInk, fontWeight: "600", marginBottom: 8 },
  modalCitation: { fontSize: 14, lineHeight: 21, color: colors.textPrimary },
  modalTitle: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: colors.textPrimary, marginBottom: 6 },
  modalSourceType: { fontSize: 13, fontWeight: "700", color: colors.textPrimary, marginBottom: 10 },
  modalMeta: { fontSize: 13, lineHeight: 19, color: colors.textMuted },
  modalLink: { marginTop: 16, minHeight: 44, justifyContent: "center" },
  modalLinkText: { color: colors.primaryInk, fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
  modalClose: {
    marginTop: 12, minHeight: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong,
    alignItems: "center", justifyContent: "center",
  },
  modalCloseText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
});
