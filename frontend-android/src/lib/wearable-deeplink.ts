// Sprint 1 Punch-list — Wearable deep-link hand-off.
//
// This file is the SINGLE entry point for the "Connect Wearable" flow at
// the UI layer. It hands the user off to the OS-level Health configuration
// surface — Apple Health on iOS, Health Connect on Android, App-Prefs on
// older iOS builds, and a generic Settings fallback on web. The actual
// read of HealthKit / Health Connect data is intentionally OUT of scope
// for this sprint (it requires a native dev-client build); that work is
// scoped to a separate architectural sprint per product spec.
//
// The exposed helper is async + best-effort: every Linking.openURL call
// is wrapped in try/catch so a missing URL scheme cannot crash the screen.
// Each branch logs the *reason* via a Promise resolution so the caller can
// show a graceful fallback if everything fails.

import { Platform, Linking } from "react-native";

export type WearableLinkOutcome =
  | { kind: "opened"; target: "apple_health" | "app_prefs_ios" | "health_connect" | "android_settings" | "web_noop" }
  | { kind: "fallback_settings" }
  | { kind: "unsupported"; reason: string };

// Apple's deep link for the Health app (works on every iOS ≥ 13).
const APPLE_HEALTH_URL = "x-apple-health://";

// Pre-iOS-17 deep link to the Health prefs pane.
const APP_PREFS_HEALTH_URL = "App-Prefs:HEALTH";

// Android's Health Connect settings intent (works on Android 14+).
// Note: requires Health Connect app installed; we attempt this first then
// fall back to generic Linking.openSettings().
const HEALTH_CONNECT_INTENT =
  "intent:#Intent;action=android.health.connect.action.HEALTH_CONNECT_SETTINGS;end";

export async function openWearableSettings(): Promise<WearableLinkOutcome> {
  if (Platform.OS === "ios") {
    // Try Apple Health first; if not installed, fall through to App-Prefs.
    try {
      const canOpenHealth = await Linking.canOpenURL(APPLE_HEALTH_URL);
      if (canOpenHealth) {
        await Linking.openURL(APPLE_HEALTH_URL);
        return { kind: "opened", target: "apple_health" };
      }
    } catch {
      /* fall through */
    }
    try {
      const canOpenPrefs = await Linking.canOpenURL(APP_PREFS_HEALTH_URL);
      if (canOpenPrefs) {
        await Linking.openURL(APP_PREFS_HEALTH_URL);
        return { kind: "opened", target: "app_prefs_ios" };
      }
    } catch {
      /* fall through */
    }
    try {
      await Linking.openSettings();
      return { kind: "fallback_settings" };
    } catch {
      return { kind: "unsupported", reason: "iOS cannot open Health Settings" };
    }
  }

  if (Platform.OS === "android") {
    // Preferred: the Health Connect library's own opener. It resolves the
    // right screen on Android 14+ (system Settings) and on older phones (the
    // Health Connect app). canOpenURL() below usually reports false on
    // Android 11+ without a <queries> entry, which sent users to Solis's own
    // app settings instead of Health Connect.
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const HC = require("react-native-health-connect");
      if (HC && typeof HC.openHealthConnectSettings === "function") {
        HC.openHealthConnectSettings();
        return { kind: "opened", target: "health_connect" };
      }
    } catch {
      /* module missing (Expo Go / old build) -- fall through */
    }
    try {
      const canOpenHC = await Linking.canOpenURL(HEALTH_CONNECT_INTENT);
      if (canOpenHC) {
        await Linking.openURL(HEALTH_CONNECT_INTENT);
        return { kind: "opened", target: "health_connect" };
      }
    } catch {
      /* fall through */
    }
    try {
      await Linking.openSettings();
      return { kind: "opened", target: "android_settings" };
    } catch {
      return { kind: "unsupported", reason: "Android cannot open Health Connect settings" };
    }
  }

  // Web preview — nothing to deep-link into.
  return { kind: "opened", target: "web_noop" };
}
