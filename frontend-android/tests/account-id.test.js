// Resolving the stored account id.
//
// The rule under test: a FAILED store read must never be treated as a first
// run. Treating it that way is what split one user's history across two
// accounts -- the old id kept every passive reading while a brand-new empty
// one took the logs they typed, and the app showed one beside the other.
//
// Run: node tests/account-id.test.js
const assert = require("assert");
const {
  resolveAccountId,
  isAccountIdUnavailable,
  AccountIdUnavailableError,
} = require("../src/lib/account-id.ts");

const KEY = "solis.user_id";
let pass = 0;

const check = async (name, fn) => {
  await fn();
  pass += 1;
  console.log("  ok  " + name);
};

// Fake stores. Each of secure / local is either an {ok, value} object or a
// function of the attempt number, so a store can fail and then recover.
function stores(secure, local) {
  const writes = { secureSet: [], setItem: [] };
  let attempt = -1;
  const read = (spec) => (typeof spec === "function" ? spec(attempt) : spec);
  return {
    writes,
    get attempts() {
      return attempt + 1;
    },
    async secureProbe() {
      attempt += 1;
      return read(secure);
    },
    async probe() {
      return read(local);
    },
    async secureSet(k, v) {
      writes.secureSet.push(v);
    },
    async setItem(k, v) {
      writes.setItem.push(v);
    },
  };
}

const noDelay = async () => {};
const MINT = () => "minted-id";
const OPTS = { mint: MINT, delay: noDelay };

(async () => {
  console.log("account id resolution");

  await check("the keychain value wins, and is mirrored locally", async () => {
    const s = stores({ ok: true, value: "keychain-id" }, { ok: true, value: null });
    const id = await resolveAccountId(KEY, s, OPTS);
    assert.strictEqual(id, "keychain-id");
    assert.deepStrictEqual(s.writes.setItem, ["keychain-id"]);
  });

  await check("a keychain wipe falls back to the local copy", async () => {
    const s = stores({ ok: true, value: null }, { ok: true, value: "local-id" });
    const id = await resolveAccountId(KEY, s, OPTS);
    assert.strictEqual(id, "local-id");
    assert.deepStrictEqual(s.writes.secureSet, ["local-id"], "must be restored to the keychain");
  });

  await check("a genuine first run mints, and writes both stores", async () => {
    const s = stores({ ok: true, value: null }, { ok: true, value: null });
    const id = await resolveAccountId(KEY, s, OPTS);
    assert.strictEqual(id, "minted-id");
    assert.deepStrictEqual(s.writes.secureSet, ["minted-id"]);
    assert.deepStrictEqual(s.writes.setItem, ["minted-id"]);
  });

  // The regression this whole file exists for.
  await check("a FAILED keychain read never mints", async () => {
    const s = stores({ ok: false, value: null }, { ok: true, value: null });
    await assert.rejects(
      () => resolveAccountId(KEY, s, Object.assign({}, OPTS, { attempts: 3 })),
      (e) => isAccountIdUnavailable(e),
    );
    assert.deepStrictEqual(s.writes.secureSet, [], "nothing may be written");
    assert.deepStrictEqual(s.writes.setItem, [], "nothing may be written");
  });

  await check("a failed LOCAL read never mints either", async () => {
    const s = stores({ ok: true, value: null }, { ok: false, value: null });
    await assert.rejects(() => resolveAccountId(KEY, s, Object.assign({}, OPTS, { attempts: 2 })));
    assert.deepStrictEqual(s.writes.setItem, []);
  });

  await check("a transient keychain failure recovers on retry", async () => {
    // Locked device on the first look, unlocked by the second.
    const s = stores(
      (n) => (n === 0 ? { ok: false, value: null } : { ok: true, value: "keychain-id" }),
      { ok: true, value: null },
    );
    const id = await resolveAccountId(KEY, s, Object.assign({}, OPTS, { attempts: 4 }));
    assert.strictEqual(id, "keychain-id", "must recover rather than fail the session");
    assert.strictEqual(s.attempts, 2, "should stop as soon as it succeeds");
  });

  await check("it gives up after the configured number of attempts", async () => {
    const s = stores({ ok: false, value: null }, { ok: true, value: null });
    await assert.rejects(() => resolveAccountId(KEY, s, Object.assign({}, OPTS, { attempts: 3 })));
    assert.strictEqual(s.attempts, 3);
  });

  await check("the error names which store failed", async () => {
    const s = stores({ ok: false, value: null }, { ok: true, value: null });
    try {
      await resolveAccountId(KEY, s, Object.assign({}, OPTS, { attempts: 1 }));
      throw new Error("should have rejected");
    } catch (e) {
      assert.ok(e instanceof AccountIdUnavailableError);
      assert.strictEqual(e.secureOk, false);
      assert.strictEqual(e.localOk, true);
      assert.ok(/secure=failed/.test(e.message));
      assert.ok(/local=ok/.test(e.message));
    }
  });

  await check("isAccountIdUnavailable ignores unrelated errors", () => {
    assert.strictEqual(isAccountIdUnavailable(new Error("network down")), false);
    assert.strictEqual(isAccountIdUnavailable(null), false);
    assert.strictEqual(isAccountIdUnavailable(undefined), false);
  });

  await check("backoff grows with each attempt", async () => {
    const waited = [];
    const s = stores({ ok: false, value: null }, { ok: true, value: null });
    await assert.rejects(() =>
      resolveAccountId(KEY, s, {
        mint: MINT,
        attempts: 4,
        retryBaseMs: 100,
        delay: async (ms) => {
          waited.push(ms);
        },
      }),
    );
    assert.deepStrictEqual(waited, [100, 200, 300], "no sleep after the final attempt");
  });

  console.log("\n" + pass + "/" + pass + " pass");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
