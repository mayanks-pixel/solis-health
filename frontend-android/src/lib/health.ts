// Android Health Connect bridge (react-native-health-connect).
//
// The native module is missing in Expo Go and on web; every function here then
// returns `null` / empty results. Reads vitals, sleep, steps and menstrual flow;
// writes BBT, weight and blood pressure. Health Connect has no symptom records.
// Rows have the backend's `HealthRow` shape, ready for `api.healthSync(rows)`.

import { sleepHoursByDay, type SleepSegment } from "@/src/lib/sleep-aggregate";
import { Platform } from "react-native";
import Constants from "expo-constants";

import type { HealthRow } from "@/src/lib/api";
import { storage } from "@/src/utils/storage";

const inExpoGo = Constants.appOwnership === "expo";


// ---------------------------------------------------------------------------
// Android Health Connect via react-native-health-connect (v3).
//
// Record types are the library's own names -- "RestingHeartRate", NOT
// "RestingHeartRateRecord". The "...Record" spelling is the Kotlin class name;
// the library rejects it, so every read/permission/write that used it failed
// (silently, inside try/catch) and Android synced nothing.
//
// The client MUST be initialize()d before any other call, and the Health
// Connect provider must be present (built into Android 14+, a Play Store app
// on Android 13 and below). ensureHealthConnect() does both, once.
function loadHealthConnect(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-health-connect");
  } catch {
    return null;
  }
}

/** Health Connect record types Solis READS. */
export const HC_READ_RECORD_TYPES: readonly string[] = [
  "RestingHeartRate",
  "HeartRateVariabilityRmssd",
  "BasalBodyTemperature",
  // Rings / watches: nightly skin temperature as a change from the wearer's
  // own baseline (not an absolute reading). Needs react-native-health-connect >= 3.6.
  "SkinTemperature",
  "BloodPressure",
  "Weight",
  "RespiratoryRate",
  "SleepSession",
  "MenstruationFlow",
  // Phone-measured; works without a wearable.
  "Steps",
];

// SdkAvailabilityStatus from react-native-health-connect.
const HC_SDK_UNAVAILABLE = 1;
const HC_SDK_UPDATE_REQUIRED = 2;
const HC_SDK_AVAILABLE = 3;

export type HealthConnectReady = { ok: boolean; reason?: string; sdkStatus?: number };

let hcReady: Promise<HealthConnectReady> | null = null;

/**
 * Check the Health Connect provider and initialize the client. Only a success
 * is cached, so a user who installs / updates Health Connect and comes back
 * gets a fresh check.
 */
