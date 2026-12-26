/**
 * app/gateway.tsx — identity gateway.
 *
 * The landing screen before the baseline onboarding: sign in or create an
 * account with email + password (backend-v2), or continue as a guest. A guest
 * can create an account later from Settings; creating it keeps the same
 * account, so nothing logged as a guest is lost.
 *
 * After a successful sign-in this screen moves on to /onboarding, which
 * skips ahead when the profile is already onboarded.
 */
import React, { useEffect } from "react";
import { useT } from "@/src/lib/i18n";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";

import { colors } from "@/src/theme";
import EmailAuthForm from "@/src/components/EmailAuthForm";
import { useAuth } from "@/src/lib/auth-context";
import { SolisBrandMark } from "@/src/components/SolisBrandMark";
import ScreenChrome from "@/src/components/ScreenChrome";

const GATEWAY_SEEN_KEY = "solis.gateway_seen";

async function markGatewaySeen() {
  if (Platform.OS === "web") {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(GATEWAY_SEEN_KEY, "1");
    } catch { /* ignore */ }
    return;
  }
  try {
    await SecureStore.setItemAsync(GATEWAY_SEEN_KEY, "1");
  } catch { /* ignore */ }
}

export default function GatewayScreen() {
  const t = useT();
  const router = useRouter();
  const auth = useAuth();
  // Once auth flips to authenticated (sign in or create account), mark seen
  // and move on.
  useEffect(() => {
    if (auth.status !== "authenticated") return;
    (async () => {
      await markGatewaySeen();
      router.replace("/onboarding");
    })();
  }, [auth.status, router]);

  const skipToGuest = async () => {
    // Soft opt-in — user can bind an identity later from Settings.
    await markGatewaySeen();
    router.replace("/onboarding");
  };

  const insets = useSafeAreaInsets();

  return (
    <ScreenChrome>
      <KeyboardAwareScrollView
        style={{ flex: 1, backgroundColor: colors.bg }}
        contentContainerStyle={[styles.gatewayBody, { paddingBottom: Math.max(insets.bottom + 12, 24) }]}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        <View style={styles.hero}>
          <SolisBrandMark size={140} />
          <Text style={styles.title}>Solis Cycle Sanctuary</Text>
          <Text style={styles.lede}>{t("gw.lede")}</Text>
        </View>

        <View style={styles.ctaColumn}>
          <EmailAuthForm testID="gateway-auth" />

          <TouchableOpacity
            testID="gateway-guest"
            onPress={skipToGuest}
            activeOpacity={0.6}
            style={styles.guestLink}
          >
            <Text style={styles.guestText}>{t("gw.guest")}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.privacy}>{t("gw.privacy")}</Text>
      </KeyboardAwareScrollView>
    </ScreenChrome>
  );
}

const styles = StyleSheet.create({
  gatewayBody: {
    flexGrow: 1,
    backgroundColor: colors.bg,
    justifyContent: "space-between",
    paddingHorizontal: 24,
    // Extra top padding so the SOLIS mark sits below the floating back button
    // + hamburger without visual collision.
    paddingTop: 88,
  },
  hero: {
    alignItems: "center",
    marginTop: 8,
  },
  title: {
    fontSize: 26,
    fontWeight: "300",
    letterSpacing: 2,
    textAlign: "center",
    color: colors.textPrimary,
    marginTop: 12,
  },
  lede: {
    marginTop: 14,
    textAlign: "center",
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 21,
    maxWidth: 320,
    fontWeight: "300",
  },
  ctaColumn: {
    gap: 12,
    marginTop: 24,
  },
  guestLink: {
    alignSelf: "center",
    minHeight: 44,
    justifyContent: "center",
    marginTop: 2,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  guestText: {
    color: colors.textMuted,
    fontSize: 12.5,
    letterSpacing: 0.3,
  },
  privacy: {
    color: colors.textFaint,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 8,
    paddingHorizontal: 8,
  },
});
