import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, LayoutAnimation, Platform, UIManager } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { colors, radius } from "@/src/theme";
import type { VaultCardT } from "@/src/lib/api";
import { useT } from "@/src/lib/i18n";
import { buildAuthorityPrompt } from "@/src/lib/vault-search";
import VaultProfileCard from "@/src/components/VaultProfileCard";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface Props {
  cards: VaultCardT[];
  testID?: string;
}

/**
 * Vault cards attached to a Solis chat reply. Every card renders through the
 * shared VaultProfileCard (same 4 sections, proof modal, consult action and
 * legal footer as the Vault screen). Three or more cards are grouped under
 * one collapsible consensus header to keep the chat readable.
 */
export default function VaultAuthorityCards({ cards, testID }: Props) {
  const [consensusOpen, setConsensusOpen] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const router = useRouter();
  const t = useT();
  if (!cards?.length) return null;
  const isConsensus = cards.length >= 3;

  const renderCard = (c: VaultCardT, idx: number) => {
    const key = `${c.name}-${idx}`;
    const f = c.fields || ({} as VaultCardT["fields"]);
    return (
      <VaultProfileCard
        key={key}
        testID={`vault-card-${idx}`}
        tierLabel={`Professional Matrix · Block ${c.block} · ${c.block_title}`}
        pill={c.pill ?? (c.category === "traditional" ? "traditional" : "academic")}
        title={c.name}
        fields={{
          philosophy: f["Core Clinical/Traditional Philosophy"],
          mechanisms: f["Key Mechanisms & Pathways"],
          interventions: f["Studied Interventions"],
          cross_links: f["Cross-Functional Links"],
        }}
        proof={c.proof}
        open={!!open[key]}
        onToggle={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setOpen((o) => ({ ...o, [key]: !o[key] }));
        }}
        onConsult={() =>
          router.push({
            pathname: "/(tabs)/solis",
            params: {
              prefill: buildAuthorityPrompt({
                name: c.name,
                block: c.block,
                block_title: c.block_title,
                philosophy: f["Core Clinical/Traditional Philosophy"],
              }),
            },
          })
        }
        consultLabel={t("vault.consultSolis")}
      />
    );
  };

  return (
    <View style={styles.wrap} testID={testID}>
      {isConsensus ? (
        <View style={styles.consensus} testID={`${testID}-consensus`}>
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.header}
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setConsensusOpen((v) => !v);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: consensusOpen }}
            testID={`${testID}-consensus-header`}
          >
            <Ionicons name="library-outline" size={14} color={colors.primary} />
            <Text style={styles.headerText}>{cards.length} Vault profiles cite this same biological pattern</Text>
            <Ionicons name={consensusOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
          </TouchableOpacity>
          {consensusOpen ? <View testID={`${testID}-consensus-body`}>{cards.map(renderCard)}</View> : null}
        </View>
      ) : (
        cards.map(renderCard)
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12, marginBottom: 4 },
  consensus: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 8,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 8, padding: 4, minHeight: 44 },
  headerText: { flex: 1, color: colors.textPrimary, fontSize: 13, fontWeight: "600" },
});
