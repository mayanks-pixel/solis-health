/**
 * account-id.ts -- resolving the stored anonymous account id.
 *
 * Pure: the stores are passed in, so this can be exercised directly by
 * `tests/account-id.test.js` without React Native. `api.ts` wires it to the
 * real SecureStore / AsyncStorage pair.
 *
 * The rule this file exists to enforce: NEVER mint a new id because a store
 * read FAILED. A failed read and an empty store look identical to a caller
 * that only asks for the value, and treating "failed" as "first run" is what
 * split one user's history across two accounts -- the old id kept every
 * passive reading while a brand-new empty one took the logs they typed.
 *
 * Minting is allowed only when both stores were reached successfully and both
 * reported nothing. A failed read is retried (a keychain is unreadable while
 * the device is locked, which is ordinary on a background launch) and then
 * reported, so the caller can offer a retry instead of an empty screen.
 */

export interface StoreProbe {
  ok: boolean;
  value: string | null;
}

export interface AccountIdStores {
  secureProbe(key: string): Promise<StoreProbe>;
  probe(key: string): Promise<StoreProbe>;
  secureSet(key: string, value: string): Promise<unknown> | unknown;
  setItem(key: string, value: string): Promise<unknown> | unknown;
}

export interface ResolveOptions {
  /** How many times to look before giving up. */
  attempts?: number;
  /** Base backoff; attempt N waits base * (N + 1). */
  retryBaseMs?: number;
  /** Injected for tests. */
  mint?: () => string;
  /** Injected for tests. */
  delay?: (ms: number) => Promise<void>;
}

export class AccountIdUnavailableError extends Error {
  readonly secureOk: boolean;
  readonly localOk: boolean;
  constructor(secureOk: boolean, localOk: boolean) {
    super(
      "Could not read the stored account id (secure=" +
        (secureOk ? "ok" : "failed") +
        ", local=" +
        (localOk ? "ok" : "failed") +
        "). Refusing to start a new identity.",
    );
    this.name = "AccountIdUnavailableError";
    this.secureOk = secureOk;
    this.localOk = localOk;
  }
}

export function isAccountIdUnavailable(e: unknown): boolean {
  return (
    e instanceof AccountIdUnavailableError ||
    (e as { name?: string } | null)?.name === "AccountIdUnavailableError"
  );
}

const DEFAULT_ATTEMPTS = 4;
const DEFAULT_RETRY_BASE_MS = 400;

function defaultMint(): string {
  // RFC4122 v4-ish; sufficient for an anonymous local id.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const defaultDelay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function resolveAccountId(
  key: string,
  stores: AccountIdStores,
  opts: ResolveOptions = {},
): Promise<string> {
  const attempts = opts.attempts ?? DEFAULT_ATTEMPTS;
  const retryBaseMs = opts.retryBaseMs ?? DEFAULT_RETRY_BASE_MS;
  const mint = opts.mint ?? defaultMint;
  const delay = opts.delay ?? defaultDelay;

  let secureOk = true;
  let localOk = true;

  for (let attempt = 0; attempt < attempts; attempt++) {
    // 1) Primary -- SecureStore (Keychain on iOS, EncryptedSharedPrefs on
    //    Android). With `keychain-access-groups` set this survives reinstalls
    //    tied to the same Apple ID.
    const secure = await stores.secureProbe(key);
    if (secure.value) {
      // Mirror so a later keychain wipe still has somewhere to fall back to.
      void stores.setItem(key, secure.value);
      return secure.value;
    }

    // 2) Fallback -- AsyncStorage. On some devices this is the last surviving
    //    record of the guest identity, so always prefer it over minting.
    const plain = await stores.probe(key);
    if (plain.value) {
      void stores.secureSet(key, plain.value);
      return plain.value;
    }

    // 3) Both stores answered, and both are genuinely empty: a real first run.
    if (secure.ok && plain.ok) {
      const fresh = mint();
      await stores.secureSet(key, fresh);
      await stores.setItem(key, fresh);
      return fresh;
    }

    // 4) A read failed, so we cannot tell a first run from an account we
    //    simply could not see. Wait and look again.
    secureOk = secure.ok;
    localOk = plain.ok;
    if (attempt < attempts - 1) {
      await delay(retryBaseMs * (attempt + 1));
    }
  }

  throw new AccountIdUnavailableError(secureOk, localOk);
}
