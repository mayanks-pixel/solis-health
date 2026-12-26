/**
 * Refresh store entitlements once per launch for a signed-in user.
 *
 * Uses StoreKit 2 current entitlements (getAvailablePurchases), which never
 * shows a payment or Apple ID prompt, and re-verifies each one on the server
 * so the plan is current without opening the Subscription screen. Silent:
 * no alerts, failures only logged.
 */
import { useEffect, useRef } from "react";

import { useAuth } from "@/src/lib/auth-context";
import { iapEnvironment, restorePurchases } from "@/src/lib/iap";
import { emitPlanChanged } from "@/src/lib/plan-events";

export function useEntitlementRefresh(): void {
  const auth = useAuth();
  const doneFor = useRef<string | null>(null);

  useEffect(() => {
    if (auth.status !== "authenticated") return;
    const uid = auth.user.user_id;
    if (doneFor.current === uid || !iapEnvironment().available) return;
    doneFor.current = uid;
    void (async () => {
      try {
        const r = await restorePurchases({ silent: true });
        if (r.restored > 0) emitPlanChanged();
      } catch (e) {
        console.warn("[entitlements] launch refresh failed:", e);
      }
    })();
  }, [auth.status, auth.user]);
}
