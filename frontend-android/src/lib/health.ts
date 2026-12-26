// HealthKit (iOS) / Health Connect (Android) bridge.
//
// In Expo Go neither native module is available, so this file exposes a
// uniform API that returns `null` / empty results in that environment.
// When the app is published as a dev/production build with the relevant
// plugins (`react-native-health` for iOS, `react-native-health-connect`
// for Android) the native modules will register and the dynamic requires
// below will pick them up, allowing the same UI code to receive real data.
//
// Phase 2C · Batch 7 additions:
//  * `pullDailyBiometrics(days)` now performs real reads on both
//    platforms — BBT, RHR, HRV, BP, weight, sleep, and the 13-symptom
//    matrix (HealthKit only — Health Connect doesn't ship a symptom
//    schema so we fall back to what it does expose).
//  * `pushSolisSymptoms(entries)` writes Solis-logged symptoms back
//    to HealthKit (Category type identifiers). Health Connect currently
//    has no equivalent symptom write API, so we no-op there and log.
//  * `getLastSyncAt()` / `markSynced()` persist the last sync
//    timestamp via SecureStore so the Settings UI can display it.
//
// The shape returned mirrors the backend `HealthRow` model so the result
// can be sent straight to `api.healthSync(rows)`.

import { sleepHoursByDay, type SleepSegment } from "@/src/lib/sleep-aggregate";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";

import type { HealthRow } from "@/src/lib/api";
import { storage } from "@/src/utils/storage";

const inExpoGo = Constants.appOwnership === "expo";

// ---------------------------------------------------------------------------
// Apple HealthKit via @kingstinct/react-native-healthkit (Nitro / New-Arch
// native TurboModule). Loaded lazily through require() so Expo Go, web, and
// Android never evaluate the iOS Nitro bindings (which throw at import time
// where no native module exists). Every call site guards on a non-null
// return. require() also keeps this file free of the library's strict generic
// types — the bridge is intentionally loosely typed.
// Android-only app: HealthKit is not bundled, so every HealthKit path is off.
function loadHealthKit(): any | null {
  return null;
}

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

/** Health Connect record types Solis READS -- mirrors what pullFromHealthKit reads. */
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

// Canonical HKQuantityTypeIdentifier strings the Kingstinct API expects
// (react-native-health used bare suffixes; the Nitro library uses full Apple
// identifiers).
const HK_QUANTITY_READ_IDS: readonly string[] = [
  "HKQuantityTypeIdentifierRestingHeartRate",
  "HKQuantityTypeIdentifierHeartRateVariabilitySDNN",
  "HKQuantityTypeIdentifierBasalBodyTemperature",
  "HKQuantityTypeIdentifierBloodPressureSystolic",
  "HKQuantityTypeIdentifierBloodPressureDiastolic",
  "HKQuantityTypeIdentifierBodyMass",
  "HKQuantityTypeIdentifierHeartRate",
  // Apple Watch (watchOS 10+) "Time in Daylight": the wearer's own minutes
  // outdoors in daylight. Read so the sunlight chart, the clinician report
  // and Solis use her actual exposure instead of local UV conditions.
  "HKQuantityTypeIdentifierTimeInDaylight",
  // Overnight breathing rate (Apple Watch records it during sleep). Feeds
  // the "Sleep Respiratory Rate" chart that replaced "Late LED".
  "HKQuantityTypeIdentifierRespiratoryRate",
  // Daily steps -- the one activity metric the iPhone measures on its own,
  // so it works without an Apple Watch. Added Nov 2026; existing installs are
  // asked for it once on their next Connect / Sync tap (see
  // hasUnrequestedReadTypes) -- the auto-sync never prompts.
  "HKQuantityTypeIdentifierStepCount",
];

// Canonical HKCategoryTypeIdentifier strings we READ (as opposed to the
// symptom identifiers we write). Sleep is a CATEGORY type on Apple Health --
// it is not a quantity sample -- so it needs its own query AND its own entry
// in the authorization request. Omitting it here is why sleep_total /
// sleep_deep / sleep_rem / sleep_light never carried a real reading and the
// biometric summary rendered the same numbers every day.
const HK_CATEGORY_READ_IDS: readonly string[] = [
  "HKCategoryTypeIdentifierSleepAnalysis",
  "HKCategoryTypeIdentifierMenstrualFlow",
  // Read-only for us (see HK_WRITE_BLOCKED) but a real cycle signal, so we
  // still ask to read whatever the user logged in Apple Health.
  "HKCategoryTypeIdentifierCervicalMucusQuality",
];


// Category-sample value for a symptom write. Most symptoms use
// HKCategoryValueSeverity (0=unspecified…4=severe); we write 3 (moderate) as
// Solis doesn't capture per-symptom severity. Two identifiers use different
// enums that would REJECT a value of 3, so they are special-cased.
function categoryValueForSymptom(hkId: string): number {
  // Each HealthKit category identifier accepts values from ONE specific enum;
  // writing a value from the wrong enum is rejected by HealthKit. Values below
  // are the canonical Apple enums verified against @kingstinct v14.

  // CategoryValuePresence.present
  if (
    hkId === "HKCategoryTypeIdentifierMoodChanges" ||
    hkId === "HKCategoryTypeIdentifierSleepChanges"
  ) return 0;

  // CategoryValueAppetiteChanges.unspecified
  if (hkId === "HKCategoryTypeIdentifierAppetiteChanges") return 0;

  // CategoryValue.notApplicable — "fact" categories that carry no measured
  // value (the sample's mere existence is the datum).
  if (
    hkId === "HKCategoryTypeIdentifierInfrequentMenstrualCycles" ||
    hkId === "HKCategoryTypeIdentifierIrregularMenstrualCycles" ||
    hkId === "HKCategoryTypeIdentifierProlongedMenstrualPeriods" ||
    hkId === "HKCategoryTypeIdentifierIntermenstrualBleeding" ||
    hkId === "HKCategoryTypeIdentifierPersistentIntermenstrualBleeding" ||
    hkId === "HKCategoryTypeIdentifierLactation" ||
    hkId === "HKCategoryTypeIdentifierPregnancy" ||
    hkId === "HKCategoryTypeIdentifierSexualActivity"
  ) return 0;

  // CategoryValueVaginalBleeding.unspecified
  if (
    hkId === "HKCategoryTypeIdentifierBleedingAfterPregnancy" ||
    hkId === "HKCategoryTypeIdentifierBleedingDuringPregnancy"
  ) return 1;

  // Test-result enums — .indeterminate. Solis records that the user tapped the
  // symptom, but never asserts a positive/negative result they didn't enter.
  if (
    hkId === "HKCategoryTypeIdentifierOvulationTestResult" ||
    hkId === "HKCategoryTypeIdentifierPregnancyTestResult" ||
    hkId === "HKCategoryTypeIdentifierProgesteroneTestResult"
  ) return 3;

  return 3; // CategoryValueSeverity.moderate (default for symptom-type entries)
}

