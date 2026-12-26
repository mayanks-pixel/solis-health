// Pure-logic checks for the two engines a user reported as wrong:
//   1. every date in the cycle ring said "NEW MOON"
//   2. the atmospheric cards drew flat, non-interactive lines
// Run: node tests/moon-and-env.test.js   (node 24 loads .ts directly)
const assert = require("assert");
const { moonPhaseName, moonAgeDays, moonIllumination, SYNODIC_MONTH } = require("../src/lib/moon.ts");
const { dayAxis, dailySeries, localDay } = require("../src/lib/env-series.ts");

let pass = 0;
const check = (name, fn) => {
  fn();
  pass += 1;
  console.log("  ok  " + name);
};

console.log("moon engine");

// Published 2026 new moons and full moons. These are the dates the app must
// agree with -- Conway's approximation named the September new moon on the
// 6th-9th, which is what produced "every day is a New Moon" complaints once
// the same wrong phase was stamped on every ring date.
check("new moon 2026-09-11", () => assert.strictEqual(moonPhaseName("2026-09-11"), "New Moon"));
check("new moon 2026-08-12", () => assert.strictEqual(moonPhaseName("2026-08-12"), "New Moon"));
check("new moon 2026-10-10", () => assert.strictEqual(moonPhaseName("2026-10-10"), "New Moon"));
check("full moon 2026-09-26", () => assert.strictEqual(moonPhaseName("2026-09-26"), "Full Moon"));
check("full moon 2026-08-28", () => assert.strictEqual(moonPhaseName("2026-08-28"), "Full Moon"));

// The regression that hid inside the first version of this fix: the eight
// phase names are arcs CENTRED on their event, so New Moon wraps the end of
// the synodic month. Without the wrap the two days BEFORE a new moon read
// "Waning Crescent".
check("new moon wraps backwards", () => {
  assert.strictEqual(moonPhaseName("2026-09-10"), "New Moon");
  assert.ok(moonAgeDays("2026-09-10") > SYNODIC_MONTH - 2, "expected a late-cycle age");
});

// The user's actual screenshots: three different ring dates, all labelled
// "NEW MOON". They must now name three different phases.
check("the three screenshotted dates differ", () => {
  const names = ["2026-09-05", "2026-09-11", "2026-09-17"].map(moonPhaseName);
  assert.deepStrictEqual(names, ["Last Quarter", "New Moon", "First Quarter"]);
  assert.strictEqual(new Set(names).size, 3);
});

check("illumination is 0 at new and 100 at full", () => {
  assert.ok(moonIllumination("2026-09-11") <= 1, "new moon should be dark");
  assert.ok(moonIllumination("2026-09-26") >= 99, "full moon should be lit");
});

check("every phase name is reachable across one cycle", () => {
  const seen = new Set();
  const d = new Date(Date.UTC(2026, 8, 1));
  for (let i = 0; i < 30; i++) {
    const x = new Date(d.getTime() + i * 86400000);
    seen.add(moonPhaseName(x.toISOString().slice(0, 10)));
  }
  assert.strictEqual(seen.size, 8, "expected all 8 phases, got " + [...seen].join(", "));
});

console.log("environment day aggregation");

check("axis is a continuous run of calendar days", () => {
  const axis = dayAxis(7);
  assert.strictEqual(axis.length, 7);
  for (let i = 1; i < axis.length; i++) {
    const prev = new Date(axis[i - 1] + "T12:00:00");
    const cur = new Date(axis[i] + "T12:00:00");
    assert.strictEqual(Math.round((cur - prev) / 86400000), 1, "gap at " + axis[i]);
  }
});

check("peak takes the worst moment of the day, mean averages it", () => {
  const axis = dayAxis(3);
  // Build the timestamps from LOCAL clock times on the target day, then
  // serialise. Stamping them in UTC made the fixture timezone-dependent: at
  // UTC+5:30 a 20:00Z reading is 01:30 the NEXT local day, so it landed in a
  // different bucket and the mean came out 15 instead of 20. The bucketing is
  // deliberately local -- the axis is the viewer's own days -- so the test
  // has to speak local time too.
  const [y, m, d] = axis[2].split("-").map(Number);
  const at = (h) => new Date(y, m - 1, d, h, 0, 0).toISOString();
  const samples = [
    { ts: at(6), uv: 0, pm2_5: 10 },
    { ts: at(13), uv: 7.4, pm2_5: 20 },
    { ts: at(20), uv: 0.2, pm2_5: 30 },
  ];
  const uv = dailySeries(samples, axis, "uv", "peak");
  const pm = dailySeries(samples, axis, "pm2_5", "mean");
  assert.strictEqual(uv[2], 7.4, "peak must take the worst moment of the day");
  assert.strictEqual(pm[2], 20, "mean must average the day");
  assert.strictEqual(uv[0], null, "other days must stay empty");
  assert.strictEqual(uv[1], null, "other days must stay empty");
});

check("unsampled days stay null instead of becoming zero", () => {
  const axis = dayAxis(5);
  const series = dailySeries([], axis, "uv", "peak");
  assert.strictEqual(series.length, 5);
  assert.ok(series.every((v) => v === null), "a day with no sample must not read as 0");
});

check("a real zero survives as a zero", () => {
  const axis = dayAxis(2);
  const [y, m, d] = axis[1].split("-").map(Number);
  const samples = [{ ts: new Date(y, m - 1, d, 12, 0, 0).toISOString(), uv: 0 }];
  const series = dailySeries(samples, axis, "uv", "peak");
  assert.strictEqual(series[1], 0, "measured 0 UV is a reading, not a gap");
});

check("a malformed timestamp does not crash the bucketing", () => {
  const axis = dayAxis(3);
  const series = dailySeries([{ ts: "not-a-date", uv: 5 }], axis, "uv", "peak");
  assert.strictEqual(series.length, 3);
  // Unparseable timestamps fall back to their leading 10 characters, which
  // simply will not match any axis day -- the row is dropped, not crashed on.
  assert.strictEqual(localDay("not-a-date-at-all"), "not-a-date");
  assert.ok(series.every((v) => v === null));
});

console.log(`\n${pass}/${pass} pass`);
