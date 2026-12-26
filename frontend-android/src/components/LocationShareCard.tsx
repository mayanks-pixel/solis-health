import React, { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Location from "expo-location";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { setLocationSharing } from "@/src/lib/api";
import { requestSunBatterySample } from "@/src/hooks/use-sun-battery";

// "off" = allowed for Solis, but the phone's own Location switch is off.
type PermState = "unknown" | "granted" | "off" | "askable" | "blocked";

/**
 * "Share Location with Solis" — the only place that asks for location. Nothing
 * asks on launch (see use-sun-battery.ts).
 * Asks iOS/Android when it still can; once the system will no longer ask
 * (denied twice / "Don't ask again"), it opens the app's system settings.
 */
export function LocationShareCard() {
  const [perm, setPerm] = useState<PermState>("unknown");

  const refresh = useCallback(async () => {
    try {
      const p = await Location.getForegroundPermissionsAsync();
      const allowed = p.status === "granted";
      const servicesOn = !allowed || (await Location.hasServicesEnabledAsync());
      setPerm(allowed ? (servicesOn ? "granted" : "off") : p.canAskAgain ? "askable" : "blocked");
      setLocationSharing(allowed);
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

  // Coming back from system settings does not refocus the screen.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  // Android can offer to switch the phone's Location on in place.
  const turnOnServices = async () => {
    if (Platform.OS !== "android") {
      await Linking.openSettings();
      return;
    }
    try {
      await Location.enableNetworkProviderAsync();
    } catch {
      /* she said no: the card keeps showing that it is off */
    }
  };

  const onPress = async () => {
    if (perm === "blocked") {
      await Linking.openSettings();
      return;
    }
    if (perm === "granted") return;
    if (perm === "off") {
      await turnOnServices();
      await refresh();
      requestSunBatterySample();
      return;
    }
    const p = await Location.requestForegroundPermissionsAsync();
    if (p.status !== "granted" && !p.canAskAgain) {
      setPerm("blocked");
      setLocationSharing(false);
      return;
    }
    if (p.status === "granted" && !(await Location.hasServicesEnabledAsync())) await turnOnServices();
    await refresh();
    requestSunBatterySample();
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
          : perm === "off"
            ? "Allowed, but your phone's Location is switched off, so Solis uses the Local Climate baseline below."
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
            {perm === "blocked" ? "Open Settings to allow location" : perm === "off" ? "Turn on phone location" : "Share location"}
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
