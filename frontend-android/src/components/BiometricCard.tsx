import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius } from "@/src/theme";

interface Props {
  label: string;
  value: string;
  unit?: string;
  icon: keyof typeof Ionicons.glyphMap;
  accent?: string;
  testID?: string;
  hint?: string;
}

export default function BiometricCard({ label, value, unit, icon, accent = colors.primary, testID, hint }: Props) {
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.row}>
        <Ionicons name={icon} size={16} color={accent} />
        <Text style={styles.label}>{label}</Text>
      </View>
      <View style={styles.valueRow}>
        <Text style={styles.value}>{value}</Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    minHeight: 92,
    justifyContent: "space-between",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  label: {
    color: colors.textMuted,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    marginLeft: 6,
  },
  valueRow: { flexDirection: "row", alignItems: "baseline", marginTop: 6 },
  value: {
    color: colors.textPrimary,
    fontSize: 26,
    fontWeight: "300",
    letterSpacing: -0.5,
  },
  unit: {
    color: colors.textMuted,
    fontSize: 12,
    marginLeft: 4,
  },
  hint: { color: colors.textFaint, fontSize: 11, marginTop: 4 },
});
