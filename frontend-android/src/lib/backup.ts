/**
 * Encrypted Snapshot: a PIN-locked copy of this phone's Solis data that she
 * can keep (Files, AirDrop, email) and restore on a new phone.
 *
 * Locked with AES-256-GCM under a key made from her 4-digit PIN AND a random
 * key the server holds for her Apple / Google account. The server never sees
 * the snapshot. A different account, or the wrong PIN, can't open it.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";

import { getUserId, req } from "@/src/lib/api";
import { loadStore, restoreData, type LocalStore } from "@/src/lib/local-store";
import { base64, open, randomBytes, seal, sha256Hex, snapshotKey, utf8Decode, utf8Encode } from "@/src/lib/secure-crypto";

export const SNAPSHOT_FORMAT = "solis-encrypted-snapshot";
const LOCK_KEY = "solis.backup.pin_lock";
const MAX_TRIES = 5;
const LOCK_MS = 5 * 60 * 1000;

export class BackupError extends Error {
  constructor(public code: "wrong_pin" | "other_account" | "not_snapshot" | "locked" | "pin_format", message: string) {
    super(message);
  }
}

interface Snapshot {
  format: typeof SNAPSHOT_FORMAT;
  v: 1;
  created_at: string;
  account: string; // sha256 of the owning account id, checked before decrypting
  salt: string;
  data: string;
}

async function accountKey(): Promise<{ account_id: string; key: string }> {
  return req<{ account_id: string; key: string }>("/backup/key", { method: "POST" });
}

function checkPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new BackupError("pin_format", "Your PIN must be exactly 4 digits.");
}

function sealSnapshot(k: Uint8Array, salt: Uint8Array, account: string, store: LocalStore): string {
  const sealed = seal(k, utf8Encode(JSON.stringify(store)), utf8Encode(account));
  const snap: Snapshot = {
    format: SNAPSHOT_FORMAT,
    v: 1,
    created_at: new Date().toISOString(),
    account,
    salt: base64.encode(salt),
    data: base64.encode(sealed),
  };
  return JSON.stringify(snap);
}

/** Builds the encrypted snapshot text for the current account. */
export async function buildSnapshot(pin: string): Promise<string> {
  checkPin(pin);
  const { account_id, key } = await accountKey();
  const store = await loadStore(await getUserId());
  const salt = randomBytes(16);
  const account = sha256Hex(account_id);
  const k = await snapshotKey(pin, key, salt);
  return sealSnapshot(k, salt, account, store);
}

// ── Automatic daily snapshot (on this phone only) ──────────────────────────
// Turning it on derives the snapshot key once from her PIN + account key and
// keeps it in the Keychain, so every 24 hours the app can re-seal a fresh
// snapshot file in its own storage without asking for the PIN and without
// any network call. Nothing is uploaded. The file opens exactly like an
// exported one: same account + her 4-digit PIN.
const AUTO_KEY = "solis.backup.auto_key.v1";
const AUTO_LAST = "solis.backup.auto_last";
const AUTO_FILE = "Solis-AutoSnapshot.solisbackup";
const AUTO_EVERY_MS = 24 * 60 * 60 * 1000;

interface AutoKey { k: string; salt: string; account: string; uid: string }

async function readAutoKey(): Promise<AutoKey | null> {
  if (Platform.OS === "web") return null;
  try {
    const raw = await SecureStore.getItemAsync(AUTO_KEY);
    return raw ? (JSON.parse(raw) as AutoKey) : null;
  } catch {
    return null;
  }
}

/** True when the daily automatic snapshot is switched on for this phone. */
export async function isAutoBackupOn(): Promise<boolean> {
  return (await readAutoKey()) !== null;
}

/** When the last automatic snapshot was written (ISO), or null. */
export async function lastAutoBackup(): Promise<string | null> {
  return AsyncStorage.getItem(AUTO_LAST).catch(() => null);
}

