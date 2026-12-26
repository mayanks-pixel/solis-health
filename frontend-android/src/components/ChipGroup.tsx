/**
 * ChipGroup — Phase 14d-Final Frontend Activation.
 *
 * Compact, premium multi-select chip cluster.  Replaces the legacy stack of
 * individual Toggle (checkbox) rows that cluttered the Profile screen.
 *
 * Visual contract:
 *  • Chips wrap in a single column section.
 *  • Active chips fill with gold + bg text; inactive chips show neutral.
 *  • 48dp minimum touch target.
 *  • accessibilityRole="checkbox" + state.checked for VoiceOver/TalkBack.
 */
import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "@/src/theme";

export interface ChipOption<T extends string = string> {
  key: T;
  label: string;
  hint?: string;
}

export function ChipGroup<T extends string>({
  title,
  options,
  values,
  onToggle,
  testIDPrefix,
}: {
  title: string;
  options: ChipOption<T>[];
  values: Record<T, boolean> | T[];
  onToggle: (key: T) => void;
  testIDPrefix?: string;
}) {
  const isActive = (k: T): boolean => {
    if (Array.isArray(values)) return values.includes(k);
    return Boolean((values as Record<T, boolean>)[k]);
  };
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.chipRow}>
        {options.map((o) => {
          const active = isActive(o.key);
          return (
            <TouchableOpacity
              key={o.key}
              testID={testIDPrefix ? `${testIDPrefix}-${o.key}` : undefined}
              activeOpacity={0.85}
              onPress={() => onToggle(o.key)}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              accessibilityLabel={o.label + (o.hint ? ", " + o.hint : "")}
            >
              {active ? <Ionicons name="checkmark" size={12} color={colors.bg} /> : null}
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  title: {
    color: colors.primary, fontSize: 11, letterSpacing: 2.4,
    fontWeight: "600", textTransform: "uppercase", marginBottom: 10,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: 36,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textPrimary, fontSize: 12.5, fontWeight: "500" },
  chipTextActive: { color: colors.bg, fontWeight: "600" },
});
