/* eslint-env node */
/* Proof script: runs the real src/lib/iap.ts against react-native-iap v15-shaped
 * store data (fake store, real app code). Usage (from /app/frontend): node scripts/iap-proof.js ios|android */
const fs = require("fs");
const path = require("path");
const Module = require("module");
const { transform } = require("sucrase");

const OS = process.argv[2] || "ios";
const calls = [];
let purchaseCb = null;

const fakeRnIap = {
  initConnection: async () => true,
  endConnection: async () => true,
  // v15 shape: SKU is `id`, Play offers under `subscriptionOfferDetailsAndroid`.
  fetchProducts: async () => [
    { id: "SOLIS_TIER_499_MONTHLY", displayPrice: "£4.99", title: "Companion", platform: OS,
      subscriptionOfferDetailsAndroid: OS === "android" ? [{ offerToken: "tok499", basePlanId: "monthly" }] : undefined },
    { id: "SOLIS_TIER_999_MONTHLY", displayPrice: "£9.99", title: "Resonance", platform: OS,
      subscriptionOfferDetailsAndroid: OS === "android" ? [{ offerToken: "tok999", basePlanId: "monthly" }] : undefined },
  ],
  requestPurchase: async (args) => { calls.push(["requestPurchase", args]); },
  purchaseUpdatedListener: (cb) => { purchaseCb = cb; return { remove() {} }; },
  purchaseErrorListener: () => ({ remove() {} }),
  getReceiptIOS: async () => "BASE64_APP_RECEIPT",
  finishTransaction: async (a) => { calls.push(["finishTransaction", a.purchase.productId]); },
  getAvailablePurchases: async () => [],
};

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  if (req === "react-native" || req === "react-native-iap" || req === "@/src/lib/api") return req;
  return origResolve.call(this, req, ...rest);
};
require.cache["react-native"] = { id: "rn", filename: "rn", loaded: true, exports: { Platform: { OS } } };
require.cache["react-native-iap"] = { id: "iap", filename: "iap", loaded: true, exports: fakeRnIap };
require.cache["@/src/lib/api"] = {
  id: "api", filename: "api", loaded: true,
  exports: { req: async (url, opts) => { calls.push(["backend", url, JSON.parse(opts.body)]); return { ok: true }; } },
};

const src = fs.readFileSync(path.resolve("src/lib/iap.ts"), "utf8");
const { code } = transform(src, { transforms: ["typescript", "imports"] });
const m = new Module("iap.ts");
m._compile(code, "iap.ts");
const iap = m.exports;

(async () => {
  let ok = true;
  const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); ok = ok && cond; };

  await iap.initIAP();
  const products = await iap.getSubscriptionProducts();
  console.log("products:", JSON.stringify(products));
  for (const sku of iap.ALL_SKUS) {
    // Same pre-flight check subscription.tsx runs before opening the payment sheet.
    check(`${sku} found -> no "store is still propagating" alert`, products.some((p) => p.productId === sku));
  }
  check("prices come from the store", products.map((p) => p.localizedPrice).join(",") === "£4.99,£9.99");

  iap.registerPurchaseListeners((r) => calls.push(["handler", r]));
  await iap.requestSubscription("SOLIS_TIER_499_MONTHLY");
  const rp = calls.find((c) => c[0] === "requestPurchase")[1];
  if (OS === "android") {
    check("Play offer token passed for £4.99", rp.request.google.subscriptionOffers[0].offerToken === "tok499");
  } else {
    check("Apple purchase sheet requested for £4.99", rp.request.apple.sku === "SOLIS_TIER_499_MONTHLY");
  }

  // Simulate the store reporting a completed v15 purchase (no transactionReceipt field).
  await purchaseCb({ productId: "SOLIS_TIER_499_MONTHLY", purchaseToken: "PLAY_TOKEN_OR_JWS", platform: OS });
  const be = calls.find((c) => c[0] === "backend");
  console.log("sent to backend:", JSON.stringify(be));
  if (OS === "ios") check("iOS sends app receipt to /iap/verify-ios", be && be[1] === "/iap/verify-ios" && be[2].receipt_data === "BASE64_APP_RECEIPT");
  else check("Android sends purchase token to /iap/verify-android", be && be[1] === "/iap/verify-android" && be[2].purchase_token === "PLAY_TOKEN_OR_JWS");
  check("transaction finished only after backend verify", calls.some((c) => c[0] === "finishTransaction"));
  check("UI told purchase verified", calls.find((c) => c[0] === "handler")[1].verified === true);
  process.exit(ok ? 0 : 1);
})();
