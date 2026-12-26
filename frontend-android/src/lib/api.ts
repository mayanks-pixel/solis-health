import { storage } from "@/src/utils/storage";
import { resolveAccountId } from "@/src/lib/account-id";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import * as localStore from "@/src/lib/local-store";
import { errorCode, legacyErrorText, pickCollections, toV2, V2Call } from "@/src/lib/v2-routes";

/** Server root, e.g. https://api.example.com (the app talks to `${BASE}/v2`). */
const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
export { BASE };
export const V2 = `${BASE}/v2`;

const UID_KEY = "solis.user_id";

// ---- Session ----------------------------------------------------------------
// Every v2 request carries a bearer token. A phone that has not signed in gets
// a guest account from POST /v2/auth/device; creating an account (email +
// password) upgrades that same account in place (auth-context.tsx).
const SESSION_KEY = "solis.v2.session";
const DEVICE_KEY = "solis.v2.device_id";

export interface Session {
  token: string;
  account_id: string;
  kind: "guest" | "email";
}

let _session: Session | null = null;
let _sessionLoaded = false;
let _sessionPromise: Promise<Session> | null = null;

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null; } catch { return null; }
  }
  try { return await SecureStore.getItemAsync(key); } catch { return null; }
}
async function secureSet(key: string, value: string | null): Promise<void> {
  if (Platform.OS === "web") {
    try {
      if (typeof localStorage === "undefined") return;
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    } catch { /* ignore */ }
    return;
  }
  try {
    if (value === null) await SecureStore.deleteItemAsync(key); else await SecureStore.setItemAsync(key, value);
  } catch { /* ignore */ }
}

/** Stable id for this install (voice lease, session list). Not personal data. */
export async function getDeviceId(): Promise<string> {
  let id = await secureGet(DEVICE_KEY);
  if (!id) {
    id = Crypto.randomUUID();
    await secureSet(DEVICE_KEY, id);
  }
  return id;
}

/** The stored session, without creating one. */
export async function loadSession(): Promise<Session | null> {
  if (!_sessionLoaded) {
    const raw = await secureGet(SESSION_KEY);
    try { _session = raw ? (JSON.parse(raw) as Session) : null; } catch { _session = null; }
    _sessionLoaded = true;
  }
  return _session;
}

/** Save a session (after /auth/device, /auth/register or /auth/login) and file the phone's
 * data under its account id. */
export async function setSession(s: Session | null): Promise<void> {
  _session = s;
  _sessionLoaded = true;
  await secureSet(SESSION_KEY, s ? JSON.stringify(s) : null);
  if (s) await adoptUserId(s.account_id);
}

/** The current session, creating a guest account on first use. */
export async function ensureSession(): Promise<Session> {
  const s = await loadSession();
  if (s) return s;
  if (!_sessionPromise) {
    _sessionPromise = (async () => {
      const res = await fetch(`${V2}/auth/device`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_id: await getDeviceId() }),
      });
      if (!res.ok) throw new Error(`API ${res.status}: ${legacyErrorText(await res.text().catch(() => ""))}`);
      const j = (await res.json()) as Session;
      const session: Session = { token: j.token, account_id: j.account_id, kind: j.kind === "email" ? "email" : "guest" };
      await setSession(session);
      return session;
    })().finally(() => {
      _sessionPromise = null;
    });
  }
  return _sessionPromise;
}

/** Kept for auth-context: the session token is now owned here. */
export function setBearerToken(_token: string | null) {
  /* no-op: see setSession */
}
export function getBearerToken(): string | null {
  return _session?.token ?? null;
}

/** Authorization header for a v2 request (creates a guest session if needed). */
export async function authHeaders(): Promise<Record<string, string>> {
  const s = await ensureSession();
  return { Authorization: `Bearer ${s.token}` };
}

let _uidPromise: Promise<string> | null = null;

/**
 * The id the phone's local store is filed under. Once a session exists this
 * is the server account id (adoptUserId); before that, a local id minted by
 * resolveAccountId, which only mints when both stores were read successfully
 * and both were empty (see account-id.ts for why).
 */
export {
  AccountIdUnavailableError,
  isAccountIdUnavailable,
} from "@/src/lib/account-id";

export function getUserId(): Promise<string> {
  if (!_uidPromise) {
    _uidPromise = resolveAccountId(UID_KEY, storage).catch((e) => {
      _uidPromise = null;
      throw e;
    });
  }
  return _uidPromise;
}

