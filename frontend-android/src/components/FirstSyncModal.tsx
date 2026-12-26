// First-sync notice: shown once per account after sign-in / onboarding so an
// empty Insights screen during the initial background sync isn't mistaken
// for a broken dashboard. Purely informational; chart logic is untouched.
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Modal, TouchableOpacity, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { colors, radius } from "@/src/theme";

export const FIRST_SYNC_MESSAGE =
  `Solis is connecting live environmental baselines (weather, atmospheric pressure, UV) and syncing your ${
    Platform.OS === "android" ? "Health Connect" : "Apple Health"
  } history. Please allow up to 5 minutes for your interactive charts to populate.`;

interface Props {
  /** Account the notice belongs to; nothing shows until it is known. */
  userId?: string | null;
  /** Called once the notice is dismissed or was already seen. */
  onDone: () => void;
}

export function FirstSyncModal({ userId, onDone }: Props) {
  const [visible, setVisible] = useState(false);
  const key = userId ? `solis_first_sync_notice_v1:${userId}` : null;

  useEffect(() => {
    if (!key) return;
    let alive = true;
    (async () => {
      let seen: string | null = "1";
      try {
        seen = await AsyncStorage.getItem(key);
      } catch {
        /* storage unavailable: skip the notice */
      }
      if (!alive) return;
      if (seen) onDone();
      else setVisible(true);
    })();
    return () => {
      alive = false;
    };
    // onDone is a stable state setter from the caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const dismiss = async () => {
    setVisible(false);
    if (key) {
      try {
        await AsyncStorage.setItem(key, new Date().toISOString());
      } catch {
        /* best effort */
      }
    }
    onDone();
  };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={dismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card} testID="first-sync-modal">
          <View style={styles.iconWrap}>
            <Ionicons name="sync-outline" size={26} color={colors.primary} />
          </View>
          <Text style={styles.title}>Setting up your sanctuary</Text>
          <Text style={styles.body} testID="first-sync-message">{FIRST_SYNC_MESSAGE}</Text>
          <TouchableOpacity
            testID="first-sync-dismiss"
            onPress={dismiss}
            style={styles.btn}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.btnText}>Got it</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 24,
    alignItems: "center",
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: "700", marginBottom: 10, textAlign: "center" },
  body: { color: colors.textMuted, fontSize: 14.5, lineHeight: 21, textAlign: "center", marginBottom: 20 },
  btn: {
    minHeight: 48,
    alignSelf: "stretch",
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { color: colors.surface, fontSize: 15, fontWeight: "700" },
});
