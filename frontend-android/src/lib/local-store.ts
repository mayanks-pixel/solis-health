/**
 * Local-first master copy of everything personal: profile, daily logs and
 * notes, biometrics, chat history, environment samples.
 *
 * The server keeps none of it. Every request carries the relevant slice of
 * this store (`buildContext`), the server works on it in memory and returns
 * what changed (`applyState`), and that is saved here. One file per account
 * id in the app's private documents folder (localStorage on web), encrypted
 * with AES-256-GCM under a key held in the iOS Keychain / Android Keystore
 * (src/lib/secure-crypto.ts).
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, File, Paths } from "expo-file-system";

import { decryptForDevice, ENC_PREFIX, encryptForDevice, forgetDeviceKey } from "@/src/lib/secure-crypto";

type Doc = Record<string, any>;
export interface LocalStore {
  profile: Doc | null;
  collections: Record<string, Doc[]>;
}
export interface StateDiff {
  profile?: Doc | null;
  [collection: string]: { upsert: Doc[]; delete: string[] } | Doc | null | undefined;
}

const PREFIX = "solis_local_";
// One row per day in these, so a day re-synced from an older window replaces
// the copy already on the phone instead of duplicating it.
const NATURAL_KEY: Record<string, string> = {
  logs: "date",
  biometrics: "date",
  daylight_exposure: "date",
  activity: "date",
};
// What each request carries. Ordinary screens get the active cycle window
// (about a year of days); Solis chat gets just the current few cycles so AI
// replies stay fast; reports and the notes archive get everything.
export type ContextMode = "default" | "chat" | "full";
const WINDOWS: Record<Exclude<ContextMode, "full">, Record<string, number>> = {
  default: {
    logs: 400,
    biometrics: 400,
    env_samples: 1000,
    chat_messages: 400,
    vault_protocol_logs: 300,
    daylight_exposure: 120,
    activity: 400,
  },
  chat: {
    logs: 120,
    biometrics: 60,
    env_samples: 300,
    chat_messages: 80,
    vault_protocol_logs: 50,
    daylight_exposure: 30,
    activity: 30,
  },
};

const cache = new Map<string, LocalStore>();
// Accounts whose saved file exists but couldn't be opened this session. Their
// file is never overwritten, so a keystore hiccup can't erase real data.
const unreadable = new Set<string>();
// Account ids wiped by Delete Account. A response still in flight for one
// of them must not write its data back onto the phone.
const retired = new Set<string>();
const chains = new Map<string, Promise<void>>();

const safe = (uid: string) => uid.replace(/[^A-Za-z0-9_-]/g, "_");
const keyFor = (uid: string) => `${PREFIX}${safe(uid)}`;
const fileFor = (uid: string) => new File(Paths.document, `${keyFor(uid)}.json`);

async function readStored(uid: string): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(keyFor(uid));
  const f = fileFor(uid);
  return f.exists ? f.text() : null;
}

/** Returns the decrypted JSON. Files from before encryption are plain JSON;
 * they are read once and re-saved encrypted. */
async function readRaw(uid: string): Promise<{ text: string | null; legacyPlain: boolean }> {
  const stored = await readStored(uid);
  if (!stored) return { text: null, legacyPlain: false };
  if (stored.startsWith(ENC_PREFIX)) return { text: await decryptForDevice(stored), legacyPlain: false };
  return { text: stored, legacyPlain: true };
}

async function writeRaw(uid: string, s: string): Promise<void> {
  const sealed = await encryptForDevice(s);
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(keyFor(uid), sealed);
    return;
  }
  const f = fileFor(uid);
  if (!f.exists) f.create();
  f.write(sealed);
}

export async function loadStore(uid: string): Promise<LocalStore> {
  const hit = cache.get(uid);
  if (hit) return hit;
  let store: LocalStore = { profile: null, collections: {} };
  let migrate = false;
  // A Keychain read can fail briefly at launch (e.g. just after an update or
  // before the phone has settled); one miss used to show an empty store for
  // the whole session, which looked like lost notes and re-ran onboarding.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { text, legacyPlain } = await readRaw(uid);
      if (text) store = JSON.parse(text) as LocalStore;
      migrate = legacyPlain;
      unreadable.delete(uid);
      break;
    } catch (e) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      console.warn("[local-store] saved data could not be opened; leaving it untouched", e);
      unreadable.add(uid);
    }
  }
  const raced = cache.get(uid);
  if (raced) return raced;
  cache.set(uid, store);
  if (migrate) await persist(uid);
  return store;
}

/** Serialised save so two responses landing together can't clobber each other. */
const queued = new Map<string, Promise<void>>();

function persist(uid: string): Promise<void> {
  // A save already waiting will write the latest state; join it instead of
  // encrypting the whole store twice.
  const waiting = queued.get(uid);
  if (waiting) return waiting;
  const prev = chains.get(uid) || Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      queued.delete(uid);
      const s = cache.get(uid);
      if (s && !unreadable.has(uid) && !retired.has(uid)) await writeRaw(uid, JSON.stringify(s));
    });
  queued.set(uid, next);
  chains.set(uid, next);
  return next;
}

function sortKey(d: Doc): string {
  const v = d.date ?? d.ts ?? d.created_at ?? d.updated_at ?? "";
  return typeof v === "object" && v ? String(v.$date ?? "") : String(v);
}

