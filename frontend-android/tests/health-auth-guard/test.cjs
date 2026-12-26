require("./stubs/storage.js");
require("./stubs/healthkit.js");
const hk = global.__hkState;
const H = require("./health.cjs");
const mem = global.__mem;
let fails = [];
const check = (name, cond, detail = "") => {
  console.log((cond ? "PASS  " : "FAIL  ") + name + (detail ? "\n      " + detail : ""));
  if (!cond) fails.push(name);
};

(async () => {
  // 1. the silent path must never enter the native call
  hk.calls = 0;
  let r = await H.requestHealthPermissions({ interactive: false });
  check("silent sync never calls native requestAuthorization", hk.calls === 0 && r.granted === false, `calls=${hk.calls} reason=${r.reason}`);

  // 2. a user tap does call it, sets the done flag and clears the breadcrumb
  hk.calls = 0; hk.mode = "ok";
  r = await H.requestHealthPermissions();
  check("user tap performs the request once", hk.calls === 1 && r.granted === true);
  check("breadcrumb cleared after a successful call", !mem.get("solis.health.auth_attempt_at"));
  check("auth-done flag recorded", (await H.hasRequestedHealthAuth()) === true);

  // 3. now the silent path is allowed (permission already granted once)
  hk.calls = 0;
  r = await H.requestHealthPermissions({ interactive: false });
  check("silent sync reports granted afterwards, still without a native call", hk.calls === 0 && r.granted === true);

  // 3b. a SECOND tap must not re-enter the native call (iOS asks once)
  hk.calls = 0;
  r = await H.requestHealthPermissions();
  check("second tap after a grant does not re-enter native", hk.calls === 0 && r.granted === true, `calls=${hk.calls}`);

  // 4. concurrent taps collapse into ONE native call (fresh install state)
  mem.delete("solis.health.auth_requested");
  hk.calls = 0; hk.mode = "slow";
  const [a, b, c] = await Promise.all([
    H.requestHealthPermissions(), H.requestHealthPermissions(), H.requestHealthPermissions(),
  ]);
  check("three concurrent taps -> one native call", hk.calls === 1 && a.granted && b.granted && c.granted, `calls=${hk.calls}`);

  // 5. backgrounded app refuses (the sheet needs an active app)
  mem.delete("solis.health.auth_requested");
  hk.calls = 0; hk.mode = "ok";
  global.__appState.value = "background";
  r = await H.requestHealthPermissions();
  check("backgrounded app does not call native", hk.calls === 0 && r.granted === false, r.reason);
  global.__appState.value = "active";

  // 6. simulate the real crash: the native call never returns (process died),
  //    so the breadcrumb survives to the next launch
  mem.delete("solis.health.auth_unsafe");
  mem.delete("solis.health.auth_requested");
  hk.calls = 0; hk.mode = "crash";
  void H.requestHealthPermissions();
  await new Promise((r2) => setTimeout(r2, 40));
  check("breadcrumb is written before the native call", !!mem.get("solis.health.auth_attempt_at"), String(mem.get("solis.health.auth_attempt_at")));

  // ...next launch audits it
  const tripped = await H.auditHealthAuthCrash();
  check("startup audit trips the safety switch", tripped === true && (await H.isHealthAuthUnsafe()) === true);
  check("breadcrumb cleared by the audit", !mem.get("solis.health.auth_attempt_at"));

  // 7. after tripping, a tap is refused with a message instead of crashing
  hk.calls = 0; hk.mode = "crash";
  r = await H.requestHealthPermissions();
  check("after a crash, taps are refused instead of re-entering native", hk.calls === 0 && r.granted === false, r.reason);

  // 7b. unsafe switch tripped BUT permission was granted on an earlier build:
  //     the user must not be blocked -- reads do not need the crashing call.
  mem.set("solis.health.auth_requested", true);
  hk.calls = 0; hk.mode = "crash";
  r = await H.requestHealthPermissions();
  check("unsafe + already granted -> allowed, still no native call", hk.calls === 0 && r.granted === true, `calls=${hk.calls}`);

  // 8. reads still work in that state (they never needed authorization)
  hk.mode = "ok";
  const rows = await H.pullDailyBiometrics(14);
  check("queries still run when authorization is disabled", Array.isArray(rows), `rows=${JSON.stringify(rows)}`);

  // 9. the DEFAULT payload is read-only -- no share list means HealthKit has
  //    nothing to validate, which is what killed build 115
  const ro = H.buildHealthAuthRequest();
  check("default request asks for NO write access", ro.toShare.length === 0, `toShare=${ro.toShare.length}`);
  check("default request still reads everything", ro.toRead.length > 40 && ro.toRead.includes("HKCategoryTypeIdentifierSleepAnalysis"), `toRead=${ro.toRead.length}`);

  // 9b. write-back is opt-in and off until asked for
  check("write-back defaults to off", (await H.isHealthWriteBackEnabled()) === false);
  const push = await H.pushSolisSymptoms([{ date: "2026-08-03", symptoms: ["Hot Flushes"] }]);
  check("nothing is written to Apple Health while write-back is off", push.wrote === 0, JSON.stringify(push));

  // 9c. a dead write attempt disables ONLY write-back; reading survives
  mem.set("solis.health.write_probe", "28 write types");
  mem.delete("solis.health.auth_unsafe");
  const trippedWrite = await H.auditHealthAuthCrash();
  check("startup audit blames the write attempt", trippedWrite === true);
  check("write-back turned itself off", (await H.isHealthWriteBackEnabled()) === false);
  check("reading is NOT disabled by a write failure", (await H.isHealthAuthUnsafe()) === false);
  const afterTrip = H.buildHealthAuthRequest({ includeWrite: true, blacklist: await H.healthWriteBlacklist() });
  check("write list is empty once write access proved fatal", afterTrip.toShare.length === 0);
  check("read list is untouched", afterTrip.toRead.length === ro.toRead.length);

  // 10. when write access IS requested, the curated list is used
  const req = H.buildHealthAuthRequest({ includeWrite: true });
  const derived = [
    "HKCategoryTypeIdentifierIrregularMenstrualCycles",
    "HKCategoryTypeIdentifierInfrequentMenstrualCycles",
    "HKCategoryTypeIdentifierProlongedMenstrualPeriods",
    "HKCategoryTypeIdentifierPersistentIntermenstrualBleeding",
    "HKCategoryTypeIdentifierPregnancy",
    "HKCategoryTypeIdentifierLactation",
    "HKCategoryTypeIdentifierSexualActivity",
    "HKCategoryTypeIdentifierOvulationTestResult",
    "HKCategoryTypeIdentifierPregnancyTestResult",
    "HKCategoryTypeIdentifierProgesteroneTestResult",
    "HKCategoryTypeIdentifierBleedingAfterPregnancy",
    "HKCategoryTypeIdentifierBleedingDuringPregnancy",
    "HKCategoryTypeIdentifierCervicalMucusQuality",
  ];
  const leaked = derived.filter((d) => req.toShare.includes(d));
  check("Apple-derived / read-only types are never in the write list", leaked.length === 0, leaked.join(", "));
  const notRead = derived.filter((d) => !req.toRead.includes(d));
  check("they are still READ", notRead.length === 0, notRead.join(", "));
  check("sleep is requested for reading", req.toRead.includes("HKCategoryTypeIdentifierSleepAnalysis"));
  check("menstrual flow + the 4 quantities stay writable",
    ["HKCategoryTypeIdentifierMenstrualFlow", "HKQuantityTypeIdentifierBasalBodyTemperature",
     "HKQuantityTypeIdentifierBodyMass", "HKQuantityTypeIdentifierBloodPressureSystolic",
     "HKQuantityTypeIdentifierBloodPressureDiastolic"].every((d) => req.toShare.includes(d)));
  check("neither list is empty (HealthKit throws on an empty request)", req.toRead.length > 0 && req.toShare.length > 0,
    `toRead=${req.toRead.length} toShare=${req.toShare.length}`);
  check("no duplicates in either list",
    new Set(req.toRead).size === req.toRead.length && new Set(req.toShare).size === req.toShare.length);


  // 9. an install that connected BEFORE a new read type was added (no recorded
  //    read list) must be asked once more -- otherwise iOS never offers the new
  //    type (Time in Daylight) -- and then never again.
  // A fresh module instance: an earlier case leaves a never-settling native
  // call in flight on purpose, which every later request would wait on.
  delete require.cache[require.resolve("./health.cjs")];
  const H9 = require("./health.cjs");
  const mem9 = global.__mem; // the reloaded bundle brings its own storage map
  for (const k of [...mem9.keys()]) if (k.startsWith("solis.health.")) mem9.delete(k);
  mem9.set("solis.health.auth_requested", true);
  const legacyHadNoList = !mem9.has("solis.health.auth_read_types") && mem9.get("solis.health.auth_requested") === true;
  hk.calls = 0; hk.mode = "ok";
  r = await H9.requestHealthPermissions();
  check("pre-existing grant without a read list re-asks once", hk.calls === 1 && r.granted === true, `calls=${hk.calls} reason=${r.reason}`);
  let asked = mem9.get("solis.health.auth_read_types") || "[]";
  while (typeof asked === "string") asked = JSON.parse(asked);
  check("Time in Daylight is in the recorded read request", Array.isArray(asked) && asked.includes("HKQuantityTypeIdentifierTimeInDaylight"));
  check("legacy install really started without a read list", legacyHadNoList);
  hk.calls = 0;
  r = await H9.requestHealthPermissions();
  check("after that, a tap does not re-enter native", hk.calls === 0 && r.granted === true, `calls=${hk.calls}`);
  hk.calls = 0;
  r = await H9.requestHealthPermissions({ interactive: false });
  check("silent sync still never calls native", hk.calls === 0, `calls=${hk.calls}`);

  // Steps (Nov 2026): read, never written; one deduplicated total per local day.
  const stepReq = H9.buildHealthAuthRequest({ includeWrite: true });
  check("steps are requested for reading", stepReq.toRead.includes("HKQuantityTypeIdentifierStepCount"));
  check("steps are never in the write list", !stepReq.toShare.includes("HKQuantityTypeIdentifierStepCount"));
  const d0 = new Date(); d0.setDate(d0.getDate() - 1); d0.setHours(0, 0, 0, 0);
  const iso0 = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}`;
  hk.stepBuckets = [
    { startDate: d0, sumQuantity: { quantity: 7312.6, unit: "count" } },
    { startDate: new Date(d0.getTime() - 86400000), sumQuantity: { quantity: 0, unit: "count" } },
  ];
  const stepRows = await H9.pullDailyBiometrics(14);
  const sr = (stepRows || []).find((x) => x.date === iso0) || {};
  check("iOS steps come from the daily cumulativeSum statistics", sr.steps === 7313 && hk.stepQuery && hk.stepQuery.stats[0] === "cumulativeSum" && hk.stepQuery.interval.day === 1, JSON.stringify({ sr, q: hk.stepQuery }));
  check("zero-step days are not sent", (stepRows || []).filter((x) => x.steps !== undefined).length === 1);

  console.log("\nRESULT: " + (fails.length ? fails.length + " FAILURE(S): " + fails.join(", ") : "ALL PASS"));
  process.exit(fails.length ? 1 : 0);
})();
