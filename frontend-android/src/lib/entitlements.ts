/**
 * Resonance (£9.99) feature gate for Label Scanner, Voice Note Logging and
 * Chat Camera Uploads. The server enforces the same rule (402
 * resonance_required); this hook only decides whether to show the upgrade
 * prompt instead of starting the feature.
 */
import { useEffect, useState } from "react";
import { Alert, Platform } from "react-native";
import { router } from "expo-router";
import { vaultCountText } from "@/src/lib/vault-count";

import { subscriptionApi } from "@/src/lib/subscription";
import { onPlanChanged } from "@/src/lib/plan-events";

const FEATURE_TIERS = new Set(["resonance", "sovereign"]);

export function useResonanceAccess(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      subscriptionApi
        .status()
        .then((s) => alive && setOk(FEATURE_TIERS.has(s.tier.id)))
        .catch(() => alive && setOk(false));
    load();
    const off = onPlanChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return ok;
}

export function promptResonanceUpgrade(feature: string): void {
  // Alert buttons do nothing on web; go straight to the plans there.
  if (Platform.OS === "web") {
    router.push("/subscription");
    return;
  }
  Alert.alert(
    "Part of Resonance",
    `${feature} is included with Resonance (£9.99/month), along with 120 minutes of native voice and the full ${vaultCountText()}-specialist Vault.`,
    [
      { text: "Not now", style: "cancel" },
      { text: "See plans", onPress: () => router.push("/subscription") },
    ],
  );
}