export type HealthAvailability = {
  available: boolean;
  reason?: string;
  platform: "ios" | "android" | "web" | "other";
};

// Phase 2C — Apple HealthKit full-suite parity matrix.
// These strings map directly to HKQuantityTypeIdentifier /
// HKCategoryTypeIdentifier / HKCorrelationTypeIdentifier constants that
// `react-native-health` exposes on iOS 15+.
export const HEALTHKIT_READ_TYPES: readonly string[] = [
  // Cycle & reproductive
  "MenstrualFlow",
  "CervicalMucusQuality",
  "OvulationTestResult",
  "SexualActivity",
  "IntermenstrualBleeding",
  "BasalBodyTemperature",
  // Vitals & biometrics
  "HeartRate",
  "RestingHeartRate",
  "HeartRateVariability",
  "RespiratoryRate",
  "BloodPressureSystolic",
  "BloodPressureDiastolic",
  "BodyMass",
  "StepCount",
  "ActiveEnergyBurned",
  "SleepAnalysis",
  // 13-symptom parity matrix
  "AbdominalCramps",
  "LowerBackPain",
  "PelvicPain",
  "OvulationPain",
  "BreastPain",
  "Acne",
  "Bloating",
  "AppetiteChanges",
  "Chills",
  "Constipation",
  "Diarrhea",
  "Nausea",
  "Headache",
  "HotFlashes",
  "NightSweats",
  "Fatigue",
  "MoodChanges",
  "SleepChanges",
];

export const HEALTHKIT_WRITE_TYPES: readonly string[] = [
  "MenstrualFlow",
  "CervicalMucusQuality",
  "OvulationTestResult",
  "BasalBodyTemperature",
  "BodyMass",
  "BloodPressureSystolic",
  "BloodPressureDiastolic",
  // Symptom writes for dual-directional sync
  "AbdominalCramps",
  "LowerBackPain",
  "PelvicPain",
  "OvulationPain",
  "BreastPain",
  "Acne",
  "Bloating",
  "AppetiteChanges",
  "Chills",
  "Constipation",
  "Diarrhea",
  "Nausea",
  "Headache",
  "HotFlashes",
  "NightSweats",
  "Fatigue",
  "MoodChanges",
];

// Bidirectional symptom name map — Solis's plain-English symptom labels
// (as stored in the daily log) ↔ HealthKit HKCategoryTypeIdentifier
// suffixes. Any label not in the map is dropped on write so we never
// ship a garbled identifier to HealthKit.
export const SOLIS_SYMPTOM_TO_HK: Record<string, string> = {
  "Cramps": "HKCategoryTypeIdentifierAbdominalCramps",
  "Abdominal cramps": "HKCategoryTypeIdentifierAbdominalCramps",
  "Lower back pain": "HKCategoryTypeIdentifierLowerBackPain",
  "Pelvic pain": "HKCategoryTypeIdentifierPelvicPain",
  // HealthKit has no OvulationPain symptom identifier — map ovulation-related
  // pain to the closest real category (PelvicPain).
  "Mittelschmerz": "HKCategoryTypeIdentifierPelvicPain",
  "Ovulation pain": "HKCategoryTypeIdentifierPelvicPain",
  "Breast tenderness": "HKCategoryTypeIdentifierBreastPain",
  "Breast pain": "HKCategoryTypeIdentifierBreastPain",
  "Acne": "HKCategoryTypeIdentifierAcne",
  "Bloating": "HKCategoryTypeIdentifierBloating",
  "Appetite changes": "HKCategoryTypeIdentifierAppetiteChanges",
  "Chills": "HKCategoryTypeIdentifierChills",
  "Constipation": "HKCategoryTypeIdentifierConstipation",
  "Diarrhea": "HKCategoryTypeIdentifierDiarrhea",
  "Nausea": "HKCategoryTypeIdentifierNausea",
  "Headache": "HKCategoryTypeIdentifierHeadache",
  "Hot flashes": "HKCategoryTypeIdentifierHotFlashes",
  "Night sweats": "HKCategoryTypeIdentifierNightSweats",
  "Fatigue": "HKCategoryTypeIdentifierFatigue",
  "Mood swings": "HKCategoryTypeIdentifierMoodChanges",
  "Mood changes": "HKCategoryTypeIdentifierMoodChanges",
  "Insomnia": "HKCategoryTypeIdentifierSleepChanges",

  // ---- Full symptom roster (Title-Case labels match the log-screen chips).
  //      Added so every chip in the picker syncs to Apple Health. ----
  "Abdominal Cramps": "HKCategoryTypeIdentifierAbdominalCramps",
  "Appetite Changes": "HKCategoryTypeIdentifierAppetiteChanges",
  "Bladder Incontinence": "HKCategoryTypeIdentifierBladderIncontinence",
  "Bleeding After Pregnancy": "HKCategoryTypeIdentifierBleedingAfterPregnancy",
  "Bleeding During Pregnancy": "HKCategoryTypeIdentifierBleedingDuringPregnancy",
  "Breast Pain": "HKCategoryTypeIdentifierBreastPain",
  "Diarrhoea": "HKCategoryTypeIdentifierDiarrhea",
  "Dry Skin": "HKCategoryTypeIdentifierDrySkin",
  "Hair Loss": "HKCategoryTypeIdentifierHairLoss",
  "Hot Flushes": "HKCategoryTypeIdentifierHotFlashes",
  "Infrequent Periods": "HKCategoryTypeIdentifierInfrequentMenstrualCycles",
  "Irregular Cycles": "HKCategoryTypeIdentifierIrregularMenstrualCycles",
  "Lactation": "HKCategoryTypeIdentifierLactation",
  "Lower Back Pain": "HKCategoryTypeIdentifierLowerBackPain",
  "Memory Lapse": "HKCategoryTypeIdentifierMemoryLapse",
  "Mood Changes": "HKCategoryTypeIdentifierMoodChanges",
  "Night Sweats": "HKCategoryTypeIdentifierNightSweats",
  "Ovulation Test Result": "HKCategoryTypeIdentifierOvulationTestResult",
  "Pelvic Pain": "HKCategoryTypeIdentifierPelvicPain",
  "Persistent Spotting": "HKCategoryTypeIdentifierPersistentIntermenstrualBleeding",
  "Pregnancy": "HKCategoryTypeIdentifierPregnancy",
  "Pregnancy Test Result": "HKCategoryTypeIdentifierPregnancyTestResult",
  "Progesterone Test Result": "HKCategoryTypeIdentifierProgesteroneTestResult",
  "Prolonged Periods": "HKCategoryTypeIdentifierProlongedMenstrualPeriods",
  "Sexual Activity": "HKCategoryTypeIdentifierSexualActivity",
  "Sleep Changes": "HKCategoryTypeIdentifierSleepChanges",
  "Spotting": "HKCategoryTypeIdentifierIntermenstrualBleeding",
  "Vaginal Dryness": "HKCategoryTypeIdentifierVaginalDryness",
  // Intentionally NOT mapped (logged in Solis, but no category write-back):
  //   "Basal Body Temperature" — a HealthKit *quantity*, written via the
  //     numeric temperature field, not a category.
  //   "Menstruation" — written via the Flow selector (MenstrualFlow).
  //   "Cervical Mucus Quality" — no neutral value exists (dry/sticky/creamy/
  //     watery/eggWhite), so we don't fabricate one.
};