/**
 * A failed response body made short enough to be an error MESSAGE: an HTML
 * error page (proxy / CDN) becomes its title, anything else is capped.
 * Screens match tokens such as premium_required inside it, and the
 * `API <status>:` prefix is kept for the same reason.
 */
function errorDetail(body: string, statusText: string): string {
  const raw = (body || "").trim();
  if (!raw) return statusText;
  if (/^(<!doctype|<html)/i.test(raw)) {
    const m = /<title[^>]*>([^<]{0,120})</i.exec(raw);
    const title = m && m[1] ? m[1].trim() : "";
    return title ? statusText + " (" + title + ")" : statusText;
  }
  const legacy = legacyErrorText(raw);
  return legacy.length > 300 ? legacy.slice(0, 300) + "..." : legacy;
}

/** Sign-out / account deletion: forget the session and the local id, so the
 * next request starts a brand-new guest account. */
export async function forgetUserId(): Promise<void> {
  _uidPromise = null;
  await setSession(null);
  await storage.secureRemove(UID_KEY);
  await storage.removeItem(UID_KEY);
}

/** File the phone's data under the account id (moving anything kept under
 * an earlier local id). */
export async function adoptUserId(id: string | null | undefined): Promise<void> {
  if (!id) return;
  const current = await getUserId().catch(() => null);
  if (current === id) return;
  if (current) await localStore.mergeInto(current, id).catch(() => undefined);
  await storage.secureSet(UID_KEY, id);
  await storage.setItem(UID_KEY, id);
  _uidPromise = Promise.resolve(id);
}

// Called when a signed-in (email) session is rejected with 401.
let _onUnauthorized: (() => void | Promise<void>) | null = null;
export function setUnauthorizedHandler(fn: (() => void | Promise<void>) | null) {
  _onUnauthorized = fn;
}

function localISODate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---- Phone data ----------------------------------------------------------------
// The phone holds the only copy of personal data (src/lib/local-store.ts).
// A v2 endpoint that needs it receives the collections it declared in
// GET /v2/phone-manifest, works on them in memory and answers
// {"data", "changes"}; the changes are saved here.

let _manifest: Record<string, string[]> | null = null;
let _manifestPromise: Promise<Record<string, string[]> | null> | null = null;

function manifest(): Promise<Record<string, string[]> | null> {
  if (_manifest) return Promise.resolve(_manifest);
  if (!_manifestPromise) {
    _manifestPromise = fetch(`${V2}/phone-manifest`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        _manifest = j?.collections ?? null;
        return _manifest;
      })
      .catch(() => null)
      .finally(() => {
        _manifestPromise = null;
      });
  }
  return _manifestPromise;
}

/** The phone's data for one v2 endpoint. */
async function phoneContext(uid: string, v2Path: string, mode: localStore.ContextMode = "default") {
  const ctx = await localStore.buildContext(uid, mode);
  const m = await manifest();
  return pickCollections(ctx, m ? m[`POST /v2${v2Path.split("?")[0]}`] : undefined);
}

/** The phone's data as the `phone` form field of a multipart upload. */
export async function uploadContext(uid: string, v2Path?: string): Promise<string> {
  const ctx = await localStore.buildContext(uid, "full");
  const m = await manifest();
  const wanted = m && v2Path ? m[`POST /v2${v2Path} (multipart)`] : undefined;
  return JSON.stringify(pickCollections(ctx, wanted));
}

/** Unwrap a v2 phone response and save what changed on the phone. */
export async function applyResponseState<T>(uid: string, json: unknown): Promise<T> {
  if (json && typeof json === "object" && "changes" in (json as object) && "data" in (json as object)) {
    const j = json as { data: T; changes: localStore.StateDiff };
    await localStore.applyState(uid, j.changes);
    return j.data;
  }
  return json as T;
}

// Whether the phone currently shares its location with Solis ("1"/"0");
// unknown until the first permission check.
let _locationSharing: "1" | "0" | null = null;
export function setLocationSharing(on: boolean): void {
  _locationSharing = on ? "1" : "0";
}

// The app's selected UI language; Solis always answers in it.
let _appLanguage = "en";
export function setAppLanguage(locale: string): void {
  _appLanguage = locale;
}

