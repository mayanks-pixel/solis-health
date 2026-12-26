/**
 * VaultCitationChain — Phase 14d-Final Master Directive.
 *
 * Renders the mandatory three-part scientific validation chain for any
 * Vault-Verified article:
 *   1. The exact scientific citation (journal, year, authors).
 *   2. A direct, tappable journal link.
 *   3. The raw source material text extract (expandable).
 */
import React, { useState } from "react";
import { useT } from "@/src/lib/i18n";
import { View, Text, StyleSheet, TouchableOpacity, Linking, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "@/src/theme";

export interface CitationChain {
  citation?: string | null;
  citation_url?: string | null;
  raw_extract?: string | null;
  source_label?: string | null;
  vault_verified?: boolean | null;
}

export function VaultCitationChain({ article }: { article: CitationChain }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  // Strict null-data contract — no citation = no chain card.
  if (!article.vault_verified || !article.citation) return null;

  const openLink = () => {
    if (!article.citation_url) return;
    Linking.openURL(article.citation_url).catch(() => {});
  };

  return (
    <View style={styles.card} testID="citation-chain">
      <View style={styles.header}>
        <Ionicons name="shield-checkmark" size={14} color={colors.primaryDeep} />
        <Text style={styles.headerText}>
          VAULT VERIFIED · {article.source_label ?? "Peer-reviewed"}
        </Text>
      </View>

      <View style={styles.row}>
        <Text style={styles.rowLabel}>{t("citation.label")}</Text>
        <Text style={styles.rowValue}>{article.citation}</Text>
      </View>

      {article.citation_url ? (
        <TouchableOpacity
          testID="citation-link"
          onPress={openLink}
          style={styles.linkRow}
          activeOpacity={0.85}
          accessibilityRole="link"
          accessibilityLabel="Open citation in your browser"
        >
          <Ionicons name="open-outline" size={14} color={colors.primary} />
          <Text style={styles.linkText} numberOfLines={1}>{article.citation_url}</Text>
        </TouchableOpacity>
      ) : null}

      {article.raw_extract ? (
        <TouchableOpacity
          testID="citation-extract-toggle"
          onPress={() => setExpanded((v) => !v)}
          style={styles.expandRow}
          activeOpacity={0.85}
        >
          <Text style={styles.expandText}>
            {expanded ? "Hide raw source extract" : "Show raw source extract"}
          </Text>
          <Ionicons
            name={expanded ? "chevron-up" : "chevron-down"}
            size={14}
            color={colors.primary}
          />
        </TouchableOpacity>
      ) : null}
      {expanded && article.raw_extract ? (
        <View style={styles.extractBox} testID="citation-extract">
          <Text style={styles.extractText} selectable>{article.raw_extract}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 18, padding: 16, borderRadius: 14, gap: 12,
    borderWidth: 1, borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.06)",
  },
  header: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerText: { color: colors.primaryDeep, fontSize: 10.5, fontWeight: "700", letterSpacing: 1.6 },
  row: { gap: 4 },
  rowLabel: { color: colors.primary, fontSize: 10, letterSpacing: 1.6, fontWeight: "600" },
  rowValue: { color: colors.textPrimary, fontSize: 13, lineHeight: 19, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  linkText: { color: colors.primary, fontSize: 12, textDecorationLine: "underline", flex: 1 },
  expandRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingVertical: 8, paddingHorizontal: 4,
    borderTopWidth: 1, borderTopColor: "rgba(212,175,55,0.20)",
  },
  expandText: { color: colors.primary, fontSize: 12, fontWeight: "600", letterSpacing: 0.3 },
  extractBox: {
    padding: 12, borderRadius: 10, gap: 4,
    backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
  },
  extractText: { color: colors.textPrimary, fontSize: 12, lineHeight: 19, fontStyle: "italic" },
});
