/**
 * Sprint E — Medical Context Chip Row
 *
 * Calm pill-style row that surfaces above the Today / Solis screens.
 * Renders nothing when no tags are active so the minimalist baseline UI
 * is preserved.
 */
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, radius } from "@/src/theme";
import { useMedicalContext, MedicalContextTag } from "@/src/lib/medical-context";

const SEVERITY_STYLE: Record<MedicalContextTag["severity"], { bg: string; fg: string; border: string }> = {
  structural: { bg: "rgba(212,175,55,0.10)", fg: colors.primaryDeep, border: colors.borderStrong },
  context:    { bg: colors.surfaceAlt,        fg: colors.textPrimary, border: colors.border },
  pharma:     { bg: "rgba(120,130,200,0.10)", fg: colors.textPrimary, border: colors.border },
  info:       { bg: colors.surfaceAlt,        fg: colors.textMuted,   border: colors.border },
};

export default function MedicalContextChips({ compact = false }: { compact?: boolean }) {
  const { context } = useMedicalContext();
  if (!context.tags || context.tags.length === 0) return null;

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]} testID="medical-context-chips">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {context.tags.map((t) => {
          const s = SEVERITY_STYLE[t.severity];
          return (
            <View
              key={t.id}
              testID={`medical-context-chip-${t.id}`}
              style={[
                styles.chip,
                { backgroundColor: s.bg, borderColor: s.border },
              ]}
            >
              <Text style={[styles.label, { color: s.fg }]}>{t.label}</Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  wrapCompact: {
    marginBottom: 6,
  },
  row: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  label: {
    fontSize: 11.5,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
});
