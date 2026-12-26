require("./stubs/storage.js");
require("./stubs/health-connect.js");
const hc = global.__hc;
const H = require("./health.cjs");
let fails = [];
const check = (name, cond, detail = "") => {
  console.log((cond ? "PASS  " : "FAIL  ") + name + (detail ? "\n      " + detail : ""));
  if (!cond) fails.push(name);
};
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const at = (daysAgo, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d; };

(async () => {
  // 1. Health Connect missing -> clear message, no crash, no request
  hc.sdkStatus = 1;
  let r = await H.requestHealthPermissions();
  check("missing Health Connect gives an install message", r.granted === false && /Play Store/.test(r.reason || ""), r.reason);
  check("no permission request without the provider", hc.requests.length === 0);

  // 2. Provider present -> initialize, request only valid types
  hc.sdkStatus = 3;
  r = await H.requestHealthPermissions();
  check("permission request succeeds", r.granted === true, JSON.stringify(r));
  check("client was initialized first", hc.initialized === true);
  const types = (hc.requests[0] || []).map((p) => p.recordType);
  check("no '...Record' names requested", !types.some((t) => /Record$/.test(t)), types.join(","));
  check("history permission requested", types.includes("ReadHealthDataHistory"));
  check("sleep + menstruation flow requested", types.includes("SleepSession") && types.includes("MenstruationFlow"));

  // 3. Data -> rows
  const d1 = at(1, 0); const day1 = iso(at(1, 7));
  hc.data = {
    RestingHeartRate: [{ time: at(1, 7).toISOString(), beatsPerMinute: 60 }, { time: at(1, 8).toISOString(), beatsPerMinute: 64 }],
    HeartRateVariabilityRmssd: [{ time: at(1, 7).toISOString(), heartRateVariabilityMillis: 42.34 }],
    BasalBodyTemperature: [{ time: at(1, 6).toISOString(), temperature: { inCelsius: 36.512 } }],
    BloodPressure: [{ time: at(1, 9).toISOString(), systolic: { inMillimetersOfMercury: 118 }, diastolic: { inMillimetersOfMercury: 76 } }],
    Weight: [{ time: at(1, 9).toISOString(), weight: { inKilograms: 61.24 } }],
    SkinTemperature: [{ startTime: at(2, 23).toISOString(), endTime: at(1, 7).toISOString(), deltas: [{ delta: { inCelsius: 0.2 } }, { delta: { inCelsius: 0.4 } }] }],
    RespiratoryRate: [{ time: at(1, 3).toISOString(), rate: 14 }, { time: at(1, 4).toISOString(), rate: 15 }],
    SleepSession: [
      { startTime: at(2, 23).toISOString(), endTime: at(1, 7).toISOString(), stages: [
        { startTime: at(2, 23).toISOString(), endTime: at(1, 1).toISOString(), stage: 4 },
        { startTime: at(1, 1).toISOString(), endTime: at(1, 3).toISOString(), stage: 5 },
        { startTime: at(1, 3).toISOString(), endTime: at(1, 4).toISOString(), stage: 1 },
        { startTime: at(1, 4).toISOString(), endTime: at(1, 7).toISOString(), stage: 6 },
      ] },
      { startTime: at(3, 23).toISOString(), endTime: at(2, 6).toISOString() },
    ],
    MenstruationFlow: [{ time: at(1, 10).toISOString(), flow: 3 }, { time: at(2, 10).toISOString(), flow: 0 }],
  };
  hc.pageSize = 1; // force pagination
  // Health Connect returns LocalDateTime strings for period groups.
  hc.stepGroups = [
    { startTime: day1 + "T00:00", endTime: day1 + "T23:59", result: { COUNT_TOTAL: 8421.0 } },
    { startTime: "2026-01-01T00:00", result: { COUNT_TOTAL: 0 } },
  ];
  const rows = await H.pullDailyBiometrics(14);
  const row = (rows || []).find((x) => x.date === day1) || {};
  check("rows returned", Array.isArray(rows) && rows.length > 0, JSON.stringify(rows));
  check("source is health_connect", row.source === "health_connect");
  check("RHR averaged across pages", row.rhr === 62, `rhr=${row.rhr}`);
  check("HRV read from heartRateVariabilityMillis", row.hrv === 42.3, `hrv=${row.hrv}`);
  check("BBT", row.bbt === 36.51, `bbt=${row.bbt}`);
  check("BP", row.systolic === 118 && row.diastolic === 76);
  check("weight", row.weight_kg === 61.2);
  check("resp rate averaged", row.resp_rate === 14.5, `resp=${row.resp_rate}`);
  check("sleep total excludes awake (8h - 1h = 7h)", row.sleep_total === 7, JSON.stringify(row));
  check("sleep stages: light 2h, deep 2h, rem 3h", row.sleep_light === 2 && row.sleep_deep === 2 && row.sleep_rem === 3);
  const row2 = (rows || []).find((x) => x.date === iso(at(2, 6))) || {};
  check("stageless session counts as asleep (7h)", row2.sleep_total === 7, JSON.stringify(row2));
  check("skin temperature deltas averaged onto the wake-up day", row.skin_temp_delta === 0.3, `skin=${row.skin_temp_delta}`);
  check("menstrual flow heavy", row.menstrual_flow === "heavy");
  check("steps from the daily aggregate (deduplicated)", row.steps === 8421, `steps=${row.steps}`);
  check("zero-step days are not sent", !(rows || []).some((x) => x.date === "2026-01-01"));
  check("Steps permission requested", types.includes("Steps"));
  check("UNKNOWN flow is not sent", row2.menstrual_flow === undefined);

  // 3b. Install that connected before Steps existed: asked once more, then not again
  global.__mem.set("solis.health.auth_read_types", JSON.stringify(types.filter((t) => t !== "Steps" && t !== "ReadHealthDataHistory")));
  hc.requests = [];
  r = await H.requestHealthPermissions();
  check("old install is offered the new Steps type once", hc.requests.length === 1 && r.granted === true, `requests=${hc.requests.length}`);
  hc.requests = [];
  r = await H.requestHealthPermissions();
  check("...and not again after that", hc.requests.length === 0 && r.granted === true, `requests=${hc.requests.length}`);

  // 4. Revoked in Health Connect -> a tap asks again
  hc.granted = []; hc.requests = [];
  r = await H.requestHealthPermissions();
  check("revoked access is re-requested", hc.requests.length === 1 && r.granted === true);

  // 5. Denied -> helpful message, no grant recorded
  hc.grantAll = false; hc.granted = []; hc.requests = [];
  r = await H.requestHealthPermissions();
  check("denial explains where to enable it", r.granted === false && /Health Connect/.test(r.reason || ""), r.reason);

  // 6. Write-back uses valid record names (BP has its required fields)
  hc.grantAll = true; await H.requestHealthPermissions();
  const w = await H.pushSolisSymptoms([{ date: "2026-11-01", bbt: 36.6, weight_kg: 60, systolic: 120, diastolic: 80, symptoms: ["Headache"] }]);
  const bp = hc.inserted.find((x) => x.recordType === "BloodPressure");
  check("write-back inserts 3 records", w.wrote === 3, JSON.stringify(w));
  check("BP write carries bodyPosition + measurementLocation", bp && bp.bodyPosition === 0 && bp.measurementLocation === 0);

  // 7. Crash guard: silent sync never asks; overlapping taps ask once; a request
  //    that killed the app is refused on that build and released on the next one
  const mem = global.__mem;
  global.__build = "1";
  mem.delete("solis.health.auth_requested"); hc.requests = []; hc.granted = [];
  r = await H.requestHealthPermissions({ interactive: false });
  check("silent sync never requests permission", hc.requests.length === 0 && r.granted === false, r.reason);
  await Promise.all([H.requestHealthPermissions(), H.requestHealthPermissions(), H.requestHealthPermissions()]);
  check("three concurrent taps -> one request", hc.requests.length === 1, `requests=${hc.requests.length}`);
  check("breadcrumb cleared after a successful call", !mem.get("solis.health.auth_attempt_at"));
  mem.set("solis.health.auth_attempt_at", "2026-01-01"); mem.delete("solis.health.auth_requested"); hc.requests = [];
  check("startup audit trips the safety switch", (await H.auditHealthAuthCrash()) === true && (await H.isHealthAuthUnsafe()) === true);
  r = await H.requestHealthPermissions();
  check("refused after a crash", hc.requests.length === 0 && r.granted === false, r.reason);
  check("reads still run while requests are disabled", Array.isArray(await H.pullDailyBiometrics(14)));
  global.__build = "2";
  r = await H.requestHealthPermissions();
  check("a newer build may ask again", hc.requests.length === 1 && r.granted === true, `requests=${hc.requests.length} ${JSON.stringify(r)}`);

  console.log(fails.length ? `\nRESULT: ${fails.length} FAILED` : "\nRESULT: ALL PASS");
  process.exit(fails.length ? 1 : 0);
})();
