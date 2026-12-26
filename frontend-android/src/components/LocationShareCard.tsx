import React, { useCallback, useState } from "react";
import { Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Location from "expo-location";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { setLocationSharing } from "@/src/lib/api";

type PermState = "unknown" | "granted" | "askable" | "blocked";

/**
 * "Share Location with Solis" — the way back after declining location.
 * Asks iOS/Android when it still can; once the system will no longer ask
 * (denied twice / "Don't ask again"), it opens the app's system settings.
 */
export function LocationShareCard() {
  const [perm, setPerm] = useState<PermState>("unknown");

  const refresh = useCallback(async () => {
    try {
      const p = await Location.getForegroundPermissionsAsync();
      const next: PermState = p.status === "granted" ? "granted" : p.canAskAgain ? "askable" : "blocked";
      setPerm(next);
      setLocationSharing(next === "granted");
    } catch {
      setPerm("askable");
    }
  }, []);

  // Re-check on return, e.g. after flipping it on in iOS Settings.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const onPress = async () => {
    if (perm === "blocked") {
      await Linking.openSettings();
      return;
    }
    if (perm === "granted") return;
    const p = await Location.requestForegroundPermissionsAsync();
    if (p.status !== "granted" && !p.canAskAgain) {
      setPerm("blocked");
      setLocationSharing(false);
      return;
    }
    await refresh();
  };

  const on = perm === "granted";
  return (
    <View style={styles.card} testID="location-share-card">
      <View style={styles.head}>
        <Ionicons name={on ? "location" : "location-outline"} size={18} color={colors.primary} />
        <Text style={styles.title}>Share Location with Solis</Text>
      </View>
      <Text style={styles.body}>
        {on
          ? "On. Solis uses your phone's location for local weather, pollen, UV and pressure at your height. Your coordinates are never stored."
          : "Lets Solis read local weather, pollen, UV and pressure where you are, instead of the Local Climate baseline below."}
      </Text>
      {on ? (
        <Text style={styles.status} testID="location-share-status">Location sharing: active</Text>
      ) : (
        <TouchableOpacity
          testID="location-share-btn"
          onPress={() => void onPress()}
          style={styles.btn}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.btnText}>
            {perm === "blocked" ? "Open Settings to allow location" : "Share location"}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 16,
    gap: 8,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  body: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  status: { color: colors.primary, fontSize: 13, fontWeight: "600" },
  btn: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  btnText: { color: colors.primary, fontSize: 14, fontWeight: "600" },
});