const HK_TO_SOLIS_SYMPTOM: Record<string, string> = Object.fromEntries(
  Object.entries(SOLIS_SYMPTOM_TO_HK).map(([k, v]) => [v, k]),
);

export function getHealthAvailability(): HealthAvailability {
  const p = (Platform.OS as HealthAvailability["platform"]) || "other";
  if (inExpoGo) {
    return {
      available: false,
      platform: p,
      reason:
        "HealthKit / Health Connect requires a development or production build (not Expo Go). Install a development or production build to enable real wearable data.",
    };
  }
  if (p === "ios") {
    try {
      const HK = loadHealthKit();
      // isHealthDataAvailable() is a synchronous Nitro call returning a
      // boolean; it throws if the native module isn't present (treated as
      // unavailable below).
      if (HK && typeof HK.isHealthDataAvailable === "function" && HK.isHealthDataAvailable()) {
        return { available: true, platform: p };
      }
    } catch {
      /* fall through to unavailable */
    }
    return {
      available: false,
      platform: p,
      reason:
        "Apple HealthKit isn't available in this build. Install the latest native build and reopen Solis, then try again.",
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

/**
 * Phase 2C — Explicit HealthKit initialization.
 *
 * Fires `AppleHealthKit.initHealthKit(...)` on iOS with the full parity
 * matrix. THIS is what makes Solis appear under
 * Settings → Privacy & Security → Health → Sources → Apps. Without this
 * call the native permission sheet opens once but iOS never persists the
 * app under its Sources roster.
 */
// Category types we deliberately NEVER ask to WRITE, only to read.
//
// Apple computes the four "cycle deviation" types itself from the user's logged
// cycle history (iOS 16+ Cycle Tracking), and the rest are reproductive-state /
// test-result records Solis has no business authoring. HealthKit raises an
// NSInvalidArgumentException when asked to share a type it will not let an app
// write -- and that exception is uncatchable from JS (see the crash guard
// below), so it takes the whole app down.
//
// NOTE: the library's own `CategoryTypeIdentifierWriteable` union does NOT
// encode Apple's sharing rules -- it is generated from the identifier list and
// excludes only five obvious event types -- so it cannot be used as the guard.
// These entered our toShare set with the 38-symptom roster (2026-07-24), first
// shipped in build 113, which is exactly when the crash reports began.
const HK_WRITE_BLOCKED: ReadonlySet<string> = new Set([
  // Apple-derived cycle deviations
  "HKCategoryTypeIdentifierInfrequentMenstrualCycles",
  "HKCategoryTypeIdentifierIrregularMenstrualCycles",
  "HKCategoryTypeIdentifierProlongedMenstrualPeriods",
  "HKCategoryTypeIdentifierPersistentIntermenstrualBleeding",
  // Reproductive state / results we only ever read
  "HKCategoryTypeIdentifierPregnancy",
  "HKCategoryTypeIdentifierLactation",
  "HKCategoryTypeIdentifierSexualActivity",
  "HKCategoryTypeIdentifierBleedingAfterPregnancy",
  "HKCategoryTypeIdentifierBleedingDuringPregnancy",
  "HKCategoryTypeIdentifierOvulationTestResult",
  "HKCategoryTypeIdentifierPregnancyTestResult",
  "HKCategoryTypeIdentifierProgesteroneTestResult",
  "HKCategoryTypeIdentifierCervicalMucusQuality",
]);

/** May Solis write this HealthKit identifier? */
export function isHkWritable(identifier: string): boolean {
  return !HK_WRITE_BLOCKED.has(identifier);
}

/**
 * The exact payload handed to requestAuthorization. Pure, so the read/write
 * split can be asserted in tests/health-auth-guard without a device.
 */
export function buildHealthAuthRequest(opts?: {
  /** Ask for WRITE access too. Off by default -- see the note below. */
  includeWrite?: boolean;
  /** Identifiers proven to kill the app; never requested again. */
  blacklist?: readonly string[];
}): {
  toRead: string[];
  toShare: string[];
} {
  const symptomIds = Array.from(new Set(Object.values(SOLIS_SYMPTOM_TO_HK))).filter(Boolean);
  const toRead = [...HK_QUANTITY_READ_IDS, ...HK_CATEGORY_READ_IDS, ...symptomIds];
  // READ-ONLY BY DEFAULT. Everything Solis shows the user -- the biometric
  // summary, sleep, symptoms pulled back from Apple Health -- needs reads only.
  // Asking for WRITE access is what HealthKit was rejecting with an uncatchable
  // ObjC exception in build 115, and a read-only request cannot fail that way:
  // there is no share list to validate. Write-back is therefore opt-in and
  // requested one identifier at a time (see requestHealthWriteAccess).
  const blacklist = new Set(opts?.blacklist ?? []);
  // The sentinel means write access itself proved fatal on this install, so the
  // whole share list is off -- not just one identifier.
  const writeAllowed = opts?.includeWrite === true && !blacklist.has(WRITE_BLACKLIST_ALL);
  const toShare = writeAllowed
    ? [
        "HKQuantityTypeIdentifierBasalBodyTemperature",
        "HKQuantityTypeIdentifierBodyMass",
        "HKQuantityTypeIdentifierBloodPressureSystolic",
        "HKQuantityTypeIdentifierBloodPressureDiastolic",
        "HKCategoryTypeIdentifierMenstrualFlow",
        ...symptomIds.filter(isHkWritable),
      ].filter((id) => !blacklist.has(id))
    : [];
  return { toRead: Array.from(new Set(toRead)), toShare: Array.from(new Set(toShare)) };
}

export type HealthPermissionResult = { granted: boolean; reason?: string };

/**
 * Ask iOS / Android for health permission -- guarded. See the
 * "requestAuthorization crash guard" block below for why every one of these
 * guards exists; the short version is that the underlying native call can kill
 * the process in a way JS cannot catch, so it only ever runs on a deliberate
 * user tap, once per install, one at a time, in the foreground.
 *
 * `interactive: false` (the silent auto-sync) NEVER enters the native call --
 * it just reports whether permission was already granted. Reads do not need it:
 * an unauthorized HealthKit query returns no samples rather than throwing.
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
            Platform.OS === "android"
              ? "Health Connect has not been connected yet — tap Connect on Today, Profile or Settings once."
              : "Apple Health has not been connected yet — tap Connect on Today, Profile or Settings once.",
        };
  }

  // iOS shows the permission sheet once per install. Once it has been through,
  // re-requesting achieves nothing and is the exact call that can kill the
  // process -- so don't make it again. The one exception: the app now reads a
  // type the user was never asked about (Time in Daylight, added Oct 2026).
  // Without this, every install that connected before that change returned
  // here forever and iOS never offered the new type. iOS only shows the sheet
  // for types it has not asked about yet, and this request is read-only (the
  // crash was the write half), so it runs once per added type, not per tap.
  if ((await hasRequestedHealthAuth()) && !(await hasUnrequestedReadTypes())) {
    // Android, unlike iOS, tells us what is actually granted. If the user has
    // since revoked everything in Health Connect, ask again instead of
    // reporting a grant that no longer exists.
    if (Platform.OS !== "android" || (await hcHasAnyReadGrant())) {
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
        Platform.OS === "android"
          ? "Health Connect could not be reached on this version of Solis. Please update Solis from the Play Store and try again."
          : "Apple Health could not be reached on this build. Please install the latest TestFlight build and try again.",
    };
  }

  // The iOS permission sheet must be presented by an active app.
  if (Platform.OS === "ios" && AppState.currentState !== "active") {
    return {
      granted: false,
      reason: "Apple Health can only be connected while the app is open.",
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

/**
 * Opt-in: ask Apple Health for WRITE access so Solis can mirror what the user
 * logs. Separate from the read request on purpose -- the write half is the part
 * HealthKit was rejecting fatally, so it is never bundled with the reads the app
 * actually depends on, and it only ever runs when the user asks for it.
 *
 * Self-healing: the attempt is breadcrumbed. If the process dies inside it, the
 * next launch (auditHealthAuthCrash) turns write-back off for good. Reads --
 * i.e. the biometric summary, sleep, symptoms -- are untouched either way.
 */
export async function requestHealthWriteAccess(): Promise<HealthPermissionResult> {
  const a = getHealthAvailability();
  if (!a.available) {
    return { granted: false, reason: a.reason || "Native health module unavailable" };
  }
  const blacklist = await healthWriteBlacklist();
  if (blacklist.includes(WRITE_BLACKLIST_ALL)) {
    return {
      granted: false,
      reason:
        "Apple Health refused to let Solis write to your Health data on this device, so Solis only reads from it.",
    };
  }
  if (Platform.OS === "ios" && AppState.currentState !== "active") {
    return { granted: false, reason: "Apple Health can only be connected while the app is open." };
  }
  if (authInFlight) await authInFlight.catch(() => undefined);

  const HK = loadHealthKit();
  if (!HK || typeof HK.requestAuthorization !== "function") {
    return { granted: false, reason: "Apple HealthKit module unavailable in this build." };
  }
  const { toShare } = buildHealthAuthRequest({ includeWrite: true, blacklist });
  if (toShare.length === 0) {
    return { granted: false, reason: "Nothing to write." };
  }
  try {
    await storage.setItem(WRITE_PROBE_KEY, `${toShare.length} write types`);
    const granted = await HK.requestAuthorization({ toRead: [], toShare });
    await storage.setItem(WRITE_PROBE_KEY, "");
    await setHealthWriteBackEnabled(!!granted);
    return { granted: !!granted };
  } catch (e) {
    await storage.setItem(WRITE_PROBE_KEY, "");
    return { granted: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

async function runNativeHealthAuthRequest(): Promise<HealthPermissionResult> {
  const a = getHealthAvailability();
  if (!a.available) {
    return { granted: false, reason: a.reason || "Native health module unavailable" };
  }
  if (a.platform === "ios") {
    try {
      const HK = loadHealthKit();
      if (!HK || typeof HK.requestAuthorization !== "function") {
        return { granted: false, reason: "Apple HealthKit module unavailable in this build." };
      }
      const { toRead, toShare } = buildHealthAuthRequest();
      // requestAuthorization resolves true once the permission sheet has been
      // presented/handled. Apple never reveals read-grant status, so this is
      // the strongest signal available — same semantics as the old
      // initHealthKit success callback.
      // Breadcrumb: if the process dies inside the call below, this key is
      // still set at the next launch and auditHealthAuthCrash() disables the
      // call for this install instead of letting it crash again.
      await storage.setItem(AUTH_ATTEMPT_KEY, new Date().toISOString());
      const granted = await HK.requestAuthorization({ toRead, toShare });
      await storage.setItem(AUTH_ATTEMPT_KEY, "");
      await storage.setItem(AUTH_DONE_KEY, true);
      await storage.setItem(AUTH_READ_TYPES_KEY, JSON.stringify(toRead));
      return { granted: !!granted };
    } catch (e) {
      return { granted: false, reason: e instanceof Error ? e.message : String(e) };
    }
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

/** Map a HKCategoryTypeIdentifier suffix to the closest Health Connect
 *  RecordType name. Returns null when Health Connect has no analog. */
export function hkToHealthConnect(hkType: string): string | null {
  const table: Record<string, string> = {
    // react-native-health-connect record-type names (no "Record" suffix).
    "HeartRate": "HeartRate",
    "RestingHeartRate": "RestingHeartRate",
    "HeartRateVariability": "HeartRateVariabilityRmssd",
    "RespiratoryRate": "RespiratoryRate",
    "BloodPressureSystolic": "BloodPressure",
    "BloodPressureDiastolic": "BloodPressure",
    "BodyMass": "Weight",
    "BasalBodyTemperature": "BasalBodyTemperature",
    "StepCount": "Steps",
    "ActiveEnergyBurned": "ActiveCaloriesBurned",
    "SleepAnalysis": "SleepSession",
    "MenstrualFlow": "MenstruationFlow",
    "CervicalMucusQuality": "CervicalMucus",
    "OvulationTestResult": "OvulationTest",
    "IntermenstrualBleeding": "IntermenstrualBleeding",
    "SexualActivity": "SexualActivity",
  };
  return table[hkType] || null;
}

/** Convert HKCategoryValueMenstrualFlow numeric codes to Solis flow strings. */
function mapHkMenstrualFlow(value: unknown): HealthRow["menstrual_flow"] | undefined {
  const v = typeof value === "number" ? value : parseInt(String(value ?? ""), 10);
  // HKCategoryValueMenstrualFlow: 1=Unspecified, 2=Light, 3=Medium, 4=Heavy, 5=None
  if (v === 2) return "light";
  if (v === 3) return "medium";
  if (v === 4) return "heavy";
  if (v === 5) return "none";
  return undefined;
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

/**
 * identifier -> canonical Solis symptom label, for the READ direction.
 *
 * SOLIS_SYMPTOM_TO_HK is label -> identifier and several labels share one
 * identifier (legacy "Hot flashes" and roster "Hot Flushes" are both
 * HKCategoryTypeIdentifierHotFlashes). Later keys win, which yields the label
 * from the current 38-item chip roster -- the vocabulary the log screen and the
 * backend use.
 */
export function hkSymptomReadMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [label, id] of Object.entries(SOLIS_SYMPTOM_TO_HK)) {
    if (id) out[id] = label;
  }
  return out;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function pullFromHealthKit(days: number, endDaysAgo = 0): Promise<HealthRow[]> {
  try {
    const HK = loadHealthKit();
    if (!HK || typeof HK.queryQuantitySamples !== "function") return [];
    const end = new Date(Date.now() - endDaysAgo * 24 * 3600 * 1000);
    const start = new Date(end.getTime() - days * 24 * 3600 * 1000);
    // Kingstinct nests date bounds under `filter.date` and REQUIRES a numeric
    // `limit`. Keep the cap SMALL: these queries run 7-wide concurrently and
    // an effectively-unbounded cap can materialise years of samples at once
    // on a heavy Health database (jetsam/OOM kill). 2000 samples comfortably
    // covers a 14-day window for every type we read. Samples come back with
    // Date objects, which we normalise to ISO strings below.
    const baseOpts = {
      filter: { date: { startDate: start, endDate: end } },
      limit: 2000,
      ascending: true,
    };

    const qty = async (identifier: string, unit: string): Promise<Sample[]> => {
      try {
        const samples = await HK.queryQuantitySamples(identifier, { ...baseOpts, unit });
        return (samples || []).map((s: { quantity?: number; startDate?: Date | string }) => ({
          value: typeof s?.quantity === "number" ? s.quantity : undefined,
          startDate:
            s?.startDate instanceof Date ? s.startDate.toISOString() : String(s?.startDate ?? ""),
        }));
      } catch {
        return [];
      }
    };

    const [rhr, hrv, bbt, systolic, diastolic, weight, resp] = await Promise.all([
      qty("HKQuantityTypeIdentifierRestingHeartRate", "count/min"),
      qty("HKQuantityTypeIdentifierHeartRateVariabilitySDNN", "ms"),
      qty("HKQuantityTypeIdentifierBasalBodyTemperature", "degC"),
      qty("HKQuantityTypeIdentifierBloodPressureSystolic", "mmHg"),
      qty("HKQuantityTypeIdentifierBloodPressureDiastolic", "mmHg"),
      qty("HKQuantityTypeIdentifierBodyMass", "kg"),
      qty("HKQuantityTypeIdentifierRespiratoryRate", "count/min"),
    ]);

    // Time in Daylight, summed per LOCAL calendar day (a UTC slice would put
    // an evening walk on the wrong day). Queried newest-first so that if the
    // sample cap is ever reached it is the oldest days that drop, not today.
    // Older watches simply return nothing and no daylight value is sent.
    const daylightByDay: Record<string, number> = {};
    try {
      const ds = await HK.queryQuantitySamples("HKQuantityTypeIdentifierTimeInDaylight", {
        ...baseOpts,
        ascending: false,
        unit: "min",
      });
      for (const s of ds || []) {
        const q = s?.quantity;
        const d = s?.startDate instanceof Date ? s.startDate : new Date(String(s?.startDate ?? ""));
        if (typeof q !== "number" || !Number.isFinite(q) || Number.isNaN(d.getTime())) continue;
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        daylightByDay[iso] = (daylightByDay[iso] || 0) + q;
      }
    } catch {
      /* type unavailable on this device -- no daylight rows */
    }

    // Steps: one deduplicated total per LOCAL day. Summing raw samples would
    // double-count -- iPhone and Apple Watch both record steps for the same
    // walk; HealthKit's statistics query merges sources the way the Health
    // app does. Queried on its own, after the batch above.
    const stepsByDay: Record<string, number> = {};
    try {
      if (typeof HK.queryStatisticsCollectionForQuantity === "function") {
        const anchor = new Date(start);
        anchor.setHours(0, 0, 0, 0);
        const buckets = await HK.queryStatisticsCollectionForQuantity(
          "HKQuantityTypeIdentifierStepCount",
          ["cumulativeSum"],
          anchor,
          { day: 1 },
          { filter: { date: { startDate: anchor, endDate: end } }, unit: "count" },
        );
        for (const b of buckets || []) {
          const q = b?.sumQuantity?.quantity;
          const d = b?.startDate instanceof Date ? b.startDate : new Date(String(b?.startDate ?? ""));
          if (typeof q !== "number" || !Number.isFinite(q) || q <= 0 || Number.isNaN(d.getTime())) continue;
          stepsByDay[isoDate(d)] = Math.round(q);
        }
      }
    } catch {
      /* not authorised yet / unavailable -- no steps rows */
    }

    // Menstrual flow via the category query (category samples have no unit).
    let flow: { value?: unknown; startDate: string }[] = [];
    try {
      const fs =
        typeof HK.queryCategorySamples === "function"
          ? await HK.queryCategorySamples("HKCategoryTypeIdentifierMenstrualFlow", {
              filter: { date: { startDate: start, endDate: end } },
              limit: 2000,
              ascending: true,
            })
          : [];
      flow = (fs || []).map((s: { value?: unknown; startDate?: Date | string }) => ({
        value: s?.value,
        startDate:
          s?.startDate instanceof Date ? s.startDate.toISOString() : String(s?.startDate ?? ""),
      }));
    } catch {
      flow = [];
    }

    // Sleep -- HKCategoryTypeIdentifierSleepAnalysis. Each sample is ONE
    // segment (inBed / awake / core / deep / REM) carrying a start and an end,
    // so hours must be summed from segment durations; Apple exposes no single
    // "sleep total" sample to average. A night is attributed to the day the
    // user WOKE UP on (endDate), which is how Apple Health groups it too.
    let sleepSegments: SleepSegment[] = [];
    try {
      const ss =
        typeof HK.queryCategorySamples === "function"
          ? await HK.queryCategorySamples("HKCategoryTypeIdentifierSleepAnalysis", {
              filter: { date: { startDate: start, endDate: end } },
              limit: 2000,
              ascending: true,
            })
          : [];
      sleepSegments = (ss || []).map(
        (x: { value?: unknown; startDate?: Date | string; endDate?: Date | string }) => ({
          value: x?.value,
          startDate:
            x?.startDate instanceof Date ? x.startDate.toISOString() : String(x?.startDate ?? ""),
          endDate:
            x?.endDate instanceof Date ? x.endDate.toISOString() : String(x?.endDate ?? ""),
        }),
      );
    } catch {
      sleepSegments = [];
    }
    const sleepByDay = sleepHoursByDay(sleepSegments);

    // Symptoms -- the READ direction. Solis already WRITES its symptoms into
    // Apple Health, but never read them back, so anything the user logged in
    // Apple Health (Cycle Tracking, or another app) never showed up in the
    // Solis daily log. Queried in small batches: these are sparse category
    // samples, and a 35-wide concurrent fan-out into the native layer is the
    // kind of pressure the launch-crash guard exists to avoid.
    const symptomLabelByIdentifier = hkSymptomReadMap();
    const symptomsByDay: Record<string, Set<string>> = {};
    if (typeof HK.queryCategorySamples === "function") {
      for (const batch of chunk(Object.keys(symptomLabelByIdentifier), 6)) {
        await Promise.all(
          batch.map(async (identifier) => {
            try {
              const rows = await HK.queryCategorySamples(identifier, {
                filter: { date: { startDate: start, endDate: end } },
                limit: 500,
                ascending: true,
              });
              for (const sample of rows || []) {
                const raw = (sample as { startDate?: Date | string })?.startDate;
                const when = raw instanceof Date ? raw : new Date(String(raw ?? ""));
                if (Number.isNaN(when.getTime())) continue;
                const iso = isoDate(when);
                (symptomsByDay[iso] = symptomsByDay[iso] || new Set()).add(
                  symptomLabelByIdentifier[identifier],
                );
              }
            } catch {
              // A single unavailable identifier must not sink the whole sync.
            }
          }),
        );
      }
    }

    const dayMap: Record<string, HealthRow> = {};
    const ensureDay = (iso: string): HealthRow => {
      if (!dayMap[iso]) dayMap[iso] = { date: iso, source: "healthkit" };
      return dayMap[iso];
    };

    for (const [iso, v] of Object.entries(averageByDay(rhr))) ensureDay(iso).rhr = Math.round(v);
    for (const [iso, v] of Object.entries(averageByDay(hrv))) ensureDay(iso).hrv = Math.round(v * 10) / 10;
    for (const [iso, v] of Object.entries(averageByDay(bbt))) ensureDay(iso).bbt = Math.round(v * 100) / 100;
    for (const [iso, v] of Object.entries(averageByDay(systolic))) ensureDay(iso).systolic = Math.round(v);
    for (const [iso, v] of Object.entries(averageByDay(diastolic))) ensureDay(iso).diastolic = Math.round(v);
    for (const [iso, v] of Object.entries(averageByDay(weight))) ensureDay(iso).weight_kg = Math.round(v * 10) / 10;
    for (const [iso, v] of Object.entries(averageByDay(resp))) ensureDay(iso).resp_rate = Math.round(v * 10) / 10;
    for (const [iso, v] of Object.entries(daylightByDay)) ensureDay(iso).daylight_minutes = Math.round(v);
    for (const [iso, v] of Object.entries(stepsByDay)) ensureDay(iso).steps = v;
    for (const [iso, labels] of Object.entries(symptomsByDay)) {
      if (labels.size > 0) ensureDay(iso).symptoms = Array.from(labels).sort();
    }
    for (const [iso, v] of Object.entries(sleepByDay)) {
      const row = ensureDay(iso);
      // Only set a stage when the night actually produced it -- a 0 would be
      // indistinguishable from "no data" once it reaches the backend.
      if (v.total > 0) row.sleep_total = v.total;
      if (v.deep > 0) row.sleep_deep = v.deep;
      if (v.rem > 0) row.sleep_rem = v.rem;
      if (v.light > 0) row.sleep_light = v.light;
    }

    // Menstrual flow: most recent sample per day.
    if (Array.isArray(flow)) {
      const latest: Record<string, unknown> = {};
      for (const s of flow) {
        const iso = (s.startDate || "").slice(0, 10);
        if (!iso) continue;
        latest[iso] = s.value;
      }
      for (const [iso, v] of Object.entries(latest)) {
        const mapped = mapHkMenstrualFlow(v);
        if (mapped) ensureDay(iso).menstrual_flow = mapped;
      }
    }

    return Object.values(dayMap).sort((a, b) => (a.date < b.date ? -1 : 1));
  } catch {
    return [];
  }
}

const SLEEP_IN_BED_HK = 0;
// Health Connect SleepStageType -> HKCategoryValueSleepAnalysis, so Android
// sleep goes through the exact same sleepHoursByDay() fold as iOS.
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

    // averageByDay() buckets by the phone's LOCAL day, same as iOS.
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
  if (a.platform === "ios" || a.platform === "android") {
    const rows =
      a.platform === "ios"
        ? await pullFromHealthKit(days, endDaysAgo)
        : await pullFromHealthConnect(days, endDaysAgo);
    // We came back from a full round-trip through the native health layer
    // without the process dying, so it is safe for the background
    // auto-sync to use it from now on. See isHealthNativeProven().
    await markHealthNativeProven();
    return rows;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Phase 2C · Batch 7 — Write-back (Solis → HealthKit).
// ---------------------------------------------------------------------------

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

/** Convert Solis log entries into HealthKit category/quantity writes. */
async function writeToHealthKit(entries: SolisLogEntry[]): Promise<PushResult> {
  // Write-back is opt-in (requestHealthWriteAccess) and self-disables if it ever
  // proves fatal, so nothing here runs unless the user turned it on.
  if (!(await isHealthWriteBackEnabled())) {
    return { wrote: 0, skipped: entries.length, reason: "Write-back is off" };
  }
  // Saving a type Apple does not let apps author can throw natively, the same
  // way requesting share access for it does. isHkWritable() is the single
  // source of truth for both paths.
  try {
    const HK = loadHealthKit();
    if (!HK || typeof HK.saveCategorySample !== "function" || typeof HK.saveQuantitySample !== "function") {
      return { wrote: 0, skipped: entries.length, reason: "Apple HealthKit module unavailable" };
    }
    let wrote = 0;
    let skipped = 0;
    for (const e of entries) {
      // Anchor each write at noon of the log day.
      const at = new Date(`${e.date}T12:00:00.000Z`);
      // Symptoms — one category sample per mapped identifier.
      for (const s of e.symptoms || []) {
        const hkId = SOLIS_SYMPTOM_TO_HK[s];
        // Unmapped, or a type Apple derives itself / does not let apps author:
        // saving it is a native throw waiting to happen, and it is not covered
        // by our authorization request either.
        if (!hkId || !isHkWritable(hkId)) { skipped += 1; continue; }
        try {
          await HK.saveCategorySample(hkId, categoryValueForSymptom(hkId), at, at);
          wrote += 1;
        } catch {
          skipped += 1;
        }
      }
      // BBT (°C)
      if (typeof e.bbt === "number") {
        try {
          await HK.saveQuantitySample("HKQuantityTypeIdentifierBasalBodyTemperature", "degC", e.bbt, at, at);
          wrote += 1;
        } catch { skipped += 1; }
      }
      // Weight (kg)
      if (typeof e.weight_kg === "number") {
        try {
          await HK.saveQuantitySample("HKQuantityTypeIdentifierBodyMass", "kg", e.weight_kg, at, at);
          wrote += 1;
        } catch { skipped += 1; }
      }
      // Blood pressure — written as separate systolic/diastolic quantity
      // samples (the Nitro API exposes no BP-correlation helper).
      if (typeof e.systolic === "number") {
        try {
          await HK.saveQuantitySample("HKQuantityTypeIdentifierBloodPressureSystolic", "mmHg", e.systolic, at, at);
          wrote += 1;
        } catch { skipped += 1; }
      }
      if (typeof e.diastolic === "number") {
        try {
          await HK.saveQuantitySample("HKQuantityTypeIdentifierBloodPressureDiastolic", "mmHg", e.diastolic, at, at);
          wrote += 1;
        } catch { skipped += 1; }
      }
      // Menstrual flow (HKCategoryValueMenstrualFlow: light2/medium3/heavy4/none5).
      if (e.menstrual_flow) {
        const flowMap = { none: 5, light: 2, medium: 3, heavy: 4 } as const;
        try {
          await HK.saveCategorySample("HKCategoryTypeIdentifierMenstrualFlow", flowMap[e.menstrual_flow], at, at);
          wrote += 1;
        } catch { skipped += 1; }
      }
    }
    return { wrote, skipped };
  } catch (err) {
    return { wrote: 0, skipped: entries.length, reason: err instanceof Error ? err.message : String(err) };
  }
}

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
  if (a.platform === "ios") return writeToHealthKit(entries);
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

// --- requestAuthorization crash guard -------------------------------------
// CRASH HISTORY (build 115, 2026-08-03): HKHealthStore.requestAuthorization
// raised an unhandled Objective-C exception inside the library's Swift
// continuation (CoreModule.swift:186), which traps the process with SIGTRAP.
// A JS try/catch cannot intercept it -- the app just dies. Every identifier we
// pass was verified valid and writeable against the library's own enums, and
// both Info.plist usage descriptions are present in that build, so the trigger
// is the CALL itself, not its arguments.
//
// So the rule is now: only a deliberate user tap may ever enter that call, it
// is never re-entered concurrently, never runs while the app is backgrounded,
// and it is only needed ONCE per install (iOS shows the sheet once). A
// breadcrumb is written before the call and cleared after it: if the app is
// found at startup with the breadcrumb still set, the previous attempt killed
// the process, and the call is disabled for this install so the app can never
// crash-loop on it -- the user gets an explanation instead of a dead app.
const AUTH_DONE_KEY = "solis.health.auth_requested";
/** The READ types the last completed iOS permission request asked for. */
const AUTH_READ_TYPES_KEY = "solis.health.auth_read_types";
// Write-back (Solis -> Apple Health) is OFF until the user asks for it, and is
// requested ONE identifier at a time. Each attempt leaves the identifier in
// WRITE_PROBE_KEY; if the app dies inside that call, the next launch finds it
// there and blacklists exactly that identifier, so the app teaches itself which
// type HealthKit refuses without anyone having to read a native exception.
const WRITE_BACK_KEY = "solis.health.write_back";
const WRITE_PROBE_KEY = "solis.health.write_probe";
const WRITE_BLACKLIST_KEY = "solis.health.write_blacklist";
/** Blacklist sentinel: the whole write request proved fatal. */
const WRITE_BLACKLIST_ALL = "__all__";
const AUTH_ATTEMPT_KEY = "solis.health.auth_attempt_at";
const AUTH_UNSAFE_KEY = "solis.health.auth_unsafe";
// Which build tripped AUTH_UNSAFE_KEY. Without this the flag was a
// one-way latch that outlived the broken build -- see isHealthAuthUnsafe().
const AUTH_UNSAFE_BUILD_KEY = "solis.health.auth_unsafe_build";

/** In-flight authorization request, so two callers can never overlap. */
let authInFlight: Promise<{ granted: boolean; reason?: string }> | null = null;

/** True once the iOS permission sheet has been through successfully. */
export async function hasRequestedHealthAuth(): Promise<boolean> {
  return (await storage.getItem<boolean>(AUTH_DONE_KEY, false)) === true;
}

/**
 * True when iOS has not yet been asked to READ a type the app now reads.
 * Installs from before this key existed recorded no list, so they count as
 * missing every type -- which is right: the one re-request iOS then shows
 * offers only the types it never asked about.
 */
export async function hasUnrequestedReadTypes(): Promise<boolean> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return false;
  let asked: unknown = [];
  try {
    asked = JSON.parse((await storage.getItem<string>(AUTH_READ_TYPES_KEY, "[]")) || "[]");
  } catch {
    asked = [];
  }
  const askedSet = new Set(Array.isArray(asked) ? (asked as string[]) : []);
  const wanted = Platform.OS === "android" ? HC_READ_RECORD_TYPES : buildHealthAuthRequest().toRead;
  return wanted.some((id) => !askedSet.has(id));
}

/** Identifiers that killed the app when write access was requested for them. */
export async function healthWriteBlacklist(): Promise<string[]> {
  const raw = await storage.getItem<string>(WRITE_BLACKLIST_KEY, "");
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

async function blacklistHealthWrite(identifier: string): Promise<void> {
  const current = await healthWriteBlacklist();
  if (current.includes(identifier)) return;
  await storage.setItem(WRITE_BLACKLIST_KEY, JSON.stringify([...current, identifier]));
}

/** Has the user opted into writing Solis logs back to Apple Health? */
export async function isHealthWriteBackEnabled(): Promise<boolean> {
  return (await storage.getItem<boolean>(WRITE_BACK_KEY, false)) === true;
}

export async function setHealthWriteBackEnabled(on: boolean): Promise<void> {
  await storage.setItem(WRITE_BACK_KEY, on);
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
    const parts = [c.version, c.ios?.buildNumber, c.android?.versionCode]
      .filter((v) => v !== undefined && v !== null && v !== "")
      .map(String);
    return parts.length ? parts.join("-") : "";
  } catch {
    return "";
  }
}

/**
 * True when a previous authorization attempt took the app down with it.
 *
 * Scoped to the build that crashed, and this is the whole point: the switch
 * used to be a one-way latch written once and cleared nowhere, so a single
 * crash disabled Apple Health for the lifetime of the install. The message it
 * produced told the user to "install the latest TestFlight build and try
 * again" -- advice nobody could act on, because app storage survives a
 * TestFlight update, so the flag came straight back and only deleting and
 * reinstalling the app would clear it. Reads return no samples rather than
 * failing loudly, so the result was a permanently silent "Pulled: 0 days".
 *
 * Now the crashing build is recorded with the flag. Land on a different build
 * and the switch releases, so the instruction the app gives is one the user
 * can actually follow. Worst case on a build that is still broken is a single
 * crash, after which the startup breadcrumb re-arms it -- exactly the
 * tolerance the original guard was designed around.
 *
 * A flag with no build recorded came from a version that predates this, so it
 * is treated as "some other build" and released once.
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
    "[health] Apple Health was disabled by a crash on build " +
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
  // Was the app in the middle of asking for WRITE access to one specific type?
  // Then we know exactly what to blame -- blacklist it and carry on, rather
  // than disabling Apple Health wholesale.
  const probed = await storage.getItem<string>(WRITE_PROBE_KEY, "");
  if (probed) {
    // Write access is what proved fatal -- turn that feature off and leave the
    // reads (biometric summary, sleep, symptoms) working normally.
    await blacklistHealthWrite(WRITE_BLACKLIST_ALL);
    await setHealthWriteBackEnabled(false);
    await storage.setItem(WRITE_PROBE_KEY, "");
    await storage.setItem(AUTH_ATTEMPT_KEY, "");
    console.warn(
      `[health] asking Apple Health for write access (${probed}) took the app down ` +
        "-- write-back disabled for this install; reading continues.",
    );
    return true;
  }
  const pending = await storage.getItem<string>(AUTH_ATTEMPT_KEY, "");
  if (!pending) return false;
  await storage.setItem(AUTH_UNSAFE_KEY, true);
  await storage.setItem(AUTH_UNSAFE_BUILD_KEY, buildSignature());
  await storage.setItem(AUTH_ATTEMPT_KEY, "");
  console.warn(
    "[health] previous Apple Health authorization attempt did not return " +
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

// Re-export the reverse map so tests + read pipeline can share it.
export { HK_TO_SOLIS_SYMPTOM, isoDate };

// ---------------------------------------------------------------------------
// Multi-year history import. The live sync only reads the last 14 days, so
// Solis never saw anything older. This walks backwards in 30-day windows
// (one window at a time -- never one huge query, see the OOM note in
// pullFromHealthKit) for up to 5 years, and stops once a full year in a row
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
