// Proof script for iap.ts: cancel detection, SKU picking, restore re-binding.
// Transpiles src/lib/iap.ts with sucrase and stubs react-native / api / react-native-iap.
const fs = require("fs");
const path = require("path");
const Module = require("module");
const { transform } = require("/app/frontend/node_modules/sucrase");

const src = fs.readFileSync("/app/frontend/src/lib/iap.ts", "utf8");
const js = transform(src, { transforms: ["typescript", "imports"] }).code;

const calls = [];
let verifyBehaviour = () => ({ ok: true });
const stubs = {
  "react-native": { Platform: { OS: "ios" } },
  "@/src/lib/api": {
    req: async (p, init) => {
      calls.push({ p, body: JSON.parse(init.body) });
      return verifyBehaviour(JSON.parse(init.body));
    },
  },
  "react-native-iap": {
    initConnection: async () => true,
    getReceiptIOS: async () => { calls.push({ p: "getReceiptIOS" }); return "RECEIPT"; },
    getAvailablePurchases: async () => [
      { productId: "solis_resonance_999", purchaseToken: "h.p.s" },
      { productId: "SOLIS_TIER_499_MONTHLY", purchaseToken: "h2.p2.s2" },
      { productId: "some.other.app.product", purchaseToken: "x.y.z" },
    ],
  },
};
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req in stubs) return stubs[req];
  return origLoad.apply(this, arguments);
};
const m = new Module("/tmp/iap.js");
m.paths = Module._nodeModulePaths("/app/frontend");
m._compile(js, "/tmp/iap.js");
const iap = m.exports;

let fails = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) fails++; };

// 1. Cancel detection: v15 shapes that used to fall through to "Purchase failed"
check("cancel: code user-cancelled", iap.isUserCancelled({ code: "user-cancelled" }));
check("cancel: code only inside message", iap.isUserCancelled(new Error("user-cancelled: The user cancelled the purchase")));
check("cancel: JSON payload in message", iap.isUserCancelled(new Error('{"code":"user-cancelled","message":"cancelled"}')));
check("cancel: legacy E_USER_CANCELLED", iap.isUserCancelled({ code: "E_USER_CANCELLED" }));
check("cancel: Android responseCode 1", iap.isUserCancelled({ responseCode: 1 }));
check("not cancel: network error", !iap.isUserCancelled(new Error("network-error: offline")));
check("not cancel: verify 400", !iap.isUserCancelled(new Error("API 400: unknown_apple_product")));

// 2. SKU picking: new IDs first, old IDs still sold if only they exist
check("ALL_SKUS has both id sets", ["solis_companion_499", "solis_resonance_999", "SOLIS_TIER_499_MONTHLY", "SOLIS_TIER_999_MONTHLY"].every((s) => iap.ALL_SKUS.includes(s)));
check("pick new id when store has it", iap.pickSku([{ productId: "solis_resonance_999" }, { productId: "SOLIS_TIER_999_MONTHLY" }], iap.RESONANCE_SKUS) === "solis_resonance_999");
check("pick legacy id when only legacy loaded", iap.pickSku([{ productId: "SOLIS_TIER_499_MONTHLY" }], iap.COMPANION_SKUS) === "SOLIS_TIER_499_MONTHLY");

(async () => {
  // 3. Restore: verifies only Solis products, sends the signed transaction, never asks for the receipt
  calls.length = 0;
  let r = await iap.restorePurchases();
  const verifies = calls.filter((c) => c.p === "/iap/verify-ios");
  check("restore re-verifies both Solis entitlements", r.restored === 2 && verifies.length === 2);
  check("restore skips other apps' products", !verifies.some((c) => c.body.product_id === "some.other.app.product"));
  check("restore sends StoreKit 2 JWS", verifies.every((c) => c.body.signed_transaction.split(".").length === 3));
  check("restore never calls getReceiptIOS (no Apple ID prompt)", !calls.some((c) => c.p === "getReceiptIOS"));

  // 4. Ownership refusal is reported, not thrown
  verifyBehaviour = () => { throw new Error('API 409: purchase_belongs_to_another_account'); };
  r = await iap.restorePurchases();
  check("restore reports owned-elsewhere instead of throwing", r.restored === 0 && r.ownedElsewhere === 2);

  // 5. Silent launch check never reads the receipt, even without a JWS
  stubs["react-native-iap"].getAvailablePurchases = async () => [{ productId: "SOLIS_TIER_499_MONTHLY", transactionReceipt: "" }];
  verifyBehaviour = () => ({ ok: true });
  calls.length = 0;
  r = await iap.restorePurchases({ silent: true });
  check("silent launch check never calls getReceiptIOS", !calls.some((c) => c.p === "getReceiptIOS"));

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
