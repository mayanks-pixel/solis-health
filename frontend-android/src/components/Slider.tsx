import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { colors, radius } from "@/src/theme";

interface Props {
  label: string;
  value: number; // min..5
  onChange: (v: number) => void;
  accent?: string;
  testID?: string;
  hint?: string;
  // Sprint 10 — allow 0 ("None") as a legitimate value for the Pain slider.
  // Defaults to 1 so every existing call-site keeps the original 1..5 ladder.
  min?: 0 | 1;
}

export default function Slider({ label, value, onChange, accent = colors.primary, testID, hint, min = 1 }: Props) {
  const pips = min === 0 ? [0, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5];
  return (
    <View testID={testID}>
      <View style={styles.head}>
        <Text style={styles.label}>{label}</Text>
        <Text style={[styles.value, { color: accent }]}>{value}/5</Text>
      </View>
      <View style={styles.row}>
        {pips.map((n) => {
          // Sprint 10 — "0" is the explicit None state and visually
          // distinct from the 1..5 ladder (hollow ring, no fill).
          const isZero = n === 0;
          const active = isZero ? value === 0 : n <= value && value > 0;
          return (
            <TouchableOpacity
              key={n}
              testID={`${testID}-${n}`}
              onPress={() => onChange(n)}
              activeOpacity={0.7}
              style={[
                styles.pip,
                isZero && styles.pipZero,
                {
                  backgroundColor: active && !isZero ? accent : "transparent",
                  borderColor: active ? accent : "rgba(42,27,20,0.18)",
                },
              ]}
            >
              <Text
                style={[
                  styles.pipText,
                  { color: active && !isZero ? colors.bg : isZero && active ? accent : colors.textFaint },
                ]}
              >
                {isZero ? "·" : n}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  label: { color: colors.textPrimary, fontSize: 14, letterSpacing: 0.5 },
  value: { fontSize: 13, fontWeight: "500" },
  row: { flexDirection: "row", gap: 10 },
  pip: {
    flex: 1,
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pipZero: { maxWidth: 44 },
  pipText: { fontSize: 13, fontWeight: "500" },
  hint: { color: colors.textFaint, fontSize: 12, marginTop: 8 },
});