export async function buildContext(uid: string, mode: ContextMode = "default"): Promise<LocalStore> {
  const s = await loadStore(uid);
  const collections: Record<string, Doc[]> = {};
  for (const [c, docs] of Object.entries(s.collections)) {
    const n = mode === "full" ? undefined : WINDOWS[mode][c];
    if (!n || docs.length <= n) collections[c] = docs;
    else collections[c] = [...docs].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1)).slice(-n);
  }
  return { profile: s.profile, collections };
}

function mergeDocs(c: string, existing: Doc[], incoming: Doc[], remove: string[] = []): Doc[] {
  const byId = new Map(existing.map((d) => [String(d._id), d]));
  for (const id of remove) byId.delete(id);
  const nk = NATURAL_KEY[c];
  for (const d of incoming) {
    const id = String(d._id);
    if (nk && d[nk]) {
      for (const [oid, od] of byId) if (oid !== id && od[nk] === d[nk]) byId.delete(oid);
    }
    byId.set(id, d);
  }
  return [...byId.values()];
}

export async function applyState(uid: string, state: StateDiff | null | undefined): Promise<void> {
  if (!state || !Object.keys(state).length || retired.has(uid)) return;
  const s = await loadStore(uid);
  for (const [c, change] of Object.entries(state)) {
    if (c === "profile") {
      s.profile = (change as Doc | null) ?? null;
      continue;
    }
    const ch = change as { upsert?: Doc[]; delete?: string[] };
    s.collections[c] = mergeDocs(c, s.collections[c] || [], ch.upsert || [], ch.delete || []);
  }
  await persist(uid);
}

/** Older server-held data moved onto the phone (keeps anything already here). */
export async function importData(uid: string, data: LocalStore): Promise<void> {
  const s = await loadStore(uid);
  if (!s.profile && data.profile) s.profile = data.profile;
  for (const [c, docs] of Object.entries(data.collections || {})) {
    const have = s.collections[c] || [];
    const fresh = (docs || []).filter((d) => {
      const nk = NATURAL_KEY[c];
      return !have.some((h) => String(h._id) === String(d._id) || (nk && d[nk] && h[nk] === d[nk]));
    });
    s.collections[c] = [...have, ...fresh];
  }
  await persist(uid);
}

/** True when this account's saved file exists but can't be opened (e.g. the
 * Keychain key didn't move to this phone). Nothing is saved until she
 * restores a snapshot or starts fresh. */
export async function isUnreadable(uid: string): Promise<boolean> {
  await loadStore(uid);
  return unreadable.has(uid);
}

/** Keeps the unopenable file aside, then lets saving resume. */
async function setAsideUnreadable(uid: string): Promise<void> {
  if (!unreadable.has(uid)) return;
  const stored = await readStored(uid);
  if (stored) {
    const aside = `${keyFor(uid)}.unreadable-${Date.now()}`;
    if (Platform.OS === "web") await AsyncStorage.setItem(aside, stored);
    else {
      const f = new File(Paths.document, `${aside}.json`);
      f.create();
      f.write(stored);
    }
  }
  unreadable.delete(uid);
}

/** "Start fresh": the unopenable file is kept aside and a new store begins. */
export async function startFresh(uid: string): Promise<void> {
  await setAsideUnreadable(uid);
  cache.set(uid, { profile: null, collections: {} });
  await persist(uid);
}

/** Restoring an Encrypted Snapshot: its profile wins, rows are merged in. */
export async function restoreData(uid: string, data: LocalStore): Promise<void> {
  const s = await loadStore(uid);
  // An explicit restore is her decision to replace what can't be opened.
  await setAsideUnreadable(uid);
  if (data.profile) s.profile = data.profile;
  for (const [c, docs] of Object.entries(data.collections || {})) {
    s.collections[c] = mergeDocs(c, s.collections[c] || [], docs || []);
  }
  await persist(uid);
}

/** Sign-in: the guest's on-device data joins the account's. */
export async function mergeInto(fromUid: string, toUid: string): Promise<void> {
  if (!fromUid || fromUid === toUid) return;
  const from = await loadStore(fromUid);
  if (!from.profile && !Object.keys(from.collections).length) return;
  await importData(toUid, from);
  await wipeStore(fromUid);
}

export async function clearCollections(uid: string, names: string[]): Promise<void> {
  const s = await loadStore(uid);
  for (const n of names) delete s.collections[n];
  await persist(uid);
}

export async function wipeStore(uid: string): Promise<void> {
  unreadable.delete(uid);
  cache.set(uid, { profile: null, collections: {} });
  await (chains.get(uid) || Promise.resolve()).catch(() => undefined);
  if (Platform.OS === "web") {
    await AsyncStorage.removeItem(keyFor(uid));
  } else {
    const f = fileFor(uid);
    if (f.exists) f.delete();
  }
  cache.delete(uid);
}

/** Account deletion: every local data file on this phone, instantly. */
export async function wipeAllLocal(): Promise<void> {
  const ids = [...cache.keys()];
  for (const id of ids) retired.add(id);
  cache.clear();
  unreadable.clear();
  queued.clear();
  for (const id of ids) await (chains.get(id) || Promise.resolve()).catch(() => undefined);
  chains.clear();
  await forgetDeviceKey().catch(() => undefined);
  if (Platform.OS === "web") {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(PREFIX)));
    return;
  }
  try {
    for (const item of new Directory(Paths.document).list()) {
      if (item instanceof File && item.name.startsWith(PREFIX)) item.delete();
    }
  } catch {
    /* nothing to remove */
  }
}
