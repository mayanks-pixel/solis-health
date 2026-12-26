/**
 * onboarding-cache.ts — Phase 14d-Final Sprint A
 *
 * Persists the full onboarding payload locally so the user is never re-prompted
 * on cold start. Mirrors the backend Profile shape but is intentionally small;
 * the source of truth still lives on /api/profile.
 */
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

import { storage } from "@/src/utils/storage";
import {
  LifePhaseGateway,
  Fitzpatrick,
  VitalityFocus,
  RoutineTrack,
} from "@/src/lib/api";

export const ONBOARDING_KEY = "solis.onboarding.v2";

export interface OnboardingPayload {
  completed: boolean;
  gateway_track: LifePhaseGateway;
  longevity_mode: boolean;
  vitality_focus: VitalityFocus[];
  routine_tracks: RoutineTrack[];
  fitzpatrick: Fitzpatrick;
  sanctuary_terms_accepted: boolean;
  saved_at: string;
}

export async function loadOnboardingCache(): Promise<OnboardingPayload | null> {
  const raw = await storage.getItem<string>(ONBOARDING_KEY, "");
  if (!raw || typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as OnboardingPayload;
  } catch {
    return null;
  }
}

export async function saveOnboardingCache(payload: OnboardingPayload): Promise<void> {
  await storage.setItem(ONBOARDING_KEY, JSON.stringify(payload));
}

/** Reset flows: forget onboarding here and in the Keychain. */
export async function clearOnboardingCache(): Promise<void> {
  await storage.removeItem(ONBOARDING_KEY);
  await clearKeychainBaseline();
}

// ── Keychain copy of the baseline ─────────────────────────────────────────
// The local data file lives in the app's Documents folder, which iOS deletes
// on uninstall. The Keychain survives updates AND reinstalls, so a small copy
// of "onboarding done + baseline profile" kept there lets a reinstalled app
// open straight on Today instead of asking for the baseline again.
const BASELINE_KEY = "solis.onboarding_baseline_v1";

/** Profile fields set during onboarding (kept well under the Keychain item size).
 *
 * Cycle data is deliberately NOT here. The Keychain outlives an uninstall, and
 * restoring `last_period_start` on a reinstall makes the server auto-fill that
 * whole period as "Flow: Medium" logs, so a deleted-and-reinstalled app showed
 * old cycle logs again. Cycle history only comes back through an encrypted
 * Backup & Restore. */
export const BASELINE_FIELDS = [
  "life_stage", "gateway_track", "longevity_mode", "vitality_focus", "routine_tracks",
  "sanctuary_terms_accepted", "date_of_birth", "first_name", "last_name", "silent_tracking",
  "transitional_mode", "locale",
] as const;

/** Keep only BASELINE_FIELDS: also strips cycle fields from copies saved by older builds. */
function pickBaseline(profile: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  if (!profile) return picked;
  for (const k of BASELINE_FIELDS) if (profile[k] !== undefined) picked[k] = profile[k];
  return picked;
}

export interface KeychainBaseline {
  uid: string;
  profile: Record<string, unknown>;
}

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}

export async function saveKeychainBaseline(uid: string, profile: Record<string, unknown>): Promise<void> {
  const value = JSON.stringify({ uid, profile: pickBaseline(profile) } satisfies KeychainBaseline);
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") localStorage.setItem(BASELINE_KEY, value);
    } else {
      await SecureStore.setItemAsync(BASELINE_KEY, value);
    }
  } catch { /* best effort: the local profile is still the source of truth */ }
}

/** The saved baseline for this account id, or null. Throws if the Keychain can't be read. */
export async function loadKeychainBaseline(uid: string): Promise<KeychainBaseline | null> {
  const raw = await secureGet(BASELINE_KEY);
  if (!raw) return null;
  try {
    const b = JSON.parse(raw) as KeychainBaseline;
    return b.uid === uid ? { uid: b.uid, profile: pickBaseline(b.profile) } : null;
  } catch {
    return null;
  }
}

export async function clearKeychainBaseline(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof localStorage !== "undefined") localStorage.removeItem(BASELINE_KEY);
    } else {
      await SecureStore.deleteItemAsync(BASELINE_KEY);
    }
  } catch { /* nothing stored */ }
}
