/**
 * iap.ts — Google Play subscriptions through RevenueCat (react-native-purchases).
 *
 * Flow:
 *   1. `initIAP()`                 — configure RevenueCat with this phone's v2
 *                                    account id as the app user id.
 *   2. `getSubscriptionProducts()` — localized prices for the SKUs.
 *   3. `requestSubscription(sku)`  — Play payment sheet; RevenueCat validates
 *                                    the purchase with Google.
 *   4. POST /v2/billing/refresh     — v2 reads the subscriber from RevenueCat
 *                                    and saves the plan (the webhook does the
 *                                    same on its own a moment later).
 *   5. `restorePurchases()`        — RevenueCat restore, then refresh.
 *
 * The exports keep the names the subscription screen already uses.
 *
 * Needs EXPO_PUBLIC_REVENUECAT_ANDROID_KEY (RevenueCat public SDK key, "goog_...")
 * and a dev/production build: RevenueCat is a native module.
 */
import { Platform } from "react-native";

import { V2, authHeaders, ensureSession } from "@/src/lib/api";

const RC_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;

// ── Product IDs (Play Console subscription ids; v2 PRODUCT_TO_TIER) ---------
export const SKU_TIER_499 = "solis_companion_499";
export const SKU_TIER_999 = "solis_resonance_999";
export const LEGACY_SKU_TIER_499 = "SOLIS_TIER_499_MONTHLY";
export const LEGACY_SKU_TIER_999 = "SOLIS_TIER_999_MONTHLY";
export const COMPANION_SKUS = [SKU_TIER_499, LEGACY_SKU_TIER_499];
export const RESONANCE_SKUS = [SKU_TIER_999, LEGACY_SKU_TIER_999];
export const ALL_SKUS: string[] = [...COMPANION_SKUS, ...RESONANCE_SKUS];

/** The SKU to sell for a tier: the first candidate the store actually returned. */
export function pickSku(products: IapProduct[], candidates: string[]): string {
  return candidates.find((c) => products.some((p) => p.productId === c)) ?? candidates[0];
}

export interface IapProduct {
  productId: string;
  localizedPrice: string;
  title?: string;
  description?: string;
  currency?: string;
}

export type IapNotAvailableReason =
  | "web_preview"
  | "expo_go_or_dev_client_unlinked"
  | "not_configured"
  | "user_cancelled"
  | "network_error"
  | "backend_rejected";

export interface IapEnvironment {
  available: boolean;
  reason?: IapNotAvailableReason;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RC = any;
let _rc: RC | null | undefined;
let _configured = false;
let _appUserId: string | null = null;
// RevenueCat StoreProduct per Play subscription id (identifier is "<sku>:<base plan>").
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const _storeProducts = new Map<string, any>();

function rc(): RC | null {
  if (_rc !== undefined) return _rc;
  if (Platform.OS === "web") return (_rc = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-purchases");
    _rc = mod?.default ?? mod;
    if (!_rc?.configure) _rc = null;
  } catch (e) {
    console.warn("[iap] react-native-purchases not linked:", e);
    _rc = null;
  }
  return _rc;
}

export function iapEnvironment(): IapEnvironment {
  if (Platform.OS === "web") return { available: false, reason: "web_preview" };
  if (!RC_KEY) return { available: false, reason: "not_configured" };
  if (!rc()) return { available: false, reason: "expo_go_or_dev_client_unlinked" };
  return { available: true };
}

/** Configure RevenueCat for the current v2 account (re-logs in if it changed). */
export async function initIAP(): Promise<boolean> {
  const P = rc();
  if (!P || !RC_KEY) return false;
  try {
    const session = await ensureSession();
    if (!_configured) {
      P.configure({ apiKey: RC_KEY, appUserID: session.account_id });
      _configured = true;
      _appUserId = session.account_id;
    } else if (_appUserId !== session.account_id) {
      await P.logIn(session.account_id);
      _appUserId = session.account_id;
    }
    return true;
  } catch (e) {
    console.warn("[iap] RevenueCat setup failed:", e);
    return false;
  }
}

function baseSku(identifier: string): string {
  return String(identifier || "").split(":")[0];
}

export async function getSubscriptionProducts(): Promise<IapProduct[]> {
  const P = rc();
  if (!P || !(await initIAP())) return [];
  try {
    const list = await P.getProducts(ALL_SKUS, P.PRODUCT_CATEGORY?.SUBSCRIPTION ?? "SUBSCRIPTION");
    _storeProducts.clear();
    const out: IapProduct[] = [];
    for (const p of list || []) {
      const sku = baseSku(p.identifier);
      if (!ALL_SKUS.includes(sku) || _storeProducts.has(sku)) continue;
      _storeProducts.set(sku, p);
      out.push({
        productId: sku,
        localizedPrice: p.priceString,
        title: p.title,
        description: p.description,
        currency: p.currencyCode,
      });
    }
    return out;
  } catch (e) {
    console.warn("[iap] getProducts failed:", e);
    return [];
  }
}

export function isUserCancelled(err: unknown): boolean {
  const e = err as { userCancelled?: unknown; code?: unknown; message?: unknown } | null;
  if (e?.userCancelled === true) return true;
  const text = `${String(e?.code ?? "")} ${String(e?.message ?? (typeof err === "string" ? err : ""))}`;
  return /PURCHASE_CANCELLED|user[-_ ]?cancel+ed|userCancelled/i.test(text);
}

/** Ask v2 to read this account's subscriptions from RevenueCat now. */
async function refreshPlan(): Promise<{ tier: string } | null> {
  const res = await fetch(`${V2}/billing/refresh`, { method: "POST", headers: await authHeaders() });
  const txt = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`API ${res.status}: ${txt.slice(0, 300)}`);
  return txt ? JSON.parse(txt) : null;
}

