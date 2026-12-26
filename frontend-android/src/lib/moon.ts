/**
 * moon.ts — one lunar-phase engine for the whole app.
 *
 * Why this file exists: the app used to carry TWO disagreeing moon
 * calculations. `MoonTimelineStrip` computed the phase from a real synodic
 * reference epoch (correct), while the backend served `summary.moon` from
 * Conway's approximation, which runs ~4 days fast for every date in the
 * 2020s — so the timeline strip and the Today card could name different
 * phases for the same day. The backend now uses the identical reference
 * model (see `cycle_engine.moon_phase`), and every client-side caller
 * imports from here.
 *
 * Model: age = days elapsed since a known new moon, modulo the mean
 * synodic month. Accurate to well under a day for the app's lifetime,
 * which is all an 8-bucket phase name needs.
 */

/** Mean synodic month (new moon to new moon), in days. */
export const SYNODIC_MONTH = 29.530588853;

/** A known new moon: 2000-01-06 18:14 UTC. */
const NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14);

/** Lunar age in days [0, SYNODIC_MONTH) for an ISO "YYYY-MM-DD" date. */
export function moonAgeDays(iso: string): number {
  const [y, m, d] = iso.split("-").map((p) => parseInt(p, 10));
  if (!y || !m || !d) return 0;
  // Noon UTC keeps the answer stable regardless of the viewer's timezone.
  const ts = Date.UTC(y, m - 1, d, 12);
  const raw = (ts - NEW_MOON_EPOCH) / 86_400_000;
  return ((raw % SYNODIC_MONTH) + SYNODIC_MONTH) % SYNODIC_MONTH;
}

/**
 * Canonical 8-bucket phase name. Bucket edges are the synodic month split
 * into eight equal arcs, so "New Moon" spans the day either side of the
 * true new moon rather than a fixed integer window.
 */
export function moonPhaseName(iso: string): string {
  const age = moonAgeDays(iso);
  // "New Moon" wraps the end of the cycle as well as the start -- see the
  // note in cycle_engine.moon_phase. Without the second half of this test
  // the two days before every new moon read "Waning Crescent".
  if (age < 1.84566 || age >= SYNODIC_MONTH - 1.84566) return "New Moon";
  if (age < 5.53699) return "Waxing Crescent";
  if (age < 9.22831) return "First Quarter";
  if (age < 12.91963) return "Waxing Gibbous";
  if (age < 16.61096) return "Full Moon";
  if (age < 20.30228) return "Waning Gibbous";
  if (age < 23.99361) return "Last Quarter";
  return "Waning Crescent";
}

/** Illuminated fraction of the disc, 0-100, rounded to whole percent. */
export function moonIllumination(iso: string): number {
  const age = moonAgeDays(iso);
  const frac = (1 - Math.cos((2 * Math.PI * age) / SYNODIC_MONTH)) / 2;
  return Math.round(frac * 100);
}