function routeFor(path: string, init: RequestInit): V2Call {
  const call = toV2(init.method || "GET", path, typeof init.body === "string" ? init.body : null, {
    appLanguage: _appLanguage,
    locationSharing: _locationSharing,
  });
  if (!call) throw new Error(`API 404: no v2 route for ${(init.method || "GET").toUpperCase()} ${path}`);
  return call;
}

async function sendV2(call: V2Call, uid: string, retried = false): Promise<Response> {
  const session = await ensureSession();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.token}`,
    "X-App-Language": _appLanguage,
  };
  let body: string | undefined;
  if (call.phone) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({
      phone: await phoneContext(uid, call.path, call.mode),
      local_date: localISODate(),
      ...(call.body || {}),
    });
  } else if (call.body !== undefined && call.method !== "GET") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(call.body);
  }
  const res = await fetch(`${V2}${call.path}`, { method: call.method, headers, body });
  if (res.status === 401 && !retried) {
    const txt = await res.clone().text().catch(() => "");
    if (errorCode(txt) === "unauthorized") {
      if (session.kind === "guest") {
        // Guest account gone (deleted on the server): start a new guest.
        await setSession(null);
        return sendV2(call, uid, true);
      }
      if (_onUnauthorized) void _onUnauthorized();
    }
  }
  return res;
}

/** Raw response of a call whose answer isn't JSON (the PDF report). */
export async function fetchLocal(path: string, init: RequestInit = {}): Promise<Response> {
  const call = routeFor(path, init);
  await ensureSession();
  return sendV2(call, await getUserId());
}

export async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const call = routeFor(path, init);
  if (call.local) return call.local() as T;
  await ensureSession();
  const uid = await getUserId();
  const res = await sendV2(call, uid);
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${errorDetail(txt, res.statusText)}`);
  }
  if (res.status === 204) return undefined as T;
  const json = await res.json();
  const data = call.phone ? await applyResponseState<T>(uid, json) : (json as T);
  return (call.unwrap ? call.unwrap(data) : data) as T;
}

export type LifeStage = "menarche" | "active_reproductive" | "perimenopause" | "menopause" | "no_periods";
export type Flow = "none" | "light" | "medium" | "heavy";

export interface Pathology {
  pcos: boolean;
  endometriosis: boolean;
  adenomyosis: boolean;
  fibroids: boolean;
  thyroid_dysfunction: boolean;
  poi: boolean;
  pmdd: boolean;
  hypothalamic_amenorrhea: boolean;
  hysterectomy: boolean;
  // Sprint E — structural / pharmacological context that the adaptive
  // routing engine respects.
  tubal_ligation: boolean;
  oophorectomy: boolean;
  chemotherapy_history: boolean;
}
export type HRTType = "none" | "estrogen" | "progesterone" | "testosterone" | "combined";
export interface Pharma {
  anticoagulants: boolean;
  hormonal_contraceptives: boolean;
  thyroid_medication: boolean;
  hrt: HRTType;
}

// Sprint 1 Punch-list — Pharmaceuticals matrix expansion.
//   ContraceptionToggles → which contraception modality is active (any
//                          combination — the user can use the pill + IUD).
//   SurgicalToggles      → vasectomy / hysterectomy / hrt_active.
//                          `hrt_active` is the canonical bit the HRT
//                          hard-gate consults on every chat round-trip.
export interface ContraceptionToggles {
  pill: boolean;
  injection: boolean;
  iud_coil: boolean;
  implant: boolean;
}
export interface SurgicalToggles {
  vasectomy: boolean;
  hysterectomy: boolean;
  hrt_active: boolean;
}
export type Diet = "omnivore" | "vegetarian" | "vegan" | "pescatarian" | "keto" | "mediterranean";
export interface Sensitivities {
  soy_free: boolean;
  dairy_free: boolean;
  gluten_free: boolean;
  nut_free: boolean;
}
export interface Supplements {
  magnesium_glycinate: boolean;
  magnesium_malate: boolean;
  myo_inositol: boolean;
  omega3_fish: boolean;
  omega3_algae: boolean;
  vitex: boolean;
  vitamin_d3: boolean;
  vitamin_b6: boolean;
}
export type Tier = "free" | "premium";
export type Ancestry = "prefer_not_say" | "african_caribbean" | "south_asian" | "east_asian" | "european";
export type GutMotility = "normal" | "sluggish" | "loose";
export type AllergyBaseline = "none" | "mild" | "moderate" | "severe";
export type IdentityMode = "default" | "childfree" | "contraceptive_iud" | "transition_amenorrhea";

