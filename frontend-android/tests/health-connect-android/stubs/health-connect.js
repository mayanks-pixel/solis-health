// Fake react-native-health-connect v3. Rejects any record type the real
// library would reject, and throws like the real client when not initialized.
const VALID = new Set([
  "RestingHeartRate", "HeartRateVariabilityRmssd", "BasalBodyTemperature", "BloodPressure",
  "Weight", "RespiratoryRate", "SleepSession", "MenstruationFlow", "Steps", "HeartRate",
  "ActiveCaloriesBurned", "CervicalMucus", "OvulationTest", "IntermenstrualBleeding",
  "SexualActivity", "SkinTemperature", "ReadHealthDataHistory",
]);
const s = (global.__hc = global.__hc || {
  sdkStatus: 3, initialized: false, grantAll: true, granted: [], requests: [],
  data: {}, pageSize: null, inserted: [],
});
const needInit = () => { if (!s.initialized) throw new Error("ClientNotInitialized"); };
module.exports = {
  async getSdkStatus() { return s.sdkStatus; },
  async initialize() { s.initialized = true; return true; },
  openHealthConnectSettings() {},
  async requestPermission(perms) {
    needInit();
    s.requests.push(perms);
    for (const p of perms) if (!VALID.has(p.recordType)) throw new Error("Invalid record type " + p.recordType);
    s.granted = s.grantAll ? perms.slice() : [];
    return s.granted;
  },
  async getGrantedPermissions() { needInit(); return s.granted; },
  async readRecords(type, opts) {
    needInit();
    if (!VALID.has(type)) throw new Error("Invalid record type " + type);
    if (!s.granted.some((p) => p.recordType === type)) throw new Error("SecurityException");
    const all = s.data[type] || [];
    const size = s.pageSize || all.length || 1;
    const startIdx = opts.pageToken ? parseInt(opts.pageToken, 10) : 0;
    const records = all.slice(startIdx, startIdx + size);
    const next = startIdx + size < all.length ? String(startIdx + size) : undefined;
    return { records, pageToken: next };
  },
  async aggregateGroupByPeriod(req) {
    needInit();
    if (!s.granted.some((p) => p.recordType === req.recordType)) throw new Error("SecurityException");
    if (req.timeRangeSlicer?.period !== "DAYS") throw new Error("expected daily slices");
    return (s.stepGroups || []);
  },
  async insertRecords(recs) {
    needInit();
    for (const r of recs) if (!VALID.has(r.recordType)) throw new Error("Invalid record type " + r.recordType);
    s.inserted.push(...recs);
    return recs.map((_, i) => "id" + i);
  },
};
