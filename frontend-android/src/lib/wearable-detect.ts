/**
 * Is a wearable (watch / ring / band) actually feeding Solis?
 *
 * "Health connected" is not the same thing. A phone on its own cannot measure
 * skin temperature, HRV, resting heart rate or breathing rate -- on iPhone
 * those come from Apple Watch, on Android from a watch/ring app writing into
 * Health Connect. Without one, those charts stay empty while everything else
 * (logging, Solis, Vault, moon, UV) works normally.
 *
 * HOW IT IS CHECKED -- deliberately with NO native call of its own. The
 * silent auto-sync (src/hooks/use-health-auto-sync.ts) already reads the last
 * 14 days from Apple Health / Health Connect a few seconds after launch, off
 * the boot path. It hands those rows to recordWearableCheck(); if any day has
 * a reading only a wearable can take, a wearable is present. Putting a health
 * call on the launch path is what crashed build 115, so this must stay a
 * by-product of that sync, never a call of its own at startup.
 */
import { storage } from "@/src/utils/storage";

/** Row fields only a body-worn sensor can produce. */
export const WEARABLE_ONLY_FIELDS = [
  "rhr",
  "hrv",
  "bbt",
  "skin_temp_delta",
  "resp_rate",
  "sleep_deep",
  "sleep_rem",
  "daylight_minutes",
] as const;

type RowLike = Partial<Record<(typeof WEARABLE_ONLY_FIELDS)[number], unknown>>;

/** Pure: does any synced day carry a wearable-only reading? */
export function rowsShowWearable(rows: readonly RowLike[] | null | undefined): boolean {
  return (rows || []).some((r) =>
    WEARABLE_ONLY_FIELDS.some((f) => typeof r?.[f] === "number" && Number.isFinite(r[f] as number)),
  );
}

export type WearableStatus = { hasWearable: boolean; checkedAt: string };

const STATUS_KEY = "solis.wearable.status";
const SNOOZE_KEY = "solis.wearable.notice_snoozed_at";
const NEVER_KEY = "solis.wearable.notice_never";
/** "Not now" hides the notice for this long. */
export const NOTICE_SNOOZE_MS = 14 * 24 * 3600 * 1000;

type Listener = (s: WearableStatus) => void;
const listeners = new Set<Listener>();

export function onWearableStatusChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function getWearableStatus(): Promise<WearableStatus | null> {
  const raw = await storage.getItem<string>(STATUS_KEY, "");
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    return typeof s?.hasWearable === "boolean" ? (s as WearableStatus) : null;
  } catch {
    return null;
  }
}

/** Called with the rows of every completed Health pull. */
export async function recordWearableCheck(
  rows: readonly RowLike[],
  now: Date = new Date(),
): Promise<WearableStatus> {
  const status: WearableStatus = { hasWearable: rowsShowWearable(rows), checkedAt: now.toISOString() };
  await storage.setItem(STATUS_KEY, JSON.stringify(status));
  listeners.forEach((fn) => {
    try {
      fn(status);
    } catch {
      /* one listener failing must not block the others */
    }
  });
  return status;
}

/** Show the "no wearable found" notice? */
export async function shouldShowNoWearableNotice(now: number = Date.now()): Promise<boolean> {
  const status = await getWearableStatus();
  if (!status || status.hasWearable) return false;
  if ((await storage.getItem<boolean>(NEVER_KEY, false)) === true) return false;
  const snoozed = await storage.getItem<string>(SNOOZE_KEY, "");
  const at = snoozed ? Date.parse(snoozed) : NaN;
  return !(Number.isFinite(at) && now - at < NOTICE_SNOOZE_MS);
}

export async function snoozeNoWearableNotice(now: Date = new Date()): Promise<void> {
  await storage.setItem(SNOOZE_KEY, now.toISOString());
}

/** "I don't have one" -- never show the notice again on this install. */
export async function dismissNoWearableNoticeForever(): Promise<void> {
  await storage.setItem(NEVER_KEY, true);
}