// Phase 10 — daily-reality fields ----------------------------------------------------
export type Occupation = "sedentary_cognitive" | "low_impact_standing" | "high_impact_physical";
export type DependentsAge = "none" | "infant_toddler_0_5" | "child_6_12" | "teen_13_18" | "adult";
export type Chronotype = "lion" | "bear" | "wolf" | "unset";
// Phase 14b
export type Fitzpatrick = "unset" | "I" | "II" | "III" | "IV" | "V" | "VI";
export type CycleTrack =
  | "unset"
  | "naturally_flowing"
  | "medically_guided"
  | "system_support_soothing"
  | "transitional_space";

// Phase 14d-Final Sprint A — Onboarding gateway fork + multi-selects.
export type LifePhaseGateway = "unset" | "cycle" | "perimenopause" | "post_menopause" | "no_active_cycle";
export type FlowIntensity = "unset" | "light" | "medium" | "heavy";
export type VitalityFocus =
  | "sleep_fragmentation"
  | "sinus_allergy"
  | "energy_alignment"
  | "barometric_shifts"
  | "joint_comfort"
  | "cognitive_clarity"
  | "balance_stability"
  | "structural_discomfort";
export type RoutineTrack =
  | "dawn_anchor"
  | "midday_reset"
  | "dusk_descent"
  | "deep_restoration";

export type ClimateArchetype =
  | "unset"
  | "sunny_coast"
  | "mountainous_space"
  | "humid_subtropical"
  | "temperate_urban"
  | "high_latitude_north"
  | "arid_desert";

export interface Profile {
  user_id: string;
  life_stage: LifeStage;
  cycle_avg_length: number;
  cycle_length_unknown?: boolean;
  last_period_start: string | null;
  pathology: Pathology;
  pharma: Pharma;
  // Sprint 1 Punch-list — expanded matrix.
  contraception: ContraceptionToggles;
  surgical: SurgicalToggles;
  // Sprint 6 — Rule of Three dropdown contract.
  dietary_profile?: Array<"standard" | "plant_based" | "soy_free" | "gluten_free" | "dairy_free" | "alkaline_living">;
  gastrointestinal_context?: "none" | "h_pylori_low_acid" | "sibo" | "celiac" | "ibs" | "chronic_bloating";
  dermatological_context?: "none" | "psoriasis" | "eczema_dermatitis" | "hormonal_acne" | "melasma";
  diet: Diet;
  sensitivities: Sensitivities;
  supplements: Supplements;
  ancestry: Ancestry;
  gut_motility: GutMotility;
  allergy_baseline: AllergyBaseline;
  tier: Tier;
  biometrics_linked: boolean;
  identity_mode: IdentityMode;
  locale: string | null;
  // Phase 10 — daily reality
  occupation: Occupation;
  caregiver: boolean;
  dependents_count: number;
  dependents_age_range: DependentsAge;
  suppress_numerical_metrics: boolean;
  chronotype: Chronotype;
  // Phase 14b
  fitzpatrick: Fitzpatrick;
  cycle_track: CycleTrack;
  fasting_active: boolean;
  fasting_day_count: number;
  sanctuary_terms_accepted: boolean;
  climate_archetype: ClimateArchetype;
  // Phase 14d-Final Sprint A
  gateway_track: LifePhaseGateway;
  longevity_mode: boolean;
  vitality_focus: VitalityFocus[];
  routine_tracks: RoutineTrack[];
  // Phase 14d-Final Master Directive — Physical Baseline (optional)
  height_cm?: number | null;
  weight_kg?: number | null;
  // Phase 2C · Batch 5 — Wrist circumference drives skeletal frame calc.
  wrist_circumference_cm?: number | null;
  name?: string | null;
  // Phase 2C · Batch 4 — Interactive Settings units.
  temperature_unit?: "celsius" | "fahrenheit";
  distance_unit?: "km" | "mi";
  weight_unit?: "kg" | "lb";
  // Sprint 10 — explicit identity fields. `name` is auto-derived
  // server-side from these two on every write.
  first_name?: string | null;
  last_name?: string | null;
  // Sprint 10 — Step 4 silent-tracking opt-out (suppresses audio anchors).
  silent_tracking?: boolean;
  // Phase 14d-Final Onboarding refresh — optional flow intensity baseline.
  flow_intensity?: FlowIntensity;
  date_of_birth?: string | null;
  onboarded: boolean;
  updated_at: string;
}
export interface LogEntry {
  id: string;
  user_id: string;
  date: string;
  auto_filled?: boolean;
  flow: Flow;
  mood: number;
  energy: number;
  pain: number;
  symptoms: string[];
  notes?: string | null;
  // Sprint 10 — Foundation Lifestyle quick toggles.
  hydration_cups?: number;
  late_caffeine?: boolean;
  rest_day?: boolean;
  mittelschmerz_side?: "left" | "right" | "both" | "none" | null;
  created_at: string;
}
export interface ActivityDay {
  date: string;
  steps: number;
  source?: string | null;
}

