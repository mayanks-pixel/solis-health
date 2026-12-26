import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { AppState, LogBox, View } from "react-native";

import { useIconFonts } from "@/src/hooks/use-icon-fonts";
import { colors } from "@/src/theme";
import { DrawerProvider } from "@/src/components/DrawerContext";
import AppDrawer from "@/src/components/AppDrawer";
import { SoftPaywallProvider, useSoftPaywall } from "@/src/components/SoftPaywallContext";
import SoftPaywallSheet from "@/src/components/SoftPaywallSheet";
import OverageChoiceSheet, { OverageChoiceProvider } from "@/src/components/OverageChoiceSheet";
import { onTtsStatus } from "@/src/lib/tts-metering";
import { runAutoBackupIfDue } from "@/src/lib/backup";
import { AuthProvider } from "@/src/lib/auth-context";
import NameConflictModal from "@/src/components/NameConflictModal";
import { I18nProvider } from "@/src/lib/i18n";

// Phase 14d-Final Sprint C/D · Build-freeze cleanup.
// The remaining `props.pointerEvents` deprecation traces to upstream
// @react-navigation/elements + @react-navigation/bottom-tabs internals,
// which Expo SDK 54 has not yet rolled into a patched release.  We silence
// THIS exact message (and no other warnings) so the production console
// runs 100% clean.  Once an upstream patch ships, this filter can lift.
LogBox.ignoreLogs(["props.pointerEvents is deprecated. Use style.pointerEvents"]);
// LogBox is a native-runtime construct; on web we additionally intercept
// console.warn so the deprecation doesn't surface in the browser console.
if (typeof console !== "undefined" && typeof console.warn === "function") {
  const originalWarn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === "string" && first.includes("props.pointerEvents is deprecated")) {
      return;
    }
    originalWarn(...(args as []));
  };
}

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useIconFonts();

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <AuthProvider>
          <I18nProvider>
          <DrawerProvider>
            <SoftPaywallProvider>
              <OverageChoiceProvider>
                <SoftPaywallBridge />
                <AutoBackupBridge />
                <View style={{ flex: 1, backgroundColor: colors.bg }}>
                  <StatusBar style="dark" />
                  <Stack
                    screenOptions={{
                      headerShown: false,
                      contentStyle: { backgroundColor: colors.bg },
                      animation: "fade",
                    }}
                  >
                    <Stack.Screen name="index" />
                    <Stack.Screen name="gateway" options={{ animation: "fade" }} />
                    <Stack.Screen name="onboarding" />
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen
                      name="log"
                      options={{ presentation: "modal", animation: "slide_from_bottom" }}
                    />
                    <Stack.Screen
                      name="vault/protocol/[id]"
                      options={{ presentation: "modal", animation: "slide_from_bottom" }}
                    />
                    <Stack.Screen
                      name="scan"
                      options={{ presentation: "modal", animation: "slide_from_bottom" }}
                    />
                    {/* Sprint B drawer destinations */}
                    <Stack.Screen name="subscription" options={{ animation: "slide_from_right" }} />
                    <Stack.Screen name="settings" options={{ animation: "slide_from_right" }} />
                    <Stack.Screen name="sign-in" options={{ animation: "slide_from_right" }} />
                    <Stack.Screen name="about" options={{ animation: "slide_from_right" }} />
                    <Stack.Screen name="help" options={{ animation: "slide_from_right" }} />
                  </Stack>
                  <AppDrawer />
                  {/* Sprint C.5 soft-paywall bottom sheet \u2014 globally available. */}
                  <SoftPaywallSheet />
                  {/* Sprint D overage choice sheet \u2014 Sovereign tier only. */}
                  <OverageChoiceSheet />
                  {/* One-time display-name choice when devices disagree. */}
                  <NameConflictModal />
                </View>
              </OverageChoiceProvider>
            </SoftPaywallProvider>
          </DrawerProvider>
          </I18nProvider>
          </AuthProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Sprint C.5 \u2014 wires the global `onTtsStatus` event registry into the
 * <SoftPaywallProvider> so any TTS playback anywhere in the app can trigger
 * the upgrade sheet without re-rendering siblings.  Mounted inside the
 * provider so the hook resolves correctly.
 */
/** Daily automatic Encrypted Snapshot: on launch and on each return to the app. */
function AutoBackupBridge() {
  useEffect(() => {
    void runAutoBackupIfDue().catch(() => undefined);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void runAutoBackupIfDue().catch(() => undefined);
    });
    return () => sub.remove();
  }, []);
  return null;
}

function SoftPaywallBridge() {
  const { triggerFromStatus } = useSoftPaywall();
  useEffect(() => {
    return onTtsStatus((status) => triggerFromStatus(status));
  }, [triggerFromStatus]);
  return null;
}