export async function ensureHealthConnect(): Promise<HealthConnectReady> {
  if (hcReady) return hcReady;
  const attempt = (async (): Promise<HealthConnectReady> => {
    const HC = loadHealthConnect();
    if (!HC || typeof HC.initialize !== "function") {
      return { ok: false, reason: "Health Connect isn't available in this build. Install the latest app update and try again." };
    }
    try {
      const status: number =
        typeof HC.getSdkStatus === "function" ? await HC.getSdkStatus() : HC_SDK_AVAILABLE;
      if (status === HC_SDK_UNAVAILABLE) {
        return { ok: false, sdkStatus: status, reason: "Health Connect is not available on this phone. Install Health Connect from the Play Store, then try again." };
      }
      if (status === HC_SDK_UPDATE_REQUIRED) {
        return { ok: false, sdkStatus: status, reason: "Health Connect needs an update. Update it from the Play Store, then try again." };
      }
      const ok = await HC.initialize();
      return ok
        ? { ok: true, sdkStatus: status }
        : { ok: false, sdkStatus: status, reason: "Health Connect could not be started on this phone." };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
  })();
  hcReady = attempt;
  const res = await attempt;
  if (!res.ok) hcReady = null;
  return res;
}

/** Open the Health Connect app so the user can review / change permissions. */
export function openHealthConnectSettings(): void {
  try {
    loadHealthConnect()?.openHealthConnectSettings?.();
  } catch {
    /* not available on this build */
  }
}

/** True when the user has granted Solis at least one Health Connect read. */
async function hcHasAnyReadGrant(): Promise<boolean> {
  const HC = loadHealthConnect();
  if (!HC || typeof HC.getGrantedPermissions !== "function") return false;
  if (!(await ensureHealthConnect()).ok) return false;
  try {
    const granted: Array<{ accessType?: string; recordType?: string }> =
      (await HC.getGrantedPermissions()) || [];
    return granted.some(
      (p) => p?.accessType === "read" && HC_READ_RECORD_TYPES.includes(String(p?.recordType)),
    );
  } catch {
    return false;
  }
}


export type HealthAvailability = {
  available: boolean;
  reason?: string;
  platform: "ios" | "android" | "web" | "other";
};


export function getHealthAvailability(): HealthAvailability {
  const p = (Platform.OS as HealthAvailability["platform"]) || "other";
  if (inExpoGo) {
    return {
      available: false,
      platform: p,
      reason:
        "Health Connect requires a development or production build (not Expo Go). Install a development or production build to enable real wearable data.",
    };
  }
  if (p === "android") {
    // Synchronous check only: is the native module in this build? Whether the
    // Health Connect provider is installed is async -- ensureHealthConnect().
    const HC = loadHealthConnect();
    return HC
      ? { available: true, platform: p }
      : { available: false, platform: p, reason: "Health Connect isn't available in this build. Install the latest app update and try again." };
  }
  return { available: false, platform: p, reason: "Unsupported platform" };
}


export type HealthPermissionResult = { granted: boolean; reason?: string };

/**
 * Ask for Health Connect permission, guarded (see "Permission-request crash
 * guard" below). `interactive: false` never enters the native call; it only
 * reports whether permission was already granted.
 */
// Explicit consent: set only by a deliberate tap on a Connect / Sync control
// (every requestHealthPermissions caller). Background reads require it.
const HEALTHKIT_CONSENT_KEY = "hasUserConsentedToHealthKit";

export async function hasUserConsentedToHealthKit(): Promise<boolean> {
  return (await storage.getItem(HEALTHKIT_CONSENT_KEY, null)) === "true";
}

export async function setHealthKitConsent(value: boolean): Promise<void> {
  await storage.setItem(HEALTHKIT_CONSENT_KEY, value ? "true" : "false");
}

export async function requestHealthPermissions(
  opts?: { interactive?: boolean },
): Promise<HealthPermissionResult> {
  // The user tapped Connect / Sync: that is the consent.
  await setHealthKitConsent(true);
  const interactive = opts?.interactive !== false;

  if (!interactive) {
    return (await hasRequestedHealthAuth())
      ? { granted: true }
      : {
          granted: false,
          reason:
            "Health Connect has not been connected yet — tap Connect on Today, Profile or Settings once.",
        };
  }

  // Ask once per install, plus once more when the app starts reading a type the
  // user was never asked about.
  if ((await hasRequestedHealthAuth()) && !(await hasUnrequestedReadTypes())) {
    // If the user has since revoked everything in Health Connect, ask again
    // instead of reporting a grant that no longer exists.
    if (await hcHasAnyReadGrant()) {
      return { granted: true };
    }
  }

  if (await isHealthAuthUnsafe()) {
    // A previous attempt took the app down. Refusing here turns a crash into a
    // message; already-granted data keeps syncing because reads do not need
    // this call.
    return {
      granted: false,
      reason:
        "Health Connect could not be reached on this version of Solis. Please update Solis from the Play Store and try again.",
    };
  }

  // Serialise: two overlapping requests are exactly the kind of re-entrancy
  // the native layer is not safe for.
  if (authInFlight) return authInFlight;
  authInFlight = runNativeHealthAuthRequest();
  try {
    return await authInFlight;
  } finally {
    authInFlight = null;
  }
}


async function runNativeHealthAuthRequest(): Promise<HealthPermissionResult> {
  const a = getHealthAvailability();
  if (!a.available) {
    return { granted: false, reason: a.reason || "Native health module unavailable" };
  }
  if (a.platform === "android") {
    const ready = await ensureHealthConnect();
    if (!ready.ok) return { granted: false, reason: ready.reason };
    const HC = loadHealthConnect();
    if (!HC || typeof HC.requestPermission !== "function") {
      return { granted: false, reason: "Health Connect isn't available in this build." };
    }
    // ONLY valid Health Connect record types. A single unknown name (the old
    // code passed iOS symptom identifiers such as "AbdominalCramps") makes the
    // library reject the entire request. History lets the multi-year backfill
    // read beyond Health Connect's default 30 days before the grant.
    const perms = [
      ...HC_READ_RECORD_TYPES.map((recordType) => ({ accessType: "read", recordType })),
      { accessType: "read", recordType: "ReadHealthDataHistory" },
    ];
    try {
      await storage.setItem(AUTH_ATTEMPT_KEY, new Date().toISOString());
      const result: Array<{ accessType?: string; recordType?: string }> =
        (await HC.requestPermission(perms)) || [];
      await storage.setItem(AUTH_ATTEMPT_KEY, "");
      const ok =
        Array.isArray(result) &&
        result.some(
          (p) => p?.accessType === "read" && HC_READ_RECORD_TYPES.includes(String(p?.recordType)),
        );
      if (ok) {
        await storage.setItem(AUTH_DONE_KEY, true);
        // What was asked, so a type added later (e.g. Steps) is offered once.
        await storage.setItem(AUTH_READ_TYPES_KEY, JSON.stringify(HC_READ_RECORD_TYPES));
      }
      return ok
        ? { granted: true }
        : {
            granted: false,
            // Android stops showing the sheet after the user denies twice;
            // from then on the only way in is Health Connect itself.
            reason:
              "Solis wasn't given access to Health Connect. Open Health Connect → App permissions → Solis to allow it.",
          };
    } catch (e) {
      await storage.setItem(AUTH_ATTEMPT_KEY, "");
      return { granted: false, reason: e instanceof Error ? e.message : String(e) };
    }
  }
  return { granted: false, reason: "Unsupported platform" };
}

// ---------------------------------------------------------------------------
// Phase 2C · Batch 7 — Deep read implementation.
// ---------------------------------------------------------------------------

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}


