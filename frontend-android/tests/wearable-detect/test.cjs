const W = require("./bundle.cjs");
const mem = global.__mem;
let fails = [];
const check = (n, c, d = "") => { console.log((c ? "PASS  " : "FAIL  ") + n + (d ? "\n      " + d : "")); if (!c) fails.push(n); };
const DAY = 24 * 3600 * 1000;
(async () => {
  // Phone-only data: steps-like fields, sleep total, period flow -> no wearable
  const phoneOnly = [
    { date: "2026-11-10", source: "health_connect", sleep_total: 7, sleep_light: 7 },
    { date: "2026-11-11", source: "health_connect", menstrual_flow: "light", weight_kg: 60, systolic: 120 },
  ];
  check("phone-only rows => no wearable", W.rowsShowWearable(phoneOnly) === false);
  check("empty pull => no wearable", W.rowsShowWearable([]) === false);
  for (const f of ["rhr", "hrv", "bbt", "resp_rate", "sleep_deep", "sleep_rem", "daylight_minutes"]) {
    check(`${f} => wearable`, W.rowsShowWearable([{ date: "x", [f]: 1 }]) === true);
  }
  check("NaN does not count", W.rowsShowWearable([{ rhr: NaN }]) === false);

  check("no check yet => no notice", (await W.shouldShowNoWearableNotice()) === false);

  let heard = null; const off = W.onWearableStatusChanged((s) => { heard = s; });
  await W.recordWearableCheck(phoneOnly);
  check("listeners told about the result", heard && heard.hasWearable === false);
  off();
  check("no wearable => notice shows", (await W.shouldShowNoWearableNotice()) === true);

  const now = Date.now();
  await W.snoozeNoWearableNotice(new Date(now));
  check("'Not now' hides it", (await W.shouldShowNoWearableNotice(now + DAY)) === false);
  check("...and it comes back after 14 days", (await W.shouldShowNoWearableNotice(now + 15 * DAY)) === true);

  await W.recordWearableCheck([{ date: "2026-11-12", hrv: 41 }]);
  check("wearable starts sending => notice stays away", (await W.shouldShowNoWearableNotice(now + 15 * DAY)) === false);

  await W.recordWearableCheck(phoneOnly);
  await W.dismissNoWearableNoticeForever();
  check("'I don't have one' => never again", (await W.shouldShowNoWearableNotice(now + 365 * DAY)) === false);

  mem.set("solis.wearable.status", "{broken");
  check("corrupt stored status is ignored", (await W.getWearableStatus()) === null);

  console.log(fails.length ? `\nRESULT: ${fails.length} FAILED` : "\nRESULT: ALL PASS");
  process.exit(fails.length ? 1 : 0);
})();
