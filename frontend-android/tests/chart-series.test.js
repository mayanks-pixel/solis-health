// Calendar-day chart series.
//
// The Insights chart used to be built with `bios.slice(-windowDays)` -- the
// last N stored ROWS. Biometric rows only exist for days the device actually
// synced, so a sparse month collapsed into a short chart whose x-axis skipped
// the missing days entirely: dates disappeared and two readings a fortnight
// apart were drawn side by side as though consecutive.
//
// These pin the replacement: one entry per calendar day, in order, gaps kept.
// Run: node tests/chart-series.test.js
const assert = require("assert");
const { dayAxis } = require("../src/lib/env-series.ts");
const { niceDomain, tooltipPosition } = require("../src/lib/chart-axis.ts");

let pass = 0;
const check = (name, fn) => {
  fn();
  pass += 1;
  console.log("  ok  " + name);
};

// The mapping the Insights screen performs, kept here so the test exercises
// the same shape the screen builds.
const seriesForWindow = (rows, windowDays) => {
  const axis = dayAxis(windowDays);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  return axis.map((date) => {
    const r = byDate.get(date);
    const v = r && typeof r.sleep_total === "number" ? r.sleep_total : null;
    return { date, value: v };
  });
};

console.log("calendar-day series");

check("a 30-day window has 30 entries however sparse the data", () => {
  const axis = dayAxis(30);
  const rows = [
    { date: axis[0], sleep_total: 6.1 },
    { date: axis[14], sleep_total: 7.2 },
    { date: axis[29], sleep_total: 5.4 },
  ];
  const out = seriesForWindow(rows, 30);
  assert.strictEqual(out.length, 30, "three readings must still yield 30 bars");
  assert.strictEqual(out.filter((d) => d.value !== null).length, 3);
  assert.strictEqual(out[0].value, 6.1);
  assert.strictEqual(out[14].value, 7.2);
  assert.strictEqual(out[29].value, 5.4);
});

check("31-day window is supported end to end", () => {
  const out = seriesForWindow([], 31);
  assert.strictEqual(out.length, 31);
});

check("no date is dropped and the days are strictly consecutive", () => {
  const out = seriesForWindow([], 30);
  const dates = out.map((d) => d.date);
  assert.strictEqual(new Set(dates).size, 30, "no duplicate days");
  for (let i = 1; i < dates.length; i++) {
    const prev = new Date(dates[i - 1] + "T12:00:00");
    const cur = new Date(dates[i] + "T12:00:00");
    const gap = Math.round((cur - prev) / 86400000);
    assert.strictEqual(gap, 1, "gap of " + gap + " days before " + dates[i]);
  }
});

check("the old row-slice behaviour really did lose days", () => {
  // Guard against a regression back to slicing rows: with 3 readings spread
  // across a month, slice(-30) yields 3 entries, and the two middle weeks
  // simply are not in the output.
  const axis = dayAxis(30);
  const rows = [
    { date: axis[0], sleep_total: 6.1 },
    { date: axis[14], sleep_total: 7.2 },
    { date: axis[29], sleep_total: 5.4 },
  ];
  const oldWay = rows.slice(-30);
  assert.strictEqual(oldWay.length, 3);
  const newWay = seriesForWindow(rows, 30);
  assert.ok(newWay.length > oldWay.length, "the calendar axis must be longer");
  assert.ok(
    newWay.some((d) => d.date === axis[7] && d.value === null),
    "a day with no reading must be present as a gap",
  );
});

console.log("chart geometry");

// Mirrors BiometricChart: one band per day, never narrower than BAND_MIN, and
// content that grows past the card instead of compressing.
const BAND_MIN = 34;
const geometry = (count, plotWidth) => {
  const bandWidth = count > 0 ? Math.max(BAND_MIN, plotWidth / count) : 0;
  const contentWidth = count > 0 ? Math.max(plotWidth, count * bandWidth) : plotWidth;
  return { bandWidth, contentWidth, scrollable: contentWidth > plotWidth + 0.5 };
};

check("7 days fill the card and do not scroll", () => {
  const g = geometry(7, 330);
  assert.ok(!g.scrollable, "a week should fit");
  assert.ok(g.bandWidth >= BAND_MIN);
  assert.ok(Math.abs(g.contentWidth - 330) < 1, "content must match the card width");
});

check("30 and 31 days scroll instead of collapsing", () => {
  for (const n of [30, 31]) {
    const g = geometry(n, 330);
    assert.ok(g.scrollable, n + " days should scroll");
    assert.strictEqual(g.bandWidth, BAND_MIN, "bands must not shrink below the minimum");
    assert.ok(g.contentWidth >= n * BAND_MIN);
    // The old behaviour: 330/30 = 11px per day.
    assert.ok(g.bandWidth > 330 / n, "must be wider than the compressed band");
  }
});

check("the tooltip stays inside the content at both ends", () => {
  const g = geometry(31, 330);
  for (const i of [0, 15, 30]) {
    const pos = tooltipPosition(i, 31, g.contentWidth, 200);
    assert.ok(pos.leftPx >= 0, "tooltip ran off the left at index " + i);
    assert.ok(pos.leftPx + 200 <= g.contentWidth + 1, "tooltip ran off the right at index " + i);
  }
});

check("an all-gap window still produces a usable domain", () => {
  const out = seriesForWindow([], 31);
  const values = out.map((d) => d.value).filter((v) => typeof v === "number");
  const d = niceDomain(values, { floor: 0, ceiling: 12 });
  assert.ok(Number.isFinite(d.min) && Number.isFinite(d.max));
  assert.ok(d.ticks.every((t) => Number.isFinite(t)));
});

check("a tiny UV reading gets distinct, exact axis labels", () => {
  // UV 0.1 used to give ticks 0.025 apart, which the 1-decimal labels
  // printed as "0.0, 0.1, 0.1, 0.1". The UV card uses minMax: 1.
  const fmt = (v) => String(Number(v.toFixed(2)));
  for (const vals of [[0.1], [0.04], [0], [0.95], [1.4], [3.2], [11.2]]) {
    const d = niceDomain(vals, { floor: 0, includeZero: true, minMax: 1 });
    const labels = d.ticks.map(fmt);
    assert.strictEqual(new Set(labels).size, labels.length, `duplicate labels for ${vals}: ${labels}`);
    d.ticks.forEach((t, i) => assert.ok(Math.abs(Number(labels[i]) - t) < 1e-9, `label ${labels[i]} != tick ${t}`));
    assert.ok(d.max >= 1);
  }
  // minMax only raises a small axis; larger readings keep their own scale.
  assert.deepStrictEqual(
    niceDomain([3.2], { floor: 0, includeZero: true, minMax: 1 }).ticks,
    niceDomain([3.2], { floor: 0, includeZero: true }).ticks,
  );
});

console.log(`\n${pass}/${pass} pass`);