interface PurchaseUpdateHandler {
  (result: {
    productId: string;
    verified: boolean;
    error?: string;
    /** User closed / cancelled the Google payment sheet. */
    cancelled?: boolean;
  }): void | Promise<void>;
}

let _handler: PurchaseUpdateHandler | null = null;

/** The screen's purchase callback; `requestSubscription` reports through it. */
export function registerPurchaseListeners(handler: PurchaseUpdateHandler) {
  _handler = handler;
  return () => {
    if (_handler === handler) _handler = null;
  };
}

export async function requestSubscription(sku: string, _appAccountToken?: string): Promise<void> {
  const P = rc();
  if (!P) throw new Error("In-app purchases aren't available in this build.");
  if (!(await initIAP())) throw new Error("Couldn't connect to Google Play. Try again in a moment.");
  if (!_storeProducts.has(sku)) await getSubscriptionProducts();
  const product = _storeProducts.get(sku);
  if (!product) throw new Error("This plan isn't available from Google Play yet.");
  let purchased = false;
  try {
    await P.purchaseStoreProduct(product);
    purchased = true;
  } catch (e) {
    if (isUserCancelled(e)) {
      await _handler?.({ productId: sku, verified: false, cancelled: true });
      return;
    }
    throw e;
  }
  if (!purchased) return;
  try {
    await refreshPlan();
    await _handler?.({ productId: sku, verified: true });
  } catch (e) {
    // Paid, but v2 couldn't confirm yet; the RevenueCat webhook will.
    await _handler?.({ productId: sku, verified: false, error: e instanceof Error ? e.message : String(e) });
  }
}

export interface RestoreResult {
  restored: number;
  /** Purchases tied to another account (RevenueCat transfers them by default). */
  ownedElsewhere: number;
}

/** RevenueCat restore (never shows a payment sheet), then refresh the plan on v2. */
export async function restorePurchases(_opts?: { silent?: boolean }): Promise<RestoreResult> {
  const result: RestoreResult = { restored: 0, ownedElsewhere: 0 };
  const P = rc();
  if (!P || !(await initIAP())) return result;
  const info = await P.restorePurchases();
  const active = Object.keys(info?.entitlements?.active ?? {}).length
    || (info?.activeSubscriptions ?? []).filter((s: string) => ALL_SKUS.includes(baseSku(s))).length;
  try {
    await refreshPlan();
  } catch (e) {
    console.warn("[iap] billing refresh failed:", e);
  }
  result.restored = active;
  return result;
}

export async function shutdownIAP(): Promise<void> {
  _handler = null;
}
