// controllable stub for @kingstinct/react-native-healthkit.
// State lives on a global so the copy esbuild inlines into the bundle and the
// copy the test requires share one counter.
const S = (global.__hkState = global.__hkState || { calls: 0, mode: "ok" });
module.exports = {
  isHealthDataAvailable: () => true,
  async requestAuthorization() {
    S.calls += 1;
    if (S.mode === "crash") return new Promise(() => {}); // never settles: process died
    if (S.mode === "slow") await new Promise((r) => setTimeout(r, 120));
    return true;
  },
  async queryQuantitySamples() { return []; },
  async queryCategorySamples() { return []; },
  // Daily step buckets, as HealthKit's statistics collection returns them.
  async queryStatisticsCollectionForQuantity(id, stats, anchor, interval, opts) {
    S.stepQuery = { id, stats, interval, unit: opts && opts.unit };
    return S.stepBuckets || [];
  },
};
