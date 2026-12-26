/**
 * env-series.ts — turning raw environment samples into a chartable day
 * series. Pure functions, no React, no network: the Insights atmospheric
 * cards feed `BiometricChart` from here, and `tests/moon-and-env.test.js`
 * exercises it directly.
 *
 * The cards used to plot raw samples in arrival order, which is why they
 * read as "non-informational lines": an axis of sample indices is not an
 * axis of days, so a busy day and a quiet day occupied the same width and
 * a missing day simply vanished. Everything here works on calendar days.
 */

export interface EnvSample {
  ts: string;
  uv?: number | null;
  pressure_hpa?: number | null;
  pm2_5?: number | null;
  pollen_tree?: number | null;
  pollen_grass?: number | null;
  pollen_weed?: number | null;
  temp_c?: number | null;
}

export type EnvField =
  | "uv"
  | "pressure_hpa"
  | "pm2_5"
  | "pollen_tree"
  | "pollen_grass"
  | "pollen_weed";

function isoOf(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Local calendar date of a sample. Samples carry a UTC timestamp but the
 * axis is the user's own days, so convert rather than slicing the string.
 * An unparseable timestamp falls back to its leading 10 characters, which
 * keeps one bad row from throwing the whole card away.
 */
export function localDay(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10);
  return isoOf(d);
}

/** The last `days` calendar days, oldest first, ending today. */
export function dayAxis(days: number, today: Date = new Date()): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(isoOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)));
  }
  return out;
}

/**
 * One value per calendar day.
 *
 * `peak` is right for exposure metrics: a UV or pollen reading is about the
 * worst moment of the day, not the average of whenever the phone happened
 * to ping. `mean` is right for ambient ones (pressure, PM2.5).
 *
 * Days with no sample stay `null` so the chart draws a gap. A measured zero
 * stays zero -- "0 UV at midnight" is a reading, and collapsing it into the
 * same bucket as "never sampled" is what the null-data contract forbids.
 */
export function dailySeries(
  samples: EnvSample[],
  axis: string[],
  field: EnvField,
  mode: "peak" | "mean",
): (number | null)[] {
  const buckets = new Map<string, number[]>();
  for (const s of samples) {
    const v = s[field];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const day = localDay(s.ts);
    const b = buckets.get(day);
    if (b) b.push(v);
    else buckets.set(day, [v]);
  }
  return axis.map((day) => {
    const vals = buckets.get(day);
    if (!vals || vals.length === 0) return null;
    if (mode === "peak") return Math.max(...vals);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  });
}

/** Most recent non-null reading in a day series, or null if there is none. */
export function lastReading(series: (number | null)[]): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    const v = series[i];
    if (typeof v === "number") return v;
  }
  return null;
}

/** How many days in the window actually carry a reading. */
export function countReadings(series: (number | null)[]): number {
  return series.reduce<number>((n, v) => (typeof v === "number" ? n + 1 : n), 0);
}
