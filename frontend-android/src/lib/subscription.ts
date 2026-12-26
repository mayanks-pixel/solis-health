/**
 * Sprint C — Subscription / TTS-usage API client.
 *
 * Thin typed wrapper around the new backend endpoints:
 *   GET  /api/subscription/tiers
 *   GET  /api/subscription/status
 *   POST /api/subscription/select
 *   POST /api/usage/tts
 *   GET  /api/logs/{date}/transcript
 *   POST /api/logs/transcript
 *
 * All calls go through api.ts `req` (v2 routes in v2-routes.ts).
 * implemented by reusing the existing `req` helper exposed via the
 * `api.subscription*` shape would couple this module to api.ts, so instead
 * we duplicate the tiny fetch + uid plumbing here.
 */
import { getUserId, req } from "@/src/lib/api";

export type SubscriptionTierId =
  | "sanctuary"
  | "companion"
  | "resonance"
  | "sovereign";

export interface TierMeta {
  id: SubscriptionTierId;
  tier_index: number;
  name: string;
  tagline: string;
  price_gbp_monthly: number;
  native_tts_minutes_monthly: number | null;
  soft_paywall_seconds: number | null;
  elevenlabs_minutes_monthly: number;
  stripe_metered_overage: boolean;
  description: string;
}

export interface TtsUsageBlock {
  tier_id: SubscriptionTierId;
  tier_name: string;
  tts_minutes_cap: number | null;
  tts_minutes_used: number;
  tts_minutes_remaining: number | null;
  tts_seconds_used: number;
  tts_ms_used: number;
  soft_paywall_seconds: number | null;
  soft_paywall_active: boolean;
  hard_locked: boolean;
  elevenlabs_minutes_monthly: number;
}

export interface SubscriptionStatus {
  user_id: string;
  tier: TierMeta;
  usage: TtsUsageBlock;
  month: string;
}

// Everything goes through api.ts `req`, which maps these paths onto v2.
async function _get<T>(path: string): Promise<T> {
  return req<T>(path);
}

async function _post<T>(path: string, body: unknown): Promise<T> {
  try {
    return await req<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
  } catch (e) {
    const err: any = e instanceof Error ? e : new Error(String(e));
    const m = /^API (\d+): ([\s\S]*)$/.exec(err.message || "");
    if (m) {
      err.status = Number(m[1]);
      err.body = m[2];
    }
    throw err;
  }
}

/** v2 has no /subscription/status: the plan comes from /billing/status and the
 * minutes from /usage, combined into the old shape. */
async function subscriptionStatus(): Promise<SubscriptionStatus> {
  const [billing, usage] = await Promise.all([
    req<{ tier: string; plan: TierMeta }>("/billing/status"),
    req<TtsUsageBlock & { resets_at?: string }>("/usage/status"),
  ]);
  const uid = await getUserId();
  return { user_id: uid, tier: billing.plan, usage, month: (usage.resets_at || "").slice(0, 7) };
}

export interface BillingStatus {
  configured: boolean;
  subscription_tier: SubscriptionTierId;
  has_customer: boolean;
  has_active_subscription: boolean;
  subscription_status: string | null;
  elevenlabs_minutes_used: number;
  elevenlabs_minutes_allowance: number;
}

export interface CheckoutSession {
  url: string;
  session_id: string;
}

export const subscriptionApi = {
  listTiers: () => _get<{ tiers: TierMeta[] }>("/subscription/tiers"),
  status: () => subscriptionStatus(),
  select: (tier_id: SubscriptionTierId) =>
    _post<{ ok: true; subscription_tier: SubscriptionTierId; tier: TierMeta }>(
      "/subscription/select",
      { tier_id },
    ),
  // Voice session lock + live metering (one speaking device per account).
  voiceStart: (device_id: string) =>
    _post<TtsUsageBlock & { session_id: string; remaining_ms: number | null }>("/usage/voice/start", { device_id }),
  voiceBeat: (session_id: string, elapsed_ms: number) =>
    _post<TtsUsageBlock & { stop: boolean; remaining_ms: number | null }>("/usage/voice/beat", { session_id, elapsed_ms }),
  voiceEnd: (session_id: string, elapsed_ms: number) =>
    _post<TtsUsageBlock & { stop: boolean; remaining_ms: number | null }>("/usage/voice/end", { session_id, elapsed_ms }),
  recordTts: (input: {
    duration_ms?: number;
    text?: string;
    voice_provider?: "native" | "elevenlabs";
  }) => _post<TtsUsageBlock & { ok: true; recorded_ms: number; estimated: boolean }>(
    "/usage/tts",
    input,
  ),
  appendTranscript: (input: {
    role: "user" | "solis";
    text: string;
    date?: string;
    duration_ms?: number;
  }) => _post<unknown>("/logs/transcript", input),
  readTranscript: (date: string) =>
    _get<{ date: string; turns: Array<{ role: string; text: string; at: string; duration_ms: number | null }> }>(
      `/logs/${date}/transcript`,
    ),
  // Sprint D — Stripe Checkout for Sovereign + ElevenLabs telemetry.
  billingStatus: () => _get<BillingStatus>("/billing/status"),
  startCheckout: () => _post<CheckoutSession>("/billing/checkout", {}),
  openPortal: () => _post<{ url: string }>("/billing/portal", {}),
  recordElevenLabsUsage: (input: { duration_ms: number; text?: string }) =>
    _post<{
      ok: true;
      recorded_ms: number;
      elevenlabs_minutes_used: number;
      elevenlabs_minutes_allowance: number;
      billable_minutes: number;
      stripe_reported: boolean;
      threshold_crossed: boolean;
    }>("/usage/elevenlabs", input),
};
