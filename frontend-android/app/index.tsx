import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
} from "react-native";
import { useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";

import { api, getUserId, Profile } from "@/src/lib/api";
import { loadKeychainBaseline, loadOnboardingCache, saveKeychainBaseline } from "@/src/lib/onboarding-cache";
import { fetchMedicalContext } from "@/src/lib/medical-context";
import { useAuth } from "@/src/lib/auth-context";

const SPLASH_BG = "#F7F3E7"; // must match the native splash backgroundColor in app.json

/**
 * Launch screen: plain cream field (no image) while the first route is chosen.
 * Phase-Final — soft-opt-in gateway inserted BEFORE onboarding on first
 * launch. Once the gateway has been seen (either signed-in or explicit
 * "continue as guest"), we never route back to it automatically.
 */

const FADE_OUT_MS = 500;
const GATEWAY_SEEN_KEY = "solis.gateway_seen";

async function readGatewaySeen(): Promise<boolean> {
  if (Platform.OS === "web") {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem(GATEWAY_SEEN_KEY) === "1";
    } catch {
      return false;
    }
  }
  try {
    return (await SecureStore.getItemAsync(GATEWAY_SEEN_KEY)) === "1";
  } catch {
    return false;
  }
}

type Destination =
  | "/(tabs)"
  | "/onboarding"
  | "/(tabs)/insights"
  | "/gateway";

export default function Index() {
  const router = useRouter();
  const auth = useAuth();
  const splashOpacity = useRef(new Animated.Value(1)).current;
  const [destination, setDestination] = useState<Destination | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      // Wait for AuthContext to finish its own bootstrap before deciding.
      if (auth.status === "loading") return;

      const gatewaySeen = await readGatewaySeen();
      const isSignedIn = auth.status === "authenticated";

      // First-launch gateway — show the two-button identity screen unless
      // the user has already seen it (or is already signed in).
      if (!gatewaySeen && !isSignedIn) {
        if (mounted) setDestination("/gateway");
        return;
      }

      // Keychain copy of "onboarding done + baseline": survives app updates
      // and reinstalls, unlike the local data file.
      const uid = await getUserId().catch(() => "");
      const keychainBaseline = uid ? await loadKeychainBaseline(uid).catch(() => null) : null;
      // Users who onboarded before the local-first switch (27 Oct) have no
      // local profile and no Keychain copy yet, only the legacy
      // `solis.onboarding.v2` flag. Rebuild their baseline from it so an
      // app update never sends an existing user back through onboarding.
      const legacy = keychainBaseline ? null : await loadOnboardingCache().catch(() => null);
      const baseline = keychainBaseline ?? (legacy?.completed
        ? {
            uid,
            profile: {
              gateway_track: legacy.gateway_track,
              life_stage: legacy.gateway_track === "perimenopause" ? "perimenopause"
                : legacy.gateway_track === "post_menopause" ? "menopause"
                : legacy.gateway_track === "no_active_cycle" ? "no_periods"
                : "active_reproductive",
              longevity_mode: legacy.longevity_mode,
              vitality_focus: legacy.vitality_focus ?? [],
              routine_tracks: legacy.routine_tracks ?? [],
              sanctuary_terms_accepted: legacy.sanctuary_terms_accepted,
              transitional_mode: legacy.gateway_track === "no_active_cycle",
            } as Record<string, unknown>,
          }
        : null);
      try {
        let profile = await api.getProfile();
        if (!mounted) return;
        if (!profile.onboarded) {
          if (!baseline) {
            setDestination("/onboarding");
            return;
          }
          // Reinstalled (or local file unreadable): put her baseline back
          // instead of asking for it again.
          profile = await api.updateProfile({ ...profile, ...baseline.profile } as Partial<Profile>);
          if (!mounted) return;
        }
        // Keep the Keychain copy current (also backfills existing users).
        if (uid) void saveKeychainBaseline(uid, profile as unknown as Record<string, unknown>);
        try {
          const med = await fetchMedicalContext(true);
          if (!mounted) return;
          setDestination(med.atmospheric_mode ? "/(tabs)/insights" : "/(tabs)");
        } catch {
          setDestination("/(tabs)");
        }
      } catch {
        if (!mounted) return;
        // A failed or slow first load is not "never onboarded".
        setDestination(baseline ? "/(tabs)" : "/onboarding");
      }
    })();
    return () => {
      mounted = false;
    };
  }, [auth.status]);

  useEffect(() => {
    if (!destination) return;
    Animated.timing(splashOpacity, {
      toValue: 0,
      duration: FADE_OUT_MS,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      router.replace(destination);
    });
  }, [destination, router, splashOpacity]);

  return (
    <Animated.View
      style={[styles.wrap, { opacity: splashOpacity }]}
      testID="solis-splash"
    />
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: SPLASH_BG,
  },
});