type Sample = { value?: number; startDate?: string; endDate?: string };

function averageByDay(
  samples: Sample[] | null | undefined,
): Record<string, number> {
  const byDay: Record<string, { sum: number; n: number }> = {};
  for (const s of samples || []) {
    if (typeof s?.value !== "number" || Number.isNaN(s.value)) continue;
    // Date by the phone's LOCAL calendar day, like sleep. Slicing the ISO
    // string took the UTC day, so for anyone ahead of UTC (UK summer, Europe,
    // Australia) last night's HRV / resting HR landed on yesterday's row and
    // the today-only Overnight Biometrics card hid them.
    const raw = s.startDate || s.endDate || "";
    const d = raw ? new Date(raw) : null;
    const iso = d && !Number.isNaN(d.getTime()) ? isoDate(d) : raw.slice(0, 10);
    if (!iso) continue;
    byDay[iso] = byDay[iso] || { sum: 0, n: 0 };
    byDay[iso].sum += s.value;
    byDay[iso].n += 1;
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(byDay)) {
    out[k] = v.sum / Math.max(1, v.n);
  }
  return out;
}


const SLEEP_IN_BED_HK = 0;
// Health Connect SleepStageType -> HKCategoryValueSleepAnalysis, the
// codes sleepHoursByDay() folds.
const HC_SLEEP_STAGE_TO_HK: Record<number, number> = {
  0: SLEEP_IN_BED_HK, // UNKNOWN -> not counted as asleep
  1: 2, // AWAKE -> awake
  2: 1, // SLEEPING -> asleepUnspecified
  3: SLEEP_IN_BED_HK, // OUT_OF_BED -> not counted
  4: 3, // LIGHT -> core
  5: 4, // DEEP -> deep
  6: 5, // REM -> REM
};

