import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { colors, radius } from "@/src/theme";

interface Props {
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  testID?: string;
}

export default function Toggle({ label, description, value, onChange, testID }: Props) {
  return (
    <TouchableOpacity
      testID={testID}
      onPress={() => onChange(!value)}
      activeOpacity={0.7}
      style={[styles.wrap, value && styles.wrapActive]}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.label}>{label}</Text>
        {description ? <Text style={styles.desc}>{description}</Text> : null}
      </View>
      <View style={[styles.track, value && styles.trackActive]}>
        <View style={[styles.knob, value && styles.knobActive]} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 10,
  },
  wrapActive: { borderColor: colors.borderStrong },
  label: { color: colors.textPrimary, fontSize: 14 },
  desc: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  track: {
    width: 44,
    height: 26,
    borderRadius: 999,
    backgroundColor: "rgba(42,27,20,0.10)",
    padding: 3,
    justifyContent: "center",
  },
  trackActive: { backgroundColor: colors.primary },
  knob: {
    width: 20,
    height: 20,
    borderRadius: 999,
    backgroundColor: colors.textPrimary,
  },
  knobActive: { transform: [{ translateX: 18 }], backgroundColor: colors.bg },
});
