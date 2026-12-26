import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { colors, radius } from "@/src/theme";
import type { ArticleStub } from "@/src/lib/api";
import { useT } from "@/src/lib/i18n";
import ScienceBreakdown from "@/src/components/ScienceBreakdown";
import { useVaultCount } from "@/src/lib/vault-count";
import { promptResonanceUpgrade, useResonanceAccess } from "@/src/lib/entitlements";

interface Props {
  articles: ArticleStub[];
  variant?: "default" | "compact";
  testID?: string;
}

export default function CitationChips({ articles, variant = "default", testID }: Props) {
  const router = useRouter();
  const t = useT();
  const resonance = useResonanceAccess();
  const vaultCount = useVaultCount();
  const [deep, setDeep] = useState(false);
  if (!articles?.length) return null;

  const open = (id: string) => {
    router.push({ pathname: "/(tabs)/vault", params: { article: id } });
  };

  if (variant === "compact") {
    return (
      <View style={styles.wrap} testID={testID}>
        <TouchableOpacity
          testID={testID ? `${testID}-science` : "show-science"}
          style={[styles.proofLabel, { minHeight: 44 }]}
          onPress={() => {
            if (resonance === null) return; // plan still loading
            setDeep((d) => !d);
          }}
          accessibilityRole="button"
        >
          <Ionicons name="shield-checkmark-outline" size={11} color={colors.primary} />
          <Text style={styles.proofText}>🧬 {t("citations.showScience")}</Text>
          <Ionicons name={deep ? "chevron-up" : "chevron-down"} size={12} color={colors.primary} />
        </TouchableOpacity>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {articles.map((a) => (
            <TouchableOpacity
              key={a.id}
              testID={`citation-${a.id}`}
              activeOpacity={0.7}
              onPress={() => open(a.id)}
              style={styles.chip}
            >
              <Text style={styles.chipTitle} numberOfLines={2}>{a.title}</Text>
              <Ionicons name="arrow-forward" size={12} color={colors.primary} />
            </TouchableOpacity>
          ))}
        </ScrollView>
        {deep && resonance ? <ScienceBreakdown articles={articles} /> : null}
        {deep && resonance === false ? (
          // Sanctuary + Companion: foundational summaries from the core
          // public Vault. The 510-specialist breakdown stays Resonance-only.
          <View style={styles.coreBox} testID="science-core-summary">
            <Text style={styles.coreH}>CORE VAULT SCIENCE</Text>
            {articles.map((a) => (
              <View key={a.id} style={{ marginBottom: 8 }}>
                <Text style={styles.coreTitle}>{a.title}</Text>
                {a.summary ? <Text style={styles.coreBody}>{a.summary}</Text> : null}
              </View>
            ))}
            <TouchableOpacity
              testID="science-core-upgrade"
              onPress={() => promptResonanceUpgrade(`The ${vaultCount}-Specialist Research Breakdown`)}
              style={styles.coreCta}
              accessibilityRole="button"
            >
              <Ionicons name="lock-closed-outline" size={13} color={colors.primary} />
              <Text style={styles.coreCtaText}>Resonance unlocks the {vaultCount}-specialist research breakdown</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.wrap} testID={testID}>
      <View style={styles.proofLabel}>
        <Ionicons name="shield-checkmark-outline" size={11} color={colors.primary} />
        <Text style={styles.proofText}>{t("citations.showProof")}</Text>
      </View>
      {articles.map((a) => (
        <TouchableOpacity
          key={a.id}
          testID={`citation-${a.id}`}
          activeOpacity={0.7}
          onPress={() => open(a.id)}
          style={styles.fullChip}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.fullCat}>{a.category.toUpperCase()}</Text>
            <Text style={styles.fullTitle} numberOfLines={2}>{a.title}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12 },
  proofLabel: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
  proofText: {
    color: colors.primary,
    fontSize: 10,
    letterSpacing: 1.8,
    fontWeight: "600",
    marginLeft: 6,
  },
  row: { gap: 8, paddingRight: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: "rgba(212,175,55,0.06)",
    // A FIXED width is load-bearing. Inside a horizontal ScrollView the row has
    // unbounded width, so `flex: 1` on the title below resolved to zero and the
    // chips rendered as empty squares with only an arrow -- which is exactly
    // what the "SHOW ME THE SCIENCE" card looked like on device.
    width: 220,
  },
  chipTitle: { color: colors.textPrimary, fontSize: 12, fontWeight: "500", flex: 1, marginRight: 8 },
  fullChip: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 8,
  },
  fullCat: {
    color: colors.primary,
    fontSize: 9,
    letterSpacing: 1.5,
    fontWeight: "600",
    marginBottom: 4,
  },
  fullTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "500", lineHeight: 18 },
  coreBox: { marginTop: 12, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  coreH: { color: colors.primary, fontSize: 10, letterSpacing: 1.8, fontWeight: "700", marginBottom: 10 },
  coreTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "600", marginBottom: 2 },
  coreBody: { color: colors.textMuted, fontSize: 12.5, lineHeight: 18 },
  coreCta: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  coreCtaText: { color: colors.primary, fontSize: 12.5, fontWeight: "600", flex: 1 },
});
