/**
 * Sprint H — Null-data interface contract helpers.
 *
 * Centralises the "does this value count as real data?" question so the
 * Today / Insights / Longevity surfaces don't drift apart over time.
 *
 *   * Positive numeric metrics (sleep hours, HRV ms, RHR bpm, BBT °C,
 *     UV index, etc.) must be > 0 and finite.
 *   * Strings must be non-blank after trim.
 *   * Arrays must have at least one element.
 *
 * Treating zero as "missing" is intentional — the SOLIS data pipeline
 * inserts hard zeros for unmounted sensors / missing HealthKit rows.
 * Rendering a "0.0h sleep" or "0 bpm RHR" tile would be a lie of omission.
 */

export function isLiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Like isLiveNumber but allows negative values (e.g. pressure deltas). */
export function isLiveSignedNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value !== 0;
}

export function isLiveString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isLiveArray<T>(value: unknown): value is T[] {
  return Array.isArray(value) && value.length > 0;
}

/**
 * Returns the first finite-positive number in the list, or null.  Useful
 * for "show this card if ANY of the user's sleep / HRV / HR readings are
 * real".
 */
export function firstLiveNumber(...values: unknown[]): number | null {
  for (const v of values) {
    if (isLiveNumber(v)) return v;
  }
  return null;
}

/** True if ANY value in the list is a live (positive, finite) number. */
export function hasAnyLive(...values: unknown[]): boolean {
  return values.some(isLiveNumber);
}
