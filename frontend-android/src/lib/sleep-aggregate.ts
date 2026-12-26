/**
 * Pure per-day sleep aggregation for Apple HealthKit sleep samples.
 *
 * Kept dependency-free (no expo / react-native imports) so it can be unit
 * tested in plain node -- the folding rules here are the difference between a
 * real sleep reading and the fabricated 7.0h constant the app used to show.
 */

// HKCategoryValueSleepAnalysis buckets.
export const SLEEP_IN_BED = 0;
export const SLEEP_ASLEEP_UNSPECIFIED = 1;
export const SLEEP_AWAKE = 2;
export const SLEEP_CORE = 3;
export const SLEEP_DEEP = 4;
export const SLEEP_REM = 5;

export type SleepSegment = { value?: unknown; startDate: string; endDate: string };
export type SleepTotals = { total: number; deep: number; rem: number; light: number };

function localIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Fold sleep segments into per-day hour totals.
 *
 * - Keyed on the LOCAL date of `endDate` (the wake-up day), matching how Apple
 *   Health itself groups a night's sleep.
 * - `inBed` and `awake` segments are excluded from asleep time.
 * - `asleepUnspecified` (older watchOS and third-party trackers that report no
 *   stages) counts toward total and toward light, so a user without stage data
 *   still gets a real total instead of nothing.
 */
export function sleepHoursByDay(segments: SleepSegment[]): Record<string, SleepTotals> {
  const acc: Record<string, SleepTotals> = {};
  for (const seg of segments || []) {
    const startMs = Date.parse(seg?.startDate || "");
    const endMs = Date.parse(seg?.endDate || "");
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const hours = (endMs - startMs) / 3600000;
    if (!(hours > 0)) continue;
    const v = typeof seg.value === "number" ? seg.value : parseInt(String(seg.value ?? ""), 10);
    if (Number.isNaN(v) || v === SLEEP_IN_BED || v === SLEEP_AWAKE) continue;
    const iso = localIsoDate(new Date(endMs));
    const day = (acc[iso] = acc[iso] || { total: 0, deep: 0, rem: 0, light: 0 });
    day.total += hours;
    if (v === SLEEP_DEEP) day.deep += hours;
    else if (v === SLEEP_REM) day.rem += hours;
    else if (v === SLEEP_CORE || v === SLEEP_ASLEEP_UNSPECIFIED) day.light += hours;
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const out: Record<string, SleepTotals> = {};
  for (const [k, v] of Object.entries(acc)) {
    out[k] = { total: r1(v.total), deep: r1(v.deep), rem: r1(v.rem), light: r1(v.light) };
  }
  return out;
}