/** Health Connect MenstruationFlow constant -> Solis flow string. */
function mapHcMenstrualFlow(flow: unknown): HealthRow["menstrual_flow"] | undefined {
  if (flow === 1) return "light";
  if (flow === 2) return "medium";
  if (flow === 3) return "heavy";
  return undefined; // 0 = UNKNOWN
}

async function pullFromHealthConnect(days: number, endDaysAgo = 0): Promise<HealthRow[]> {
  try {
    const ready = await ensureHealthConnect();
    if (!ready.ok) return [];
    const HC = loadHealthConnect();
    if (!HC || typeof HC.readRecords !== "function") return [];
    const end = new Date(Date.now() - endDaysAgo * 24 * 3600 * 1000);
    const start = new Date(end.getTime() - days * 24 * 3600 * 1000);
    const timeRangeFilter = {
      operator: "between",
      startTime: start.toISOString(),
      endTime: end.toISOString(),
    };
    // Reads every page (Health Connect pages at 1000 by default). A type the
    // user did not grant throws SecurityException -> empty for that type only.
    const safeRead = async (recordType: string): Promise<any[]> => {
      const out: any[] = [];
      try {
        let pageToken: string | undefined;
        for (let page = 0; page < 20; page += 1) {
          const r = await HC.readRecords(recordType, {
            timeRangeFilter,
            ascendingOrder: true,
            pageSize: 1000,
            ...(pageToken ? { pageToken } : {}),
          });
          out.push(...((r?.records as any[]) || []));
          pageToken = r?.pageToken || undefined;
          if (!pageToken) break;
        }
      } catch {
        /* not granted / unsupported on this phone */
      }
      return out;
    };

    // Sequential, not 8-wide concurrent: Health Connect rate-limits reads per app.
    const rhrRec = await safeRead("RestingHeartRate");
    const hrvRec = await safeRead("HeartRateVariabilityRmssd");
    const bbtRec = await safeRead("BasalBodyTemperature");
    const skinRec = await safeRead("SkinTemperature");
    const bpRec = await safeRead("BloodPressure");
    const weightRec = await safeRead("Weight");
    const respRec = await safeRead("RespiratoryRate");
    const sleepRec = await safeRead("SleepSession");
    const flowRec = await safeRead("MenstruationFlow");

    const pt = (time: unknown, value: unknown): Sample => ({
      value: typeof value === "number" ? value : undefined,
      startDate: String(time ?? ""),
    });

    const dayMap: Record<string, HealthRow> = {};
    const ensureDay = (iso: string): HealthRow => {
      if (!dayMap[iso]) dayMap[iso] = { date: iso, source: "health_connect" };
      return dayMap[iso];
    };

    // averageByDay() buckets by the phone's LOCAL day.
    const rhr = averageByDay(rhrRec.map((p) => pt(p?.time, p?.beatsPerMinute)));
    const hrv = averageByDay(hrvRec.map((p) => pt(p?.time, p?.heartRateVariabilityMillis)));
    const bbt = averageByDay(bbtRec.map((p) => pt(p?.time, p?.temperature?.inCelsius)));
    // A SkinTemperature record is one session (usually a night) holding
    // deltas from the wearer's baseline. Every delta is filed under the day
    // the session ENDS, so a night that crosses midnight counts once, on the
    // morning it belongs to.
    const skin = averageByDay(
      skinRec.flatMap((r) =>
        (Array.isArray(r?.deltas) ? r.deltas : []).map((d: any) => pt(r?.endTime, d?.delta?.inCelsius)),
      ),
    );
    const sys = averageByDay(bpRec.map((p) => pt(p?.time, p?.systolic?.inMillimetersOfMercury)));
    const dia = averageByDay(bpRec.map((p) => pt(p?.time, p?.diastolic?.inMillimetersOfMercury)));
    const weight = averageByDay(weightRec.map((p) => pt(p?.time, p?.weight?.inKilograms)));
    const resp = averageByDay(respRec.map((p) => pt(p?.time, p?.rate)));

    for (const [iso, v] of Object.entries(rhr)) ensureDay(iso).rhr = Math.round(v);
    for (const [iso, v] of Object.entries(hrv)) ensureDay(iso).hrv = Math.round(v * 10) / 10;
    for (const [iso, v] of Object.entries(bbt)) ensureDay(iso).bbt = Math.round(v * 100) / 100;
    for (const [iso, v] of Object.entries(skin)) ensureDay(iso).skin_temp_delta = Math.round(v * 100) / 100;
    for (const [iso, v] of Object.entries(sys)) ensureDay(iso).systolic = Math.round(v);
    for (const [iso, v] of Object.entries(dia)) ensureDay(iso).diastolic = Math.round(v);
    for (const [iso, v] of Object.entries(weight)) ensureDay(iso).weight_kg = Math.round(v * 10) / 10;
    for (const [iso, v] of Object.entries(resp)) ensureDay(iso).resp_rate = Math.round(v * 10) / 10;

    // Sleep: a session with stages contributes each stage; a session without
    // stages (many phones/trackers) counts as one "asleep" block.
    const sleepSegments: SleepSegment[] = [];
    for (const s of sleepRec) {
      const stages = Array.isArray(s?.stages) ? s.stages : [];
      if (stages.length > 0) {
        for (const st of stages) {
          sleepSegments.push({
            value: HC_SLEEP_STAGE_TO_HK[Number(st?.stage)] ?? SLEEP_IN_BED_HK,
            startDate: String(st?.startTime ?? ""),
            endDate: String(st?.endTime ?? ""),
          });
        }
      } else {
        sleepSegments.push({ value: 1, startDate: String(s?.startTime ?? ""), endDate: String(s?.endTime ?? "") });
      }
    }
    for (const [iso, v] of Object.entries(sleepHoursByDay(sleepSegments))) {
      const row = ensureDay(iso);
      if (v.total > 0) row.sleep_total = v.total;
      if (v.deep > 0) row.sleep_deep = v.deep;
      if (v.rem > 0) row.sleep_rem = v.rem;
      if (v.light > 0) row.sleep_light = v.light;
    }

    // Steps: Health Connect's own daily aggregate (COUNT_TOTAL) -- it merges
    // overlapping sources (e.g. Samsung Health + Google Fit, or phone + watch)
    // by the user's data-source priority. Summing raw Steps records would
    // double-count. Days are sliced in the phone's local time zone.
    if (typeof HC.aggregateGroupByPeriod === "function") {
      try {
        const groups: Array<{ startTime?: string; result?: { COUNT_TOTAL?: number } }> =
          (await HC.aggregateGroupByPeriod({
            recordType: "Steps",
            timeRangeFilter,
            timeRangeSlicer: { period: "DAYS", length: 1 },
          })) || [];
        for (const g of groups) {
          const n = g?.result?.COUNT_TOTAL;
          const iso = String(g?.startTime ?? "").slice(0, 10); // local date
          if (typeof n === "number" && Number.isFinite(n) && n > 0 && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
            ensureDay(iso).steps = Math.round(n);
          }
        }
      } catch {
        /* Steps not granted -- no steps rows */
      }
    }

    // Menstrual flow: latest sample per LOCAL day.
    const latestFlow: Record<string, unknown> = {};
    for (const f of flowRec) {
      const d = new Date(String(f?.time ?? ""));
      if (Number.isNaN(d.getTime())) continue;
      latestFlow[isoDate(d)] = f?.flow;
    }
    for (const [iso, v] of Object.entries(latestFlow)) {
      const mapped = mapHcMenstrualFlow(v);
      if (mapped) ensureDay(iso).menstrual_flow = mapped;
    }

    return Object.values(dayMap).sort((a, b) => (a.date < b.date ? -1 : 1));
  } catch {
    return [];
  }
}