export interface Biometric {
  id: string;
  date: string;
  // A metric the device never reported comes back as null -- NOT a number.
  // The backend no longer substitutes constants for missing readings, so
  // callers must treat null as "no data" and render "--" / hide the tile.
  bbt: number | null;
  hrv: number | null;
  rhr: number | null;
  sleep_total: number | null;
  sleep_deep: number | null;
  sleep_rem: number | null;
  sleep_light: number | null;
  screen_time_pre_bed: number | null;
  daylight_minutes?: number | null;
  resp_rate?: number | null;
  /** Nightly skin temperature vs the wearer's own baseline, °C (+0.3 = warmer). Rings / watches via Health Connect. */
  skin_temp_delta?: number | null;
  source: string;
}
export interface Phase {
  phase: "menstrual" | "follicular" | "ovulatory" | "luteal" | "baseline" | "uninitialized";
  label: string;
  color: string;
  description: string;
}
export interface CycleSummary {
  today: string;
  day_of_cycle: number | null;
  cycle_length: number;
  phase: Phase;
  next_period: string | null;
  ovulation_day: number | null;
  moon: { age_days: number; phase: string; illumination: number };
  life_stage: LifeStage;
  latest_biometric: Biometric | null;
  briefing: string;
  related_articles?: ArticleStub[];
  cycle_index?: number | null;
  track?: "A" | "B" | null;
  parallel_index?: number | null;
  biometrics_linked?: boolean;
  ancestry?: Ancestry;
  tier?: Tier;
  vulnerability_flags?: { id: string; title: string; body: string }[];
  suppress_cycle_ui?: boolean;
  non_bleeding?: boolean;
  on_hrt?: boolean;
  hrt_type?: HRTType | null;
  // Sprint 8 — Awaiting Entry baseline state. True when the user skipped
  // last_period_start during onboarding; dashboard renders an empty-state
  // prompt instead of fabricating a Day-N reading.
  cycle_uninitialized?: boolean;
  cycle_length_estimating?: boolean;
  cycle_baseline_note?: string;
}

