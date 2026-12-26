/**
 * Sprint G — Chart Axis Engine
 *
 * Pure helpers for computing a stable, "nice" Y-axis scale.  Used by the
 * BiometricChart so values, tick labels, and gridlines are derived from
 * one source of truth.
 *
 *   * `niceDomain(values, opts)` — returns `{min, max, ticks, step}` using
 *     Wilkinson-style 1 / 2 / 5 step heuristics, padded so the smallest
 *     bar still has visible height.
 *
 *   * `tooltipPosition(barIndex, count, plotWidth, tooltipWidth)` — clamps
 *     the floating tooltip so its arrow stays anchored to the tapped bar
 *     while the body never overflows the chart card.
 */

export interface NiceDomainOptions {
  /** Minimum number of ticks we'd like on the axis (default 4). */
  minTicks?: number;
  /** Maximum number of ticks (default 6). */
  maxTicks?: number;
  /** Hard floor for the domain (e.g. 0 for sleep hours). */
  floor?: number;
  /** Optional ceiling for the domain. */
  ceiling?: number;
  /** Round step to integer (default false). */
  integerStep?: boolean;
  /** Render the scale anchored at zero even when all values are positive. */
  includeZero?: boolean;
  /** The axis reaches at least this value, so tiny readings don't get an axis
   * finer than the data (e.g. UV 0.1 gave ticks 0.025 apart, all shown as "0.1"). */
  minMax?: number;
}

export interface NiceDomain {
  min: number;
  max: number;
  ticks: number[];
  step: number;
}

const NICE_STEPS = [1, 2, 2.5, 5, 10];

function _niceStep(rawStep: number, integer = false): number {
  if (rawStep <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let nice = NICE_STEPS[NICE_STEPS.length - 1];
  for (const c of NICE_STEPS) {
    if (norm <= c) {
      nice = c;
      break;
    }
  }
  const out = nice * mag;
  return integer ? Math.max(1, Math.round(out)) : out;
}

export function niceDomain(values: readonly number[], opts: NiceDomainOptions = {}): NiceDomain {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  const {
    minTicks = 4,
    maxTicks = 6,
    floor,
    ceiling,
    integerStep = false,
    includeZero = false,
    minMax,
  } = opts;

  if (valid.length === 0) {
    return { min: floor ?? 0, max: (floor ?? 0) + 1, ticks: [floor ?? 0, (floor ?? 0) + 1], step: 1 };
  }

  let rawMin = Math.min(...valid);
  let rawMax = Math.max(...valid);
  if (includeZero) {
    rawMin = Math.min(rawMin, 0);
    rawMax = Math.max(rawMax, 0);
  }
  if (typeof minMax === "number") rawMax = Math.max(rawMax, minMax);
  if (typeof floor === "number") rawMin = Math.max(rawMin, floor);
  if (typeof ceiling === "number") rawMax = Math.min(rawMax, ceiling);

  // Guard: identical values produce a flat scale.
  if (rawMin === rawMax) {
    const pad = Math.max(Math.abs(rawMin) * 0.1, 0.5);
    rawMin -= pad;
    rawMax += pad;
  }

  // Aim for ~midpoint between min/max ticks.
  const targetTicks = Math.max(minTicks, Math.min(maxTicks, Math.round((minTicks + maxTicks) / 2)));
  const range = rawMax - rawMin;
  const step = _niceStep(range / Math.max(1, targetTicks - 1), integerStep);

  let niceMinV = Math.floor(rawMin / step) * step;
  let niceMaxV = Math.ceil(rawMax / step) * step;

  if (typeof floor === "number") niceMinV = Math.max(niceMinV, floor);
  if (typeof ceiling === "number") niceMaxV = Math.min(niceMaxV, ceiling);
  if (niceMaxV <= niceMinV) niceMaxV = niceMinV + step;

  // Round to safe precision so floats don't render as 3.0000000004.
  const decimals = step < 1 ? Math.min(3, Math.max(0, -Math.floor(Math.log10(step)) + 1)) : 0;
  const round = (x: number) => Number(x.toFixed(decimals));

  const ticks: number[] = [];
  for (let v = niceMinV; v <= niceMaxV + 1e-9; v += step) {
    ticks.push(round(v));
    // Safety belt — don't blow up if precision sneaks past 32 ticks.
    if (ticks.length > 32) break;
  }

  return {
    min: round(niceMinV),
    max: round(niceMaxV),
    ticks,
    step,
  };
}

/**
 * Map a value to a y-coordinate (top-down) inside a plot of height
 * `plotHeight`.  Returns clamped pixels.
 */
export function valueToY(value: number, domain: NiceDomain, plotHeight: number): number {
  const range = Math.max(domain.max - domain.min, 1e-6);
  const t = (value - domain.min) / range;
  const y = plotHeight - t * plotHeight;
  return Math.max(0, Math.min(plotHeight, y));
}

/**
 * Compute the tooltip's left offset so its arrow points at the tapped bar
 * while the body never overflows the plot area.
 *
 * Returns:
 *   leftPx     — the absolute `left` offset for the tooltip card
 *   arrowLeft  — the x-offset (within the tooltip) where the arrow
 *                triangle should be drawn so it lines up with the bar
 */
export function tooltipPosition(
  barIndex: number,
  barCount: number,
  plotWidth: number,
  tooltipWidth: number,
  padding: number = 8,
  /** The scrolled-into-view slice of the plot; the tooltip stays inside it. */
  view?: { start: number; width: number },
): { leftPx: number; arrowLeft: number } {
  if (barCount <= 0) return { leftPx: 0, arrowLeft: tooltipWidth / 2 };
  const bandWidth = plotWidth / barCount;
  const barCenter = (barIndex + 0.5) * bandWidth;
  // Centre the tooltip on the bar, then clamp horizontally inside the plot.
  const desiredLeft = barCenter - tooltipWidth / 2;
  let minLeft = padding;
  let maxLeft = Math.max(padding, plotWidth - tooltipWidth - padding);
  if (view && view.width > 0) {
    // A scrolled 30-day chart: clamping to the whole content still let the
    // card hang past the visible edge ("ling" instead of the full label).
    minLeft = Math.max(minLeft, view.start + padding);
    maxLeft = Math.max(minLeft, Math.min(maxLeft, view.start + view.width - tooltipWidth - padding));
  }
  const leftPx = Math.max(minLeft, Math.min(maxLeft, desiredLeft));
  // Arrow stays anchored to the bar's true horizontal centre.
  const arrowLeft = Math.max(12, Math.min(tooltipWidth - 12, barCenter - leftPx));
  return { leftPx, arrowLeft };
}

/** Convenience — last-N rolling average (used by the tooltip body). */
export function rollingMean(values: readonly number[], window: number): number | null {
  if (!values.length) return null;
  const tail = values.slice(-window);
  const valid = tail.filter((v) => Number.isFinite(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}
