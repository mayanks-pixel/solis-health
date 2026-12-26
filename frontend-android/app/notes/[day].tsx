// Sprint 10 — Read-only Somatic Consultation Notes document.
//
// Renders one historical day's transcript as a static, calm document
// (no input bar, no streaming, no controls).  Each turn carries its role
// label + the verbatim text.
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { api } from "@/src/lib/api";

interface Turn {
  role: "user" | "assistant";
  text: string;
  at: string | null;
}

function fmtHeading(iso: string): string {
  const [y, m, d] = iso.split("-").map((p) => parseInt(p, 10));
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export default function NoteDetail() {
  const router = useRouter();
  const { day } = useLocalSearchParams<{ day: string }>();
  const [turns, setTurns] = useState<Turn[] | null>(null);

  const load = useCallback(async () => {
    if (!day) return;
    try {
      const data = await api.getSomaticNote(day);
      setTurns(data.turns || []);
    } catch {
      setTurns([]);
    }
  }, [day]);

  useEffect(() => { load(); }, [load]);

  if (!day || turns === null) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} testID="note-back">
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Consultation</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60 }}>
        <Text style={styles.overline}>{fmtHeading(day)}</Text>
        <Text style={styles.h1}>Solis · Somatic Notes</Text>
        <Text style={styles.lede}>
          Read-only transcript of your conversation. Notes are preserved exactly as exchanged — no edits, no inferences.
        </Text>

        {turns.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No exchanges recorded</Text>
            <Text style={styles.emptyBody}>
              There&apos;s no transcript stored for this date. If you expected one, please pull-to-refresh on the previous screen.
            </Text>
          </View>
        ) : (
          turns.map((t, idx) => (
            <View key={idx} style={[styles.turn, t.role === "user" ? styles.turnUser : styles.turnSolis]}>
              <Text style={[styles.turnRole, t.role === "user" ? styles.roleUser : styles.roleSolis]}>
                {t.role === "user" ? "YOU" : "SOLIS"}
              </Text>
              <Text style={styles.turnText} selectable>{t.text}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  headerTitle: { color: colors.textPrimary, fontSize: 14, letterSpacing: 2, fontWeight: "600", textTransform: "uppercase" },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600", marginTop: 16 },
  h1: { color: colors.textPrimary, fontSize: 24, fontWeight: "300", marginTop: 8, letterSpacing: -0.4 },
  lede: { color: colors.textMuted, fontSize: 13, marginTop: 6, marginBottom: 20, lineHeight: 19 },
  turn: { borderRadius: radius.md, padding: 14, marginBottom: 10, borderWidth: 1 },
  turnUser: { backgroundColor: colors.surface, borderColor: colors.border },
  turnSolis: { backgroundColor: "rgba(212,175,55,0.06)", borderColor: "rgba(212,175,55,0.32)" },
  turnRole: { fontSize: 10, letterSpacing: 2.4, fontWeight: "600", marginBottom: 6 },
  roleUser: { color: colors.textMuted },
  roleSolis: { color: colors.primary },
  turnText: { color: colors.textPrimary, fontSize: 14.5, lineHeight: 22 },
  empty: { padding: 28, alignItems: "center", backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  emptyTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "500" },
  emptyBody: { color: colors.textMuted, fontSize: 13, lineHeight: 20, marginTop: 8, textAlign: "center" },
});
