/**
 * app/subscription.tsx — Phase-Final unified paywall.
 *
 * Wiring:
 *   £4.99  Companion  — native IAP (StoreKit / Play Billing)
 *   £9.99  Resonance  — native IAP (unlocks 510-specialist matrix)
 *   £59.99 Sovereign  — PADLOCKED. "Coming Soon". Tapping is a no-op.
 *
 * The two lower tiers explicitly bypass Stripe. Tapping either fires
 * `requestSubscription(sku)` → native OS payment sheet with FaceID/TouchID
 * → `purchaseUpdatedListener` posts the receipt to `/api/iap/verify-*`
 * → backend validates with Apple/Google → we `finishTransaction` and
 * refresh subscription status. Premium state is BLOCKED until the
 * validated receipt lands in Mongo.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import ScreenChrome from "@/src/components/ScreenChrome";
import { Icon } from "@/src/components/SolisIcons";
import { colors, radius, softShadow } from "@/src/theme";
import { subscriptionApi, SubscriptionStatus } from "@/src/lib/subscription";
import { req } from "@/src/lib/api";
import {
  ALL_SKUS,
  COMPANION_SKUS,
  RESONANCE_SKUS,
  getSubscriptionProducts,
  iapEnvironment,
  initIAP,
  IapProduct,
  isUserCancelled,
  pickSku,
  registerPurchaseListeners,
  requestSubscription,
  restorePurchases,
  shutdownIAP,
} from "@/src/lib/iap";
import { useAuth } from "@/src/lib/auth-context";
import { useFocusEffect, useRouter } from "expo-router";
import { emitPlanChanged } from "@/src/lib/plan-events";
import {
  DAILY_PHOTO_LIMIT,
  DAILY_VOICE_NOTE_LIMIT,
  FAIR_USAGE_NOTE,
  VOICE_NOTE_MAX_SECONDS,
} from "@/src/lib/plan-limits";
import { useVaultCount } from "@/src/lib/vault-count";

interface IapStatus {
  subscription: null | {
    tier: string;
    product_id: string;
    status: string;
    provider: string;
    expires_at?: string;
  };
}

interface IapConfig {
  products: { product_id: string; tier: string; price_gbp: number }[];
  apple_configured: boolean;
  google_configured: boolean;
  sovereign_locked: boolean;
}

const FALLBACK_PRICE_BY_TIER: Record<string, string> = {
  companion: "£4.99 / month",
  resonance: "£9.99 / month",
};

const TIER_RANK: Record<string, number> = { sanctuary: 0, companion: 1, resonance: 2, sovereign: 3 };
const TIER_NAME: Record<string, string> = { companion: "Companion", resonance: "Resonance", sovereign: "Sovereign" };
const SKU_TIER: Record<string, string> = Object.fromEntries([
  ...COMPANION_SKUS.map((s) => [s, "companion"]),
  ...RESONANCE_SKUS.map((s) => [s, "resonance"]),
]);

/** Plain reason for a refused purchase, plus the server code for support. */
function purchaseFailureMessage(error: string): string {
  const code = (error.match(/"detail"\s*:\s*"([^"]+)"/) || [])[1] || error.slice(0, 120);
  let why = "Apple's confirmation for this purchase couldn't be checked.";
  if (code.includes("purchase_belongs_to_another_account")) {
    why = "This purchase belongs to a different SOLIS account. Sign in to that account to use it.";
  } else if (code.includes("unknown_apple_product") || code.includes("unknown_product")) {
    why = "This plan isn't recognised yet. Please update SOLIS and try again.";
  } else if (code.includes("revoked")) {
    why = "Apple reports this purchase was refunded or revoked.";
  } else if (/network|fetch|timeout/i.test(code)) {
    why = "SOLIS couldn't reach its server. Check your connection and try again.";
  }
  return `${why} If Apple charged you, your payment is safe: tap Restore Purchases to try again.\n\nCode: ${code}`;
}

