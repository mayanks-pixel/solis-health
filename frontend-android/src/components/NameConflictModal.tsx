/**
 * Shown once when the same account reports two different display names on
 * different devices: the user picks which name Solis uses everywhere.
 */
import React, { useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { useAuth } from "@/src/lib/auth-context";
import { colors, radius } from "@/src/theme";

export default function NameConflictModal() {
  const auth = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const names = auth.status === "authenticated" ? auth.user.name_conflict || [] : [];
  if (names.length < 2) return null;
  return (
    <Modal transparent animationType="fade" visible testID="name-conflict-modal">
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Which name should Solis use?</Text>
          <Text style={styles.body}>
            Your devices show different names for this account. Pick one and it will be used everywhere.
          </Text>
          {names.map((n) => (
            <TouchableOpacity
              key={n}
              testID={`name-choice-${n}`}
              style={styles.choice}
              disabled={busy !== null}
              onPress={async () => {
                setBusy(n);
                try { await auth.chooseName(n); } finally { setBusy(null); }
              }}
            >
              {busy === n ? <ActivityIndicator color={colors.primaryDeep} /> : <Text style={styles.choiceText}>{n}</Text>}
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 24 },
  sheet: { backgroundColor: colors.surface, borderRadius: 18, padding: 20, gap: 10 },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  body: { color: colors.textMuted, fontSize: 13.5, lineHeight: 19, marginBottom: 6 },
  choice: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceText: { color: colors.primaryDeep, fontSize: 15, fontWeight: "700" },
});