export async function enableAutoBackup(pin: string): Promise<void> {
  checkPin(pin);
  if (Platform.OS === "web") throw new Error("Automatic snapshots need the iPhone or Android app.");
  const { account_id, key } = await accountKey();
  const salt = randomBytes(16);
  const k = await snapshotKey(pin, key, salt);
  const auto: AutoKey = {
    k: base64.encode(k), salt: base64.encode(salt), account: sha256Hex(account_id), uid: await getUserId(),
  };
  await SecureStore.setItemAsync(AUTO_KEY, JSON.stringify(auto), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await runAutoBackupIfDue(true);
}

export async function disableAutoBackup(): Promise<void> {
  if (Platform.OS !== "web") await SecureStore.deleteItemAsync(AUTO_KEY).catch(() => undefined);
  await AsyncStorage.removeItem(AUTO_LAST).catch(() => undefined);
  const f = new File(Paths.document, AUTO_FILE);
  if (f.exists) f.delete();
}

/** Writes a fresh automatic snapshot if 24 hours have passed (or forced). */
export async function runAutoBackupIfDue(force = false): Promise<boolean> {
  const auto = await readAutoKey();
  if (!auto) return false;
  // Never seal another account's (or a guest's) data with this key.
  const uid = await getUserId();
  if (auto.uid !== uid) return false;
  const last = await lastAutoBackup();
  if (!force && last && Date.now() - Date.parse(last) < AUTO_EVERY_MS) return false;
  const store = await loadStore(uid);
  const text = sealSnapshot(base64.decode(auto.k), base64.decode(auto.salt), auto.account, store);
  const f = new File(Paths.document, AUTO_FILE);
  if (f.exists) f.delete();
  f.create();
  f.write(text);
  await AsyncStorage.setItem(AUTO_LAST, new Date().toISOString());
  return true;
}

/** Opens the share sheet with the latest automatic snapshot (after refreshing it). */
export async function shareAutoSnapshot(): Promise<void> {
  await runAutoBackupIfDue(true);
  const f = new File(Paths.document, AUTO_FILE);
  if (!f.exists) throw new Error("Turn on automatic snapshots first.");
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(f.uri, { mimeType: "application/octet-stream", UTI: "public.data", dialogTitle: "Save your Solis snapshot" });
  }
}

/** Saves the snapshot as a file and opens the share sheet. */
export async function exportSnapshot(pin: string): Promise<string> {
  const text = await buildSnapshot(pin);
  const name = `Solis-Snapshot-${new Date().toISOString().slice(0, 10)}.solisbackup`;
  if (Platform.OS === "web") {
    const doc = (globalThis as { document?: { createElement: (t: string) => { href: string; download: string; click: () => void } } }).document;
    if (doc) {
      const a = doc.createElement("a");
      a.href = `data:application/octet-stream;base64,${base64.encode(utf8Encode(text))}`;
      a.download = name;
      a.click();
    }
    return name;
  }
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  f.write(text);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(f.uri, { mimeType: "application/octet-stream", UTI: "public.data", dialogTitle: "Save your Solis snapshot" });
  }
  return name;
}

/** Lets her pick a snapshot file; returns its text, or null if cancelled. */
export async function pickSnapshotFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  if (Platform.OS === "web") {
    const webFile = (asset as { file?: { text: () => Promise<string> } }).file;
    return webFile ? webFile.text() : (await fetch(asset.uri)).text();
  }
  return new File(asset.uri).text();
}

async function lockState(): Promise<{ tries: number; until: number }> {
  try {
    return JSON.parse((await AsyncStorage.getItem(LOCK_KEY)) || "") as { tries: number; until: number };
  } catch {
    return { tries: 0, until: 0 };
  }
}

export function parseSnapshot(text: string): Snapshot {
  let snap: Snapshot;
  try {
    snap = JSON.parse(text) as Snapshot;
  } catch {
    throw new BackupError("not_snapshot", "That file isn't a Solis snapshot.");
  }
  if (snap?.format !== SNAPSHOT_FORMAT || snap.v !== 1 || !snap.data || !snap.salt || !snap.account) {
    throw new BackupError("not_snapshot", "That file isn't a Solis snapshot.");
  }
  return snap;
}

/** Checks the owner, then the PIN, then restores onto this phone. */
export async function restoreSnapshot(text: string, pin: string): Promise<{ logs: number; messages: number }> {
  checkPin(pin);
  const snap = parseSnapshot(text);
  const lock = await lockState();
  if (lock.until > Date.now()) {
    throw new BackupError("locked", "Too many wrong PINs. Try again in a few minutes.");
  }
  const { account_id, key } = await accountKey();
  if (sha256Hex(account_id) !== snap.account) {
    throw new BackupError("other_account", "This snapshot belongs to a different Apple or Google account.");
  }
  let plain: string;
  try {
    const k = await snapshotKey(pin, key, base64.decode(snap.salt));
    plain = utf8Decode(open(k, base64.decode(snap.data), utf8Encode(snap.account)));
  } catch {
    const tries = lock.tries + 1;
    await AsyncStorage.setItem(
      LOCK_KEY,
      JSON.stringify(tries >= MAX_TRIES ? { tries: 0, until: Date.now() + LOCK_MS } : { tries, until: 0 }),
    );
    throw new BackupError("wrong_pin", "That PIN doesn't match this snapshot.");
  }
  await AsyncStorage.removeItem(LOCK_KEY);
  const data = JSON.parse(plain) as LocalStore;
  await restoreData(await getUserId(), data);
  return {
    logs: data.collections?.logs?.length || 0,
    messages: data.collections?.chat_messages?.length || 0,
  };
}
