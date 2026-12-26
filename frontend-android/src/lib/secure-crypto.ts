/**
 * AES-256-GCM for Solis's on-device data and Encrypted Snapshots.
 *
 * The device key is 32 random bytes kept in the iOS Keychain / Android
 * Keystore (expo-secure-store, this-device-only). It never leaves the phone.
 * On the web preview there is no hardware keystore, so the key sits in
 * browser storage; that is a preview limitation only.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { getRandomBytes } from "expo-crypto";
import { gcm } from "@noble/ciphers/aes";
import { sha256 } from "@noble/hashes/sha2";
import { hkdf } from "@noble/hashes/hkdf";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { base64, hex } from "@scure/base";

const DEVICE_KEY = "solis_local_key_v1";
export const ENC_PREFIX = "SOLISENC1:";

let _deviceKey: Uint8Array | null = null;

export function utf8Encode(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export function utf8Decode(b: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") return new TextDecoder().decode(b);
  // Hermes builds without TextDecoder: decode in chunks.
  let out = "";
  for (let i = 0; i < b.length; i += 8192) {
    out += String.fromCharCode(...b.subarray(i, i + 8192));
  }
  return decodeURIComponent(escape(out));
}

export function randomBytes(n: number): Uint8Array {
  return getRandomBytes(n);
}

async function readKey(): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(DEVICE_KEY);
  return SecureStore.getItemAsync(DEVICE_KEY);
}

async function writeKey(v: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(DEVICE_KEY, v);
    return;
  }
  await SecureStore.setItemAsync(DEVICE_KEY, v, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

/** The hardware-held AES-256 key for this phone's local data. */
export async function deviceKey(): Promise<Uint8Array> {
  if (_deviceKey) return _deviceKey;
  // A keystore read error throws here; a new key is made ONLY when there is
  // truly no key yet, so an existing file is never orphaned by a glitch.
  let h = await readKey();
  if (h === null || h === undefined) {
    h = hex.encode(randomBytes(32));
    await writeKey(h);
  }
  if (!/^[0-9a-f]{64}$/.test(h)) throw new Error("Device key is unreadable");
  _deviceKey = hex.decode(h);
  return _deviceKey;
}

/** Account deletion: the key goes, so any leftover file is unreadable. */
export async function forgetDeviceKey(): Promise<void> {
  _deviceKey = null;
  if (Platform.OS === "web") await AsyncStorage.removeItem(DEVICE_KEY);
  else await SecureStore.deleteItemAsync(DEVICE_KEY);
}

export function seal(key: Uint8Array, plain: Uint8Array, aad?: Uint8Array): Uint8Array {
  const nonce = randomBytes(12);
  const ct = gcm(key, nonce, aad).encrypt(plain);
  const out = new Uint8Array(12 + ct.length);
  out.set(nonce, 0);
  out.set(ct, 12);
  return out;
}

/** Throws if the key is wrong or the data was altered. */
export function open(key: Uint8Array, sealed: Uint8Array, aad?: Uint8Array): Uint8Array {
  return gcm(key, sealed.subarray(0, 12), aad).decrypt(sealed.subarray(12));
}

export async function encryptForDevice(text: string): Promise<string> {
  return ENC_PREFIX + base64.encode(seal(await deviceKey(), utf8Encode(text)));
}

export async function decryptForDevice(stored: string): Promise<string> {
  return utf8Decode(open(await deviceKey(), base64.decode(stored.slice(ENC_PREFIX.length))));
}

/** Snapshot key: her PIN (stretched) bound to the account's server-held key. */
export async function snapshotKey(pin: string, accountKeyHex: string, salt: Uint8Array): Promise<Uint8Array> {
  const pinKey = await pbkdf2Async(sha256, utf8Encode(pin), salt, { c: 60000, dkLen: 32 });
  const ikm = new Uint8Array(64);
  ikm.set(pinKey, 0);
  ikm.set(hex.decode(accountKeyHex), 32);
  return hkdf(sha256, ikm, salt, utf8Encode("solis-snapshot-v1"), 32);
}

export function sha256Hex(s: string): string {
  return hex.encode(sha256(utf8Encode(s)));
}

export { base64 };