export const api = {
  getProfile: () => req<Profile>("/profile"),
  updateProfile: (body: Partial<Profile>) =>
    req<Profile>("/profile", { method: "PUT", body: JSON.stringify(body) }),
  // Phase 2b · Item #8 — confirm a Solis-suggested addition into the profile.
  addProfileSuggestion: (body: { type: "supplement" | "condition" | "pathology" | "lifestyle"; slug: string; label: string }) =>
    req<Profile>("/profile/additions", { method: "POST", body: JSON.stringify(body) }),
  listLogs: (days = 60) => req<LogEntry[]>(`/logs?days=${days}`),
  getLog: (date: string) => req<LogEntry | null>(`/logs/${date}`),
  upsertLog: (body: Partial<LogEntry> & { date: string }) =>
    req<LogEntry>("/logs", { method: "POST", body: JSON.stringify(body) }),
  getBiometrics: (days = 14) => req<Biometric[]>(`/biometrics?days=${days}`),
  /** Daily step totals synced from Apple Health / Health Connect. */
  getActivity: (days = 30) => req<ActivityDay[]>(`/activity?days=${days}`),
  cycleSummary: () => req<CycleSummary>("/cycle/summary"),
  cycleLengthEstimate: () => req<{ mean_days: number | null; cycles: number }>("/cycle/length-estimate"),
  reset: async () => {
    const r = await req<{ ok: boolean }>("/profile/reset", { method: "DELETE" });
    await localStore.wipeStore(await getUserId());
    return r;
  },

  // Sprint E — adaptive medical context envelope.
  getMedicalContext: () =>
    req<{
      tags: Array<{
        id: string;
        label: string;
        severity: "structural" | "context" | "pharma" | "info";
        suppresses_cycle: boolean;
      }>;
      atmospheric_mode: boolean;
      default_tab: "today" | "insights";
      longevity_register: boolean;
      vault_filter: "atmospheric" | "cyclic";
      reason: string;
    }>("/profile/medical-context"),

  // Solis AI
  solisOpening: () =>
    req<{ text: string; kind: "welcome_back" | "daily_opening"; day_of_month: number }>(
      "/solis/opening"
    ),
  listMessages: () => req<ChatMessageT[]>("/solis/messages"),
  sendChat: (text: string) => {
    // The phone's own calendar day, so "today" in chat matches the Today tab
    // even when the server's UTC date has already rolled over (or not yet).
    const d = new Date();
    const local_date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return req<{ user_message: ChatMessageT; assistant_message: ChatMessageT; related_articles: ArticleStub[]; vault_cards: VaultCardT[]; catch_up_messages?: ChatMessageT[] }>(
      "/solis/chat",
      {
        method: "POST",
        body: JSON.stringify({ text, local_date }),
      }
    );
  },
  clearChat: async () => {
    const r = await req<{ ok: boolean }>("/solis/messages", { method: "DELETE" });
    await localStore.clearCollections(await getUserId(), ["chat_messages", "chat_sessions"]);
    return r;
  },
  /** Questions Solis is still holding from the Silent Vault period. */
  solisQueued: () =>
    req<{ count: number; questions: { id: string; text: string; created_at: string }[] }>(
      "/solis/queued",
    ),
  parseLog: (text: string, save = false) =>
    req<ParseLogResult>(`/solis/parse-log?save=${save}`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),

  // Voice
  transcribe: async (fileUri: string, mime: string = "audio/m4a", locale?: string | null): Promise<{ text: string }> => {
    const form = new FormData();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    form.append("audio", { uri: fileUri, name: "voice.m4a", type: mime } as any);
    const headers: Record<string, string> = await authHeaders();
    if (locale) headers["X-Locale"] = locale;
    const res = await fetch(`${V2}/voice/transcribe`, {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) throw new Error(`Transcribe ${res.status}`);
    return res.json();
  },

  // Phase-aligned recommendations
  protocols: () => req<ProtocolsResponse>("/insights/protocols"),

  // Vault
  vaultList: () => req<VaultResponse>("/vault/articles"),
  vaultGet: (id: string) => req<Article>(`/vault/articles/${id}`),

  // Phase-Final — Health Professionals registry (510 authorities, blocks 1-22).
  // `limit` is opt-in: without it the server still returns the whole permitted
  // list, which is what older builds expect. With it the response is one page
  // and `has_more` says whether to ask for the next -- the unpaged response was
  // 471 KB for a screen that shows 60 rows.
  //
  // `q` is handled SERVER-side on purpose. The client holds one page, so
  // filtering locally would silently shrink search to that page; the server
  // searches all 510 and returns the ranked slice.
  vaultAuthorities: (params?: {
    category?: "academic" | "traditional";
    block?: number;
    q?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs: string[] = [];
    if (params?.category) qs.push(`category=${encodeURIComponent(params.category)}`);
    if (typeof params?.block === "number") qs.push(`block=${params.block}`);
    if (params?.q) qs.push(`q=${encodeURIComponent(params.q)}`);
    if (typeof params?.limit === "number") qs.push(`limit=${params.limit}`);
    if (params?.offset) qs.push(`offset=${params.offset}`);
    const suffix = qs.length ? `?${qs.join("&")}` : "";
    // `total` is the size of the whole registry, `accessible` what this tier
    // may read, `locked` the gap, and `matched` how many rows the query hit
    // across the WHOLE registry -- not how many came back in this page.
    return req<{
      count: number;
      total: number;
      locked: number;
      accessible?: number;
      matched?: number;
      offset?: number;
      limit?: number | null;
      has_more?: boolean;
      items: VaultAuthorityT[];
      /** Matches outside this plan: name, block and pill only (no card body). */
      locked_matches?: { name: string; block: number; block_title: string; pill?: VaultPillT }[];
      /** Total locked matches; `locked_matches` is capped at 50. */
      locked_matched?: number;
    }>(`/vault/authorities${suffix}`);
  },

  // Vault — interactive Somatic Support Protocols (Phase 14a)
  vaultProtocols: () => req<{ protocols: VaultProtocol[] }>("/vault/protocols"),
  vaultProtocolGet: (id: string) => req<VaultProtocol>(`/vault/protocols/${id}`),
  vaultProtocolLog: (protocol_id: string, event: "launched" | "completed" | "abandoned", notes?: string) =>
    req<VaultProtocolLogEntry>("/vault/protocols/log", {
      method: "POST",
      body: JSON.stringify({ protocol_id, event, notes }),
    }),
  vaultProtocolLogRecent: (limit = 20) =>
    req<VaultProtocolLogEntry[]>(`/vault/protocols/log/recent?limit=${limit}`),

  // Phase 14b — Sun Battery + PDF export
  environmentSample: (
    lat: number,
    lon: number,
    minutes_since_prev?: number,
    altitude_m?: number,
    locality?: string,
  ) =>
    req<{
      charged: boolean;
      just_charged: boolean;
      notification: string | null;
      uv_human: string;
      pressure_note: string | null;
      air_quality_note?: string | null;
      pollen_note?: string | null;
      daylight_exposure_logged: boolean;
    }>("/environment/sample", {
      method: "POST",
      body: JSON.stringify({ lat, lon, minutes_since_prev, altitude_m, locality }),
    }),
  environmentToday: () =>
    req<{ charged: boolean; daylight_exposure_logged: boolean }>("/environment/today"),

  // Phase 1 Roadmap — Community Access Pass usage meter
  usageStatus: () =>
    req<{
      tier: string;
      tokens_used: number;
      tokens_ceiling: number;
      locked: boolean;
      reason: string | null;
      resets_at: string;
      messages_this_month: number;
    }>("/usage/status"),

  /** Path of the 90-day history PDF; fetched with `fetchLocal`. */
  historyLogPath: (
    sections?: string[],
    range?: { days?: number; start?: string; end?: string },
  ) => {
    const q = new URLSearchParams();
    if (sections && sections.length) q.set("sections", sections.join(","));
    if (range?.days) q.set("days", String(range.days));
    if (range?.start) q.set("start", range.start);
    if (range?.end) q.set("end", range.end);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return `/export/history-log.pdf${qs}`;
  },

  // Sprint 10 — Somatic Consultation Notes archive.
  listSomaticNotes: () =>
    req<{
      items: { date: string; preview: string | null; user_turns: number; assistant_turns: number; last_at: string | null }[];
      total_days: number;
    }>("/somatic-notes"),
  getSomaticNote: (day: string) =>
    req<{
      date: string;
      turns: { role: "user" | "assistant"; text: string; at: string | null }[];
      count: number;
    }>(`/somatic-notes/${day}`),

  // Phase 2b — environment history timeline (UV/pressure/pollen sparklines).
  environmentHistory: (days = 30) =>
    req<{
      samples: {
        ts: string;
        uv?: number | null;
        pressure_hpa?: number | null;
        pm2_5?: number | null;
        pollen_tree?: number | null;
        pollen_grass?: number | null;
        pollen_weed?: number | null;
        temp_c?: number | null;
      }[];
    }>(`/environment/history?days=${days}`),

  // Health sync (HealthKit / Health Connect)
  healthSync: (rows: HealthRow[]) =>
    req<{ inserted: number; updated: number }>("/health/sync", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),
};

export interface ChatMessageT {
  id: string;
  user_id: string;
  role: "user" | "assistant";
  text: string;
  created_at: string;
  related_articles?: ArticleStub[];
  vault_cards?: VaultCardT[];
  /** User question banked while Solis was in Silent Vault, awaiting an answer. */
  queued?: boolean;
  queued_answered?: boolean;
  /** Assistant reply answering a previously banked question. */
  catch_up?: boolean;
  answers_message_id?: string | null;
  /** False => never speak this message. Catch-up answers are text-only, so
   *  clearing the backlog costs the user none of their monthly minutes. */
  speak?: boolean;
}

/**
 * Stage-3 "Show Me the Proof" Vault Card. Verbatim four-field record from
 * the SOLIS authority corpus, attached to assistant replies when a pioneer
 * is mentioned. `fields` keys are stable UI labels rendered as section
 * headings inside the collapsible card.
 */
export interface VaultCardT {
  name: string;
  category: "academic" | "traditional";
  block: number;
  block_title: string;
  fields: {
    "Core Clinical/Traditional Philosophy": string;
    "Key Mechanisms & Pathways": string;
    "Studied Interventions": string;
    "Cross-Functional Links": string;
  };
  proof?: VaultProofT | null;
  pill?: VaultPillT;
}

export type VaultPillT = "academic" | "clinical" | "lunar" | "traditional" | "community";

export interface VaultProofT {
  label: string;
  citation: string;
  url?: string | null;
  title?: string;
  authors?: string;
  journal?: string;
  year?: string;
  verified?: boolean;
  source_type?: string;
  note?: string | null;
}

export interface ArticleStub {
  id: string;
  title: string;
  category: string;
  summary: string;
}

export interface Article extends ArticleStub {
  body: string;
  tags: string[];
  /** Same 4-phase card shape as the professional matrix (backend vault_schema.py). */
  profile?: {
    tier_label: string;
    pill: "academic" | "clinical" | "lunar";
    philosophy: string;
    mechanisms: string;
    interventions: string;
    cross_links: string;
    proof: { label: string; citation: string; url?: string | null; year?: string; verified?: boolean } | null;
  };
}

export interface VaultProtocolStep {
  n: number;
  duration: number;
  title: string;
  body: string;
}

export interface VaultProtocol {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  description: string;
  rest_seconds: number;
  steps: VaultProtocolStep[];
}

export interface VaultProtocolLogEntry {
  id: string;
  user_id: string;
  protocol_id: string;
  event: "launched" | "completed" | "abandoned";
  notes: string | null;
  created_at: string;
}

export interface VaultResponse {
  version: string;
  categories: string[];
  articles: Article[];
}

/**
 * Master Vault Registry entry — the raw four-field authority record as
 * ingested from the backend blocks 1-22 (510 profiles). This is the
 * broad-list shape returned by GET /vault/authorities. Stage-3 renderers
 * (chat) receive a slimmer `VaultCardT` with the four fields nested under
 * `fields`, but the "Health Professionals" catalog surface uses this
 * broader top-level shape directly.
 */
export interface VaultAuthorityT {
  name: string;
  category: "academic" | "traditional";
  block: number;
  block_title: string;
  philosophy: string;
  mechanisms: string;
  interventions: string;
  cross_links: string;
  proof?: VaultProofT | null;
  pill?: VaultPillT;
}

export interface ParseLogResult {
  flow: Flow;
  mood: number;
  energy: number;
  pain: number;
  symptoms: string[];
  notes: string | null;
  raw_text: string;
  saved: boolean;
}

export interface ProtocolsResponse {
  phase: Phase;
  life_stage: LifeStage;
  protocols: {
    training: string;
    nutrition: string;
    cognitive: string;
  };
  related_articles?: ArticleStub[];
}

export interface HealthRow {
  date: string;
  bbt?: number;
  hrv?: number;
  rhr?: number;
  sleep_total?: number;
  sleep_deep?: number;
  sleep_rem?: number;
  sleep_light?: number;
  screen_time_pre_bed?: number;
  // Phase 2C · Batch 7 — extended fields (BP, weight, 13-symptom matrix,
  // cycle categories) that the /api/health/sync endpoint now accepts.
  systolic?: number;
  diastolic?: number;
  weight_kg?: number;
  /** Apple Health "Time in Daylight" minutes for the day (Apple Watch). */
  daylight_minutes?: number;
  /** Overnight respiratory rate, breaths per minute. */
  resp_rate?: number;
  /** Health Connect SkinTemperature: nightly change from baseline, °C. */
  skin_temp_delta?: number;
  /** Daily step total (phone or wearable), deduplicated by the OS. Stored in
   *  `activity` on the backend, not with the biometrics. */
  steps?: number;
  symptoms?: string[];
  menstrual_flow?: "none" | "light" | "medium" | "heavy";
  cervical_mucus?: string;
  ovulation_test?: string;
  intermenstrual_bleeding?: boolean;
  source?: string;
}

export interface HealthSyncResult {
  inserted: number;
  updated: number;
  biometrics_linked?: boolean;
  skipped_user_priority?: number;
  skipped_fields?: Record<string, number>;
  symptoms_inserted?: number;
  symptoms_updated?: number;
  symptoms_skipped_user_priority?: number;
}