/**
 * Real read across the last `days` days. Returns rows keyed by ISO date
 * ready to be POSTed to `/api/health/sync`. Returns null when no native
 * module is wired so callers can distinguish "empty day" from "unwired
 * environment" and avoid overwriting seeded mocks.
 */
export async function pullDailyBiometrics(days = 14, endDaysAgo = 0): Promise<HealthRow[] | null> {
  const a = getHealthAvailability();
  if (!a.available) return null;
  if (a.platform === "android") {
    const rows = await pullFromHealthConnect(days, endDaysAgo);
    // We came back from a full round-trip through the native health layer
    // without the process dying, so it is safe for the background
    // auto-sync to use it from now on. See isHealthNativeProven().
    await markHealthNativeProven();
    return rows;
  }
  return null;
}

// Write-back (Solis → Health Connect).

export type SolisLogEntry = {
  date: string;                  // YYYY-MM-DD
  symptoms?: string[];
  bbt?: number;                  // °C
  weight_kg?: number;
  systolic?: number;
  diastolic?: number;
  menstrual_flow?: "none" | "light" | "medium" | "heavy";
};

export type PushResult = {
  wrote: number;
  skipped: number;
  reason?: string;
};


/** Write-back to Android Health Connect. Health Connect has NO
 *  first-class 13-symptom matrix, so we write BP + weight + BBT only.
 *  Symptoms are silently skipped with a per-entry `skipped` count. */
