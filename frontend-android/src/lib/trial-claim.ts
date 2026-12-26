// On-device free-trial claim (iOS Keychain / Android Keystore via
// expo-secure-store). iOS keeps Keychain items across delete + reinstall,
// so a guest who deletes her account and reinstalls within 30 days doesn't
// get a second free voice allowance. Nothing personal is stored: only the
// claim date, the reset date and a "deleted" flag. No tracking.
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

import { req } from "@/src/lib/api";

const KEY = "solis_trial_claim_v1";
const PERIOD_DAYS = 30;

interface Claim {
  trial_claim_date: string; // YYYY-MM-DD
  next_reset_date: string; // trial_claim_date + 30 days
  deleted?: boolean; // set when the guest account was deleted
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function newClaim(): Claim {
  const now = new Date();
  const reset = new Date(now);
  reset.setDate(reset.getDate() + PERIOD_DAYS);
  return { trial_claim_date: iso(now), next_reset_date: iso(reset) };
}

async function read(): Promise<Claim | null> {
  if (Platform.OS === "web") return null;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    return raw ? (JSON.parse(raw) as Claim) : null;
  } catch {
    return null;
  }
}

async function write(c: Claim): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(c));
  } catch {
    /* best effort */
  }
}

/**
 * Guest session start. Writes a claim if none (or the old one expired).
 * If the previous guest on this device was deleted inside the window, the
 * new guest inherits that claim: the server marks this period's free
 * minutes as used until `next_reset_date`. Returns that date when locked.
 */
export async function applyGuestTrialClaim(): Promise<string | null> {
  const c = await read();
  if (!c || new Date(c.next_reset_date) <= new Date()) {
    await write(newClaim());
    return null;
  }
  if (!c.deleted) return null;
  try {
    const r = await req<{ locked: boolean; resets_at?: string }>("/usage/trial-claim", {
      method: "POST",
      body: JSON.stringify({ claim_date: c.trial_claim_date }),
    });
    await write({ ...c, deleted: false });
    return r.locked ? c.next_reset_date : null;
  } catch {
    return null;
  }
}

/** Account deletion: remember the claim so a reinstall can't reset it. */
export async function markTrialClaimDeleted(): Promise<void> {
  const c = (await read()) || newClaim();
  await write({ ...c, deleted: true });
}
