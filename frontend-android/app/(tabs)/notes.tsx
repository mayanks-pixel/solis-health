// Sprint 10 — Somatic Consultation Notes archive.
//
// Vertical-timeline index of every date the user had a Solis conversation.
// Tapping a row navigates to /notes/[day] which renders the full read-only
// transcript document for that consultation.
import React, { useCallback, useEffect, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { api } from "@/src/lib/api";

interface NoteRow {
  date: string;
  preview: string | null;
  user_turns: number;
  assistant_turns: number;
  last_at: string | null;
}

function formatHeading(iso: string): string {
  const [y, m, d] = iso.split("-").map((p) => parseInt(p, 10));
  const date = new Date(y, (m || 1) - 1, d || 1);
  return date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export default function NotesScreen() {
  const t = useT();
  const router = useRouter();
  const [items, setItems] = useState<NoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  // A failed read used to set an empty list, which showed the "begin a
  // consultation" card before the real notes arrived. Now a failure keeps
  // what is shown, retries once, and says it could not open them.
  const load = useCallback(async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const data = await api.listSomaticNotes();
        setItems(data.items || []);
        setFailed(false);
        return;
      } catch {
        if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
      }
    }
    setFailed(true);
  }, []);

  useEffect(() => {
    (async () => {
      await load();
      setLoading(false);
    })();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={{ padding: 20 }} testID="notes-skeleton">
          <View style={[styles.skelLine, { width: 120 }]} />
          <View style={[styles.skelLine, { width: "80%", marginBottom: 24 }]} />
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.skelCard} />
          ))}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 140 }}
        refreshControl={<RefreshControl tintColor={colors.primary} refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Text style={styles.overline}>{t("notes.title")}</Text>
        <Text style={styles.lede}>{t("notes.lede")}</Text>

        {failed && items.length === 0 ? (
          <TouchableOpacity style={styles.emptyCard} onPress={() => void onRefresh()} testID="notes-error">
            <Ionicons name="refresh" size={24} color={colors.textMuted} />
            <Text style={styles.emptyBody}>{"Couldn't open your notes just now. Tap to try again."}</Text>
          </TouchableOpacity>
        ) : items.length === 0 ? (
          <View style={styles.emptyCard} testID="notes-empty">
            <Ionicons name="document-text-outline" size={28} color={colors.textMuted} />
            <Text style={styles.emptyBody}>{t("notes.empty")}</Text>
          </View>
        ) : (
          <View style={styles.timeline}>
            {items.map((it, idx) => (
              <TouchableOpacity
                key={it.date}
                testID={`notes-row-${it.date}`}
                onPress={() => router.push(`/notes/${it.date}` as never)}
                activeOpacity={0.85}
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={`Open consultation notes for ${formatHeading(it.date)}`}
              >
                <View style={styles.dotCol}>
                  <View style={styles.dot} />
                  {idx < items.length - 1 ? <View style={styles.line} /> : null}
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.dateLabel}>{formatHeading(it.date)}</Text>
                  <Text style={styles.meta}>
                    {it.user_turns} {it.user_turns === 1 ? "exchange" : "exchanges"} · Solis replied {it.assistant_turns} {it.assistant_turns === 1 ? "time" : "times"}
                  </Text>
                  {it.preview ? <Text style={styles.preview} numberOfLines={2}>{it.preview}</Text> : null}
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  skelLine: { height: 14, borderRadius: 7, backgroundColor: colors.surfaceAlt, marginBottom: 10 },
  skelCard: { height: 72, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt, marginBottom: 12, opacity: 0.7 },
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600" },
  // Right inset keeps the text clear of the top-right menu button.
  lede: { color: colors.textMuted, fontSize: 14, marginTop: 6, marginBottom: 20, paddingRight: 48 },
  emptyCard: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 28,
    marginTop: 12,
  },
  emptyBody: { color: colors.textMuted, fontSize: 13, lineHeight: 20, marginTop: 8, textAlign: "center" },
  timeline: { marginTop: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
  },
  dotCol: { width: 16, alignItems: "center", alignSelf: "stretch" },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, marginTop: 6 },
  line: { width: 1, flex: 1, backgroundColor: colors.border, marginTop: 4 },
  rowBody: { flex: 1 },
  dateLabel: { color: colors.textPrimary, fontSize: 14.5, fontWeight: "500", letterSpacing: 0.2 },
  meta: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  preview: { color: colors.textPrimary, fontSize: 13.5, lineHeight: 19, marginTop: 8, opacity: 0.85 },
});
