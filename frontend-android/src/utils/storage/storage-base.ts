// Abstract base for the storage wrapper — shared types + helpers.
// Concrete implementations live in index.ts (native) and index.web.ts (web).

export type StorageItemKey = string;
export type StorageItemValue = string | number | boolean | null;

// Helper for subclasses to enforce that they don't declare methods beyond
// StorageBase. Use as: type _ = AssertNoExtras<Exclude<keyof Storage, keyof StorageBase>>;
export type AssertNoExtras<T extends never> = T;

/**
 * A read that says whether it actually reached the store.
 *
 * WHY: every helper here swallows its exception and returns the caller's
 * fallback, so "the store threw" and "the key is not set" arrive looking
 * identical. For most values that is harmless. For the anonymous user id it
 * was not: getUserId() treated an empty read as "first run", minted a new
 * identity and overwrote BOTH stores -- so one failed Keychain read (which on
 * iOS is routine if the device is still locked) silently orphaned the user's
 * entire history behind an id the app would never use again.
 *
 * `ok: false` means we do not know what is in the store. It is never a licence
 * to assume the key is absent.
 */
export interface StorageProbe {
  ok: boolean;
  value: string | null;
}

export abstract class StorageBase {
  protected warn(op: string, key: StorageItemKey, e: unknown) {
    console.warn(`[storage] ${op}(${key}) failed`, e);
  }

  // raw is whatever AsyncStorage / SecureStore returned: a JSON-encoded string
  // (because setItem always JSON.stringifies) or null if the key was missing.
  // We always JSON.parse so values round-trip correctly across types.
  protected retrieve<Fallback extends StorageItemValue>(
    raw: string | null,
    fallback: Fallback,
  ): Fallback | null {
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as Fallback;
    } catch (e) {
      this.warn("retrieve", "parse error", e);
      return fallback;
    }
  }

  // Decode a stored string without needing a fallback: null when the key was
  // missing, or when what came back was not a non-empty string.
  protected asString(raw: string | null): string | null {
    if (raw === null || raw === undefined) return null;
    const v = this.retrieve(raw, null as string | null);
    return typeof v === "string" && v.length > 0 ? v : null;
  }

  abstract getItem<Fallback extends StorageItemValue>(
    key: string,
    fallback: Fallback,
  ): Promise<Fallback | null>;
  abstract setItem<Value extends StorageItemValue>(
    key: string,
    value: Value,
  ): Promise<boolean>;
  abstract removeItem(key: string): Promise<boolean>;
  abstract secureGet<Fallback extends StorageItemValue>(
    key: string,
    fallback: Fallback,
  ): Promise<Fallback | null>;
  abstract secureSet<Value extends StorageItemValue>(
    key: string,
    value: Value,
  ): Promise<boolean>;
  abstract secureRemove(key: string): Promise<boolean>;
  /** Read a string, distinguishing a failed read from an absent key. */
  abstract probe(key: string): Promise<StorageProbe>;
  /** As probe(), against the secure store. */
  abstract secureProbe(key: string): Promise<StorageProbe>;
}