async function writeToHealthConnect(entries: SolisLogEntry[]): Promise<PushResult> {
  try {
    const ready = await ensureHealthConnect();
    if (!ready.ok) return { wrote: 0, skipped: entries.length, reason: ready.reason };
    const HC = loadHealthConnect();
    if (!HC) return { wrote: 0, skipped: entries.length, reason: "Health Connect unavailable" };
    let wrote = 0;
    let skipped = 0;
    const records: unknown[] = [];
    for (const e of entries) {
      const t = new Date(`${e.date}T12:00:00Z`).toISOString();
      if (typeof e.bbt === "number") {
        records.push({
          recordType: "BasalBodyTemperature",
          time: t,
          temperature: { value: e.bbt, unit: "celsius" },
        });
      }
      if (typeof e.weight_kg === "number") {
        records.push({
          recordType: "Weight",
          time: t,
          weight: { value: e.weight_kg, unit: "kilograms" },
        });
      }
      if (typeof e.systolic === "number" && typeof e.diastolic === "number") {
        records.push({
          recordType: "BloodPressure",
          time: t,
          systolic: { value: e.systolic, unit: "millimetersOfMercury" },
          diastolic: { value: e.diastolic, unit: "millimetersOfMercury" },
          // Both are required by Health Connect; 0 = UNKNOWN.
          bodyPosition: 0,
          measurementLocation: 0,
        });
      }
      // Health Connect symptoms — no direct schema; count as skipped so
      // the UI can surface it.
      skipped += (e.symptoms || []).length;
    }
    if (records.length > 0 && typeof HC.insertRecords === "function") {
      await HC.insertRecords(records);
      wrote = records.length;
    }
    return { wrote, skipped };
  } catch (err) {
    return { wrote: 0, skipped: entries.length, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** Push a list of Solis-logged entries back into the platform health store. */
export async function pushSolisSymptoms(entries: SolisLogEntry[]): Promise<PushResult> {
  const a = getHealthAvailability();
  if (!a.available) return { wrote: 0, skipped: entries.length, reason: a.reason };
  if (a.platform === "android") return writeToHealthConnect(entries);
  return { wrote: 0, skipped: entries.length, reason: "Unsupported platform" };
}

// ---------------------------------------------------------------------------
// Phase 2C · Batch 7 — Last-sync persistence (for Settings UI).
// ---------------------------------------------------------------------------

// --- Proven-native gate ------------------------------------------------
// The Nitro / ObjC health layer can fault in ways a JS try/catch CANNOT
// catch, which kills the process. To make that survivable we only ever let
// the SILENT background sync touch the health layer after a *user-initiated*
// sync has already completed once on this install. So the first-ever call is
// always a deliberate tap with the UI up — never app startup.
// Set by pullDailyBiometrics(); read by src/hooks/use-health-auto-sync.ts.
const NATIVE_PROVEN_KEY = "solis.health.native_proven";

// --- Permission-request crash guard ---------------------------------------
// The native request can die in a way a JS try/catch cannot intercept. So only
// a deliberate tap may start it, never two at once. A breadcrumb is written
// before the call and cleared after it: if it is still there at the next launch,
// the attempt killed the process and is disabled for that build.
const AUTH_DONE_KEY = "solis.health.auth_requested";
/** The READ types the last completed permission request asked for. */
const AUTH_READ_TYPES_KEY = "solis.health.auth_read_types";
const AUTH_ATTEMPT_KEY = "solis.health.auth_attempt_at";
const AUTH_UNSAFE_KEY = "solis.health.auth_unsafe";
// Which build tripped AUTH_UNSAFE_KEY. Without this the flag was a
// one-way latch that outlived the broken build -- see isHealthAuthUnsafe().
const AUTH_UNSAFE_BUILD_KEY = "solis.health.auth_unsafe_build";

/** In-flight authorization request, so two callers can never overlap. */
let authInFlight: Promise<{ granted: boolean; reason?: string }> | null = null;

/** True once the permission sheet has been through successfully. */
export async function hasRequestedHealthAuth(): Promise<boolean> {
  return (await storage.getItem<boolean>(AUTH_DONE_KEY, false)) === true;
}

/** True when the app now reads a type this install was never asked about. */
export async function hasUnrequestedReadTypes(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  let asked: unknown = [];
  try {
    asked = JSON.parse((await storage.getItem<string>(AUTH_READ_TYPES_KEY, "[]")) || "[]");
  } catch {
    asked = [];
  }
  const askedSet = new Set(Array.isArray(asked) ? (asked as string[]) : []);
  return HC_READ_RECORD_TYPES.some((id) => !askedSet.has(id));
}


/**
 * Identity of the binary we are running in, used to scope the safety switch
 * below to the build that actually misbehaved.
 *
 * expo-constants rather than expo-application because the latter is not a
 * dependency here and adding one on the build pod is not worth it for a
 * string. The bundled config is stamped at build time, and the pipeline
 * increments the build number on every build, so this changes per build --
 * which is all the switch needs.
 */
function buildSignature(): string {
  try {
    const c: any = Constants.expoConfig ?? {};
    const parts = [c.version, c.android?.versionCode]
      .filter((v) => v !== undefined && v !== null && v !== "")
      .map(String);
    return parts.length ? parts.join("-") : "";
  } catch {
    return "";
  }
}

/**
 * True when a previous permission request took the app down. Scoped to the build
 * that crashed: app storage survives an update, so a newer build releases it.
 */
export async function isHealthAuthUnsafe(): Promise<boolean> {
  if ((await storage.getItem<boolean>(AUTH_UNSAFE_KEY, false)) !== true) return false;
  const trippedOn = await storage.getItem<string>(AUTH_UNSAFE_BUILD_KEY, "");
  const current = buildSignature();
  // Cannot tell which build this is: keep the switch closed. Releasing blind
  // would hand back the crash the guard exists to prevent, with no way to
  // tell whether the fix has shipped yet.
  if (!current) return true;
  if (trippedOn === current) return true;
  await storage.setItem(AUTH_UNSAFE_KEY, false);
  await storage.setItem(AUTH_UNSAFE_BUILD_KEY, "");
  console.warn(
    "[health] Health Connect was disabled by a crash on build " +
      `${trippedOn || "(unrecorded)"}; this is ${current || "(unknown)"} -- re-enabling.`,
  );
  return false;
}

/**
 * Startup breadcrumb audit -- call once per app launch, before anything can
 * touch the health layer. A breadcrumb still present means the last attempt
 * never returned, i.e. the process died inside it.
 * Returns true when it just tripped the safety switch.
 */
export async function auditHealthAuthCrash(): Promise<boolean> {
  const pending = await storage.getItem<string>(AUTH_ATTEMPT_KEY, "");
  if (!pending) return false;
  await storage.setItem(AUTH_UNSAFE_KEY, true);
  await storage.setItem(AUTH_UNSAFE_BUILD_KEY, buildSignature());
  await storage.setItem(AUTH_ATTEMPT_KEY, "");
  console.warn(
    "[health] previous Health Connect authorization attempt did not return " +
      `(started ${pending}) -- disabling it for this install.`,
  );
  return true;
}

export async function isHealthNativeProven(): Promise<boolean> {
  return (await storage.getItem<boolean>(NATIVE_PROVEN_KEY, false)) === true;
}

async function markHealthNativeProven(): Promise<void> {
  await storage.setItem(NATIVE_PROVEN_KEY, true);
}

const LAST_SYNC_KEY = "solis.health.last_sync";

export async function getLastSyncAt(): Promise<Date | null> {
  const raw = await storage.secureGet(LAST_SYNC_KEY, "");
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function markSynced(now: Date = new Date()): Promise<void> {
  await storage.secureSet(LAST_SYNC_KEY, now.toISOString());
}

// Convenience helper — pure formatting for the Settings UI. Kept here so
// it stays testable next to the sync API surface.
export function formatLastSync(d: Date | null): string {
  if (!d) return "Never synced";
  const now = Date.now();
  const diff = Math.max(0, now - d.getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} day${days > 1 ? "s" : ""} ago`;
  return d.toLocaleDateString();
}


// ---------------------------------------------------------------------------
// Multi-year history import. The live sync only reads the last 14 days, so
// Solis never saw anything older. This walks backwards in 30-day windows
// (one window at a time -- never one huge query, it could run out of memory) for up to 5 years, and stops once a full year in a row
// returns nothing (the start of the user's shared history). Runs once per
// install; symptoms are left out so old symptom rows don't flood the log.
// ---------------------------------------------------------------------------
const BACKFILL_KEY = "solis.health.history_backfill.v1";
const BACKFILL_WINDOW_DAYS = 30;
const BACKFILL_MAX_DAYS = 5 * 365;
const BACKFILL_EMPTY_STOP = 12;

export async function isHistoryBackfilled(): Promise<boolean> {
  return !!(await storage.getItem(BACKFILL_KEY, ""));
}

export async function backfillHealthHistory(
  send: (rows: HealthRow[]) => Promise<unknown>,
): Promise<{ days: number; windows: number }> {
  let empty = 0;
  let days = 0;
  let windows = 0;
  for (let ago = 14; ago < BACKFILL_MAX_DAYS && empty < BACKFILL_EMPTY_STOP; ago += BACKFILL_WINDOW_DAYS) {
    const rows = await pullDailyBiometrics(BACKFILL_WINDOW_DAYS, ago);
    if (!rows) break;
    windows += 1;
    const clean = rows.map((r) => {
      const { symptoms: _symptoms, ...rest } = r;
      return rest;
    });
    if (clean.length === 0) {
      empty += 1;
      continue;
    }
    empty = 0;
    days += clean.length;
    await send(clean);
  }
  await storage.setItem(BACKFILL_KEY, new Date().toISOString());
  return { days, windows };
}
