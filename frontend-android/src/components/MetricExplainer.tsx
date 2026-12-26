import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius, softShadow } from "@/src/theme";

interface Props {
  title: string;
  body: string;
  onClose: () => void;
  testID?: string;
}

// Floating micro-explanation card. Rendered over the chart on tap.
export default function MetricExplainer({ title, body, onClose, testID }: Props) {
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.head}>
        <View style={styles.dot} />
        <Text style={styles.title}>{title}</Text>
        <TouchableOpacity onPress={onClose} testID={`${testID}-close`} style={styles.close}>
          <Ionicons name="close" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      </View>
      <Text style={styles.body}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    left: 16,
    right: 16,
    top: 60,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    ...softShadow({ color: "#000", opacity: 0.08, radius: 16, offsetY: 4, elevation: 6 }),
    zIndex: 50,
  },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.primary,
    marginRight: 8,
  },
  title: {
    color: colors.primaryDeep,
    fontSize: 11,
    letterSpacing: 1.6,
    fontWeight: "700",
    flex: 1,
    textTransform: "uppercase",
  },
  close: { padding: 4 },
  body: { color: colors.textPrimary, fontSize: 13, lineHeight: 19, fontWeight: "400" },
});