export default function SubscriptionScreen() {
  const vaultCount = useVaultCount();
  const router = useRouter();
  const t = useT();
  const auth = useAuth();
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [iapConfig, setIapConfig] = useState<IapConfig | null>(null);
  const [iapStatus, setIapStatus] = useState<IapStatus | null>(null);
  const [products, setProducts] = useState<IapProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [purchasingSku, setPurchasingSku] = useState<string | null>(null);
  // True only while a purchase the user tapped is in flight.
  const userPurchaseRef = useRef(false);
  // Leaving the paywall clears any pending purchase state, so coming back
  // always shows clean, tappable plans.
  useFocusEffect(
    useCallback(() => () => setPurchasingSku(null), []),
  );
  const [restoring, setRestoring] = useState(false);

  const iapEnv = iapEnvironment();
  const [showRestored, setShowRestored] = useState(false);

  // One source of truth for "what plan am I on": an active verified store
  // subscription first, then the server's profile tier.
  const activeTier =
    (iapStatus?.subscription?.status === "active" ? iapStatus.subscription.tier : undefined) ??
    status?.tier.id ??
    "sanctuary";
  const activeRank = TIER_RANK[activeTier] ?? 0;

  const loadCore = useCallback(async () => {
    try {
      const [s, cfg] = await Promise.all([
        subscriptionApi.status(),
        req<IapConfig>("/iap/config"),
      ]);
      setStatus(s);
      setIapConfig(cfg);
    } catch (e) {
      console.warn("[subscription] core load failed:", e);
    }
    // Every session, guests included, has its own purchase status.
    try {
      const iap = await req<IapStatus>("/iap/status");
      setIapStatus(iap);
    } catch {
      setIapStatus(null);
    }
  }, [auth.status]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await loadCore();
      setLoading(false);
    })();
  }, [loadCore]);

  useEffect(() => {
    if (!iapEnv.available) return;
    let unsub: (() => void) | null = null;
    (async () => {
      const ok = await initIAP();
      if (!ok) return;
      const prods = await getSubscriptionProducts();
      setProducts(prods);
      unsub = registerPurchaseListeners(async (result) => {
        // Apple re-delivers unfinished transactions whenever the store
        // connects. Only a purchase the user started on this screen may raise
        // an alert; re-deliveries are verified quietly.
        const userStarted = userPurchaseRef.current;
        userPurchaseRef.current = false;
        setPurchasingSku(null);
        if (result.cancelled) return;
        if (result.verified) {
          await loadCore();
          emitPlanChanged();
          if (userStarted) Alert.alert("Subscription active", "Premium tier unlocked. Welcome to SOLIS.");
        } else if (result.error && userStarted) {
          Alert.alert("Purchase failed", purchaseFailureMessage(result.error));
        }
      });
    })();
    return () => {
      unsub?.();
      void shutdownIAP();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iapEnv.available]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadCore();
    if (iapEnv.available) {
      const prods = await getSubscriptionProducts();
      setProducts(prods);
    }
    setRefreshing(false);
  }, [loadCore, iapEnv.available]);

  const handlePurchase = useCallback(
    async (sku: string) => {
      // Any session can buy, guests included; signed-in accounts tag the
      // purchase with their account token.
      const token = auth.status === "authenticated" ? auth.user.app_account_token : undefined;
      // Already on this plan or a higher one: no second, overlapping charge.
      if ((TIER_RANK[SKU_TIER[sku]] ?? 0) <= activeRank) {
        Alert.alert(
          "Already included",
          "Your current plan already includes everything in this tier. To change plans, use Manage subscription in your App Store or Google Play settings.",
        );
        return;
      }
      if (!iapEnv.available) {
        Alert.alert(
          "Native purchase unavailable",
          Platform.OS === "web"
            ? "In-app purchases are only available in the native mobile app."
            : iapEnv.reason === "not_configured"
              ? "Google Play billing isn't set up in this build yet (RevenueCat key missing)."
              : "This purchase needs the installed app from Google Play (or a development build). It isn't available in Expo Go.",
        );
        return;
      }
      // Pre-flight — confirm the SKU actually came back from
      // `getSubscriptions()` before we ask the native module to launch a
      // payment sheet against it. If products are empty or the SKU is
      // missing, App Store Connect / Play Console hasn't finished
      // propagating (or the product isn't approved in the current
      // Sandbox tester's region), so we surface a helpful alert instead
      // of a cryptic native crash.
      if (products.length === 0) {
        Alert.alert(
          "Subscription unavailable",
          "We couldn't load the current subscription products from the App Store. Please pull-to-refresh and try again in a moment.",
        );
        return;
      }
      if (!products.some((p) => p.productId === sku)) {
        Alert.alert(
          "This tier isn't available yet",
          "The store is still propagating this subscription for your account. Please check back in a few minutes, and pull-to-refresh the paywall.",
        );
        return;
      }
      setPurchasingSku(sku);
      userPurchaseRef.current = true;
      try {
        await requestSubscription(sku, token);
      } catch (e) {
        userPurchaseRef.current = false;
        setPurchasingSku(null);
        if (isUserCancelled(e)) return;
        Alert.alert(
          "Purchase failed",
          e instanceof Error ? e.message : "Could not open the payment sheet.",
        );
      }
    },
    [auth.status, iapEnv.available, products, activeRank, auth.user],
  );

  const handleRestore = useCallback(async () => {
    // Restore only once the signed-in account is back from the Keychain;
    // earlier, the store receipt would be checked against no account.
    if (!iapEnv.available || auth.status === "loading") return;
    setRestoring(true);
    try {
      const r = await restorePurchases();
      await loadCore();
      if (r.restored > 0) {
        emitPlanChanged();
        setShowRestored(true);
      } else if (r.ownedElsewhere > 0) {
        Alert.alert(
          auth.status === "authenticated" ? "Linked to another account" : "Sign in to restore",
          auth.status === "authenticated"
            ? "This subscription was bought while signed in to a different Solis account. Sign in to that account to use it."
            : "This subscription belongs to your Solis account. Sign in with the same Apple ID or email you used to buy it, then tap Restore again.",
        );
      } else {
        Alert.alert("Nothing to restore", "No prior subscriptions were found for this account.");
      }
    } catch {
      Alert.alert("Restore failed", "We couldn't reach the store to restore your purchases. Please try again.");
    } finally {
      setRestoring(false);
    }
  }, [iapEnv.available, loadCore, auth.status]);

  if (loading) {
    return (
      <ScreenChrome title={t("sub.title")}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </ScreenChrome>
    );
  }


  const sku499 = pickSku(products, COMPANION_SKUS);
  const sku999 = pickSku(products, RESONANCE_SKUS);
  const tierCards = [
    {
      sku: sku499,
      tierId: "companion",
      name: "Companion",
      // Always shown in GBP (£), whatever storefront the device reports.
      price: FALLBACK_PRICE_BY_TIER.companion,
      tagline: "Native voice + 5-year Health history",
      description:
        Platform.OS === "android"
          ? "60 minutes / month of Native Voice, 5-year Health Connect history import and Core Vault Science. Billed monthly."
          : "60 minutes / month of Native Voice, 5-year Apple Health (HealthKit) history import and Core Vault Science. Billed monthly.",
      locked: false,
    },
    {
      sku: sku999,
      tierId: "resonance",
      name: "Resonance",
      price: FALLBACK_PRICE_BY_TIER.resonance,
      tagline: `${vaultCount}-specialist Vault matrix`,
      description:
        `120 minutes / month of Native Voice, Label Scanner, Chat Camera (up to ${DAILY_PHOTO_LIMIT} chat photo uploads per day), Voice Note Logging (up to ${DAILY_VOICE_NOTE_LIMIT} notes per day, ${VOICE_NOTE_MAX_SECONDS} seconds max each, under our Fair Usage Policy) and the full ${vaultCount}-Specialist Vault Matrix. Billed monthly.`,
      locked: false,
    },
    {
      sku: null,
      tierId: "sovereign",
      name: "Sovereign",
      price: "£59.99 / month",
      tagline: "ElevenLabs metered voice",
      description:
        "Reserved for ElevenLabs metered streaming voice. Coming soon — the metered billing plumbing is still finalizing.",
      locked: true,
    },
  ] as const;
  // Sovereign stays configured but hidden until reactivated — flip to true to show it again.
  const SHOW_SOVEREIGN_TIER = false;
  const visibleTierCards = tierCards.filter((tier) => SHOW_SOVEREIGN_TIER || tier.tierId !== "sovereign");

  return (
    <ScreenChrome title={t("sub.title")}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primaryDeep} />
        }
      >
        <View style={styles.hero}>
          <View style={styles.crownWrap}>
            <Icon.Crown size={28} color={colors.primaryDeep} />
          </View>
          <Text style={styles.title}>{t("sub.title")}</Text>
          <Text style={styles.subtitle}>
            {t("sub.subtitle")}
          </Text>
        </View>

        {showRestored ? (
          <View style={styles.restoredCard} testID="restore-banner" accessibilityRole="alert">
            <Icon.Crown size={18} color={colors.primaryDeep} />
            <Text style={styles.restoredText}>
              {TIER_NAME[activeTier]
                ? `Purchases restored. Your ${TIER_NAME[activeTier]} plan is active.`
                : "Purchases restored."}
            </Text>
            <Pressable
              onPress={() => setShowRestored(false)}
              hitSlop={14}
              accessibilityLabel="Dismiss"
              testID="restore-banner-dismiss"
            >
              <Icon.Close size={16} color={colors.primaryDeep} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.freeNote} testID="sub-free-tier-note">
          <Text style={styles.freeNoteText}>
            Free · Sanctuary Taster: 10 minutes / month of Native Voice and core Vault science summaries.
          </Text>
          <Text style={styles.freeNoteText}>{FAIR_USAGE_NOTE}</Text>
        </View>

        {visibleTierCards.map((tier) => {
          const isCurrent = tier.tierId === activeTier;
          const isLocked = tier.locked;
          // A lower tier is already covered by the active higher plan.
          const isIncluded = !isCurrent && !isLocked && (TIER_RANK[tier.tierId] ?? 0) < activeRank;
          const isPurchasing = tier.sku !== null && purchasingSku === tier.sku;
          return (
            <View
              key={tier.tierId}
              style={[
                styles.tierCard,
                isCurrent && styles.tierCardActive,
                isLocked && styles.tierCardLocked,
              ]}
              testID={`tier-card-${tier.tierId}`}
            >
              <View style={styles.tierHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.tierName}>
                    {tier.name}
                    {isLocked ? <Text style={styles.lockChip}>  ·  🔒 {t("sub.comingSoon")}</Text> : null}
                  </Text>
                  <Text style={styles.tierTagline}>{tier.tagline}</Text>
                </View>
                <Text style={styles.tierPrice}>{tier.price}</Text>
              </View>
              <Text style={styles.tierDescription}>{tier.description}</Text>
              <Pressable
                disabled={isCurrent || isIncluded || isLocked || isPurchasing || !!purchasingSku}
                onPress={() => tier.sku && handlePurchase(tier.sku)}
                style={({ pressed }) => [
                  styles.cta,
                  (isCurrent || isIncluded) && styles.ctaCurrent,
                  isLocked && styles.ctaLocked,
                  pressed && !isLocked && !isCurrent && !isIncluded && { opacity: 0.85 },
                ]}
                testID={`tier-cta-${tier.tierId}`}
              >
                {isPurchasing ? (
                  <ActivityIndicator color={colors.surface} />
                ) : (
                  <Text
                    style={[
                      styles.ctaLabel,
                      (isCurrent || isIncluded) && styles.ctaLabelCurrent,
                      isLocked && styles.ctaLabelLocked,
                    ]}
                  >
                    {isCurrent
                      ? "Current plan"
                      : isIncluded
                        ? "Included in your plan"
                        : isLocked
                        ? "Locked"
                        : Platform.OS === "ios"
                          ? "Subscribe with Apple Pay"
                          : Platform.OS === "android"
                            ? "Subscribe with Google Pay"
                            : "Subscribe (mobile only)"}
                  </Text>
                )}
              </Pressable>
            </View>
          );
        })}

        {/* Shown whenever the store is reachable, signed in or not: App Review
            (Guideline 3.1.1) expects Restore next to the subscribe buttons,
            and reviewers usually arrive signed out. Restore works in every
            session, guests included. */}
        {iapEnv.available ? (
          <Pressable
            testID="restore-purchases"
            onPress={handleRestore}
            style={({ pressed }) => [styles.restoreBtn, pressed && { opacity: 0.85 }]}
            disabled={restoring || auth.status === "loading"}
          >
            {restoring ? (
              <ActivityIndicator color={colors.primaryDeep} />
            ) : (
              <Text style={styles.restoreLabel}>{t("sub.restore")}</Text>
            )}
          </Pressable>
        ) : null}

        {!iapEnv.available ? (
          <View style={styles.previewNote} testID="iap-preview-notice">
            <Text style={styles.previewText}>
              {Platform.OS === "web"
                ? t("sub.webOnly")
                : iapEnv.reason === "not_configured"
                  ? "Google Play billing isn't set up in this build yet (EXPO_PUBLIC_REVENUECAT_ANDROID_KEY missing)."
                  : "In-app purchases need the installed app from Google Play (or a development build); they don't run in Expo Go."}
            </Text>
          </View>
        ) : null}

        {/* App Review 3.1.2: subscription terms plus working Terms of Use
            (EULA) and Privacy Policy links beside the purchase buttons. */}
        <View style={styles.legalBox} testID="sub-legal">
          <Text style={styles.legalText}>
            {Platform.OS === "android"
              ? "Subscriptions renew monthly at the price shown until cancelled. Payment is charged to your Google Play account. Manage or cancel anytime in Google Play › Subscriptions."
              : "Subscriptions renew monthly at the price shown unless cancelled at least 24 hours before the end of the current period. Payment is charged to your Apple ID at confirmation. Manage or cancel anytime in your Apple ID settings."}
          </Text>
          <View style={styles.legalLinks}>
            <Pressable testID="sub-link-terms" accessibilityRole="link" onPress={() => router.push("/legal")} style={styles.legalLink}>
              <Text style={styles.legalLinkText}>Terms of Service</Text>
            </Pressable>
            <Text style={styles.legalDot}>·</Text>
            <Pressable testID="sub-link-privacy" accessibilityRole="link" onPress={() => router.push("/legal")} style={styles.legalLink}>
              <Text style={styles.legalLinkText}>Privacy Policy</Text>
            </Pressable>
            {Platform.OS !== "android" ? (
              <>
                <Text style={styles.legalDot}>·</Text>
                <Pressable
                  testID="sub-link-eula"
                  accessibilityRole="link"
                  onPress={() => Linking.openURL("https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")}
                  style={styles.legalLink}
                >
                  <Text style={styles.legalLinkText}>Terms of Use (EULA)</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>

        {iapConfig ? (
          <Text style={styles.footnote}>
            Apple {iapConfig.apple_configured ? "✓" : "○"} · Google {iapConfig.google_configured ? "✓" : "○"}
            {SHOW_SOVEREIGN_TIER ? ` · Sovereign lock ${iapConfig.sovereign_locked ? "🔒" : "○"}` : ""}
          </Text>
        ) : null}
      </ScrollView>
    </ScreenChrome>
  );
}

export const _TIER_SKUS_FOR_TESTS = ALL_SKUS;

const styles = StyleSheet.create({
  freeNote: { marginBottom: 14, gap: 4 },
  freeNoteText: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  container: { paddingHorizontal: 20, paddingTop: 80, paddingBottom: 40 },
  hero: { alignItems: "center", marginBottom: 20 },
  crownWrap: {
    width: 56, height: 56, borderRadius: radius.pill,
    backgroundColor: colors.surfaceWarm,
    alignItems: "center", justifyContent: "center", marginBottom: 12,
    borderWidth: 1, borderColor: colors.borderStrong,
  },
  title: { fontSize: 26, fontWeight: "600", color: colors.textPrimary },
  subtitle: {
    fontSize: 13, color: colors.textMuted, textAlign: "center",
    marginTop: 6, lineHeight: 20, maxWidth: 340,
  },
  warningCard: {
    padding: 14, borderRadius: radius.md,
    backgroundColor: "rgba(212,175,55,0.10)",
    borderWidth: 1, borderColor: colors.borderStrong, marginBottom: 14,
  },
  warningText: { color: colors.primaryDeep, fontSize: 12.5, lineHeight: 18 },
  restoredCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
    marginBottom: 14,
  },
  restoredText: { flex: 1, color: colors.primaryDeep, fontSize: 13, fontWeight: "600", lineHeight: 18 },
  tierCard: {
    backgroundColor: colors.surface, borderRadius: radius.lg,
    padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: colors.border,
    ...softShadow({ opacity: 0.05 }),
  },
  tierCardActive: { borderColor: colors.primary, borderWidth: 2 },
  tierCardLocked: { backgroundColor: colors.surfaceWarm, opacity: 0.92 },
  tierHeader: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "baseline", gap: 8,
  },
  tierName: { fontSize: 17, fontWeight: "700", color: colors.textPrimary },
  lockChip: {
    fontSize: 11, fontWeight: "600",
    color: colors.textFaint, letterSpacing: 0.3,
  },
  tierTagline: { fontSize: 12.5, color: colors.textMuted, marginTop: 2, fontStyle: "italic" },
  tierPrice: { fontSize: 14, fontWeight: "700", color: colors.primaryDeep },
  tierDescription: { fontSize: 12.5, color: colors.textMuted, marginTop: 8, lineHeight: 18 },
  cta: {
    marginTop: 12, backgroundColor: colors.primary,
    paddingVertical: 12, borderRadius: radius.pill,
    alignItems: "center", minHeight: 44, justifyContent: "center",
  },
  ctaCurrent: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border },
  ctaLocked: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  ctaLabel: {
    color: colors.surface, fontWeight: "700", fontSize: 13,
    letterSpacing: 1, textTransform: "uppercase",
  },
  ctaLabelCurrent: { color: colors.textMuted },
  ctaLabelLocked: { color: colors.textFaint },
  restoreBtn: {
    marginTop: 8, paddingVertical: 12, borderRadius: radius.pill,
    alignItems: "center", backgroundColor: colors.surfaceWarm,
    borderWidth: 1, borderColor: colors.borderStrong,
    minHeight: 44, justifyContent: "center",
  },
  restoreLabel: { color: colors.primaryDeep, fontWeight: "700", fontSize: 12.5, letterSpacing: 0.8 },
  previewNote: {
    marginTop: 10, padding: 12, borderRadius: radius.md,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  previewText: { color: colors.textMuted, fontSize: 11.5, lineHeight: 17, fontStyle: "italic" },
  legalBox: { marginTop: 14, gap: 6 },
  legalText: { fontSize: 11, color: colors.textMuted, lineHeight: 16, textAlign: "center" },
  legalLinks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center" },
  legalLink: { minHeight: 44, justifyContent: "center", paddingHorizontal: 6 },
  legalLinkText: { fontSize: 12, color: colors.primaryDeep, fontWeight: "600", textDecorationLine: "underline" },
  legalDot: { color: colors.textFaint, fontSize: 12 },
  footnote: {
    marginTop: 10, fontSize: 10, color: colors.textFaint,
    letterSpacing: 1.2, textAlign: "center", textTransform: "uppercase",
  },
});
