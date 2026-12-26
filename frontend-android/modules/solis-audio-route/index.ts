/**
 * Native audio-route switch for Solis playback.
 *
 * The earpiece control used to call expo-audio's `setAudioModeAsync({
 * shouldRouteThroughEarpiece })`, which expo-audio documents as
 * `@platform android`. On iOS it did nothing, so the button highlighted and
 * the sound kept coming out of the speaker. iOS needs AVAudioSession, which
 * Expo does not surface -- hence this module.
 *
 * `requireOptionalNativeModule` rather than `requireNativeModule`: in Expo Go
 * and on web the native side is absent, and a hard require would throw at
 * import time and take the whole Solis screen down. Callers get `false` and
 * fall back to the previous expo-audio behaviour.
 */
import { requireOptionalNativeModule } from "expo-modules-core";

export type NativeAudioRoute = "earpiece" | "loudspeaker";

interface SolisAudioRouteNative {
  setRoute(route: NativeAudioRoute): Promise<boolean>;
  currentOutput(): Promise<string>;
}

const native = requireOptionalNativeModule<SolisAudioRouteNative>("SolisAudioRoute");

/** True when the native module is present (a real build, not Expo Go / web). */
export const isNativeRouteAvailable = native != null;

/**
 * Point playback at the receiver or the loudspeaker.
 * Returns true only when the session actually changed, so the caller can tell
 * a real switch from a silent no-op.
 */
export async function setNativeAudioRoute(route: NativeAudioRoute): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.setRoute(route);
  } catch {
    return false;
  }
}

/** Where the OS says audio is going right now. "unknown" when unavailable. */
export async function currentNativeOutput(): Promise<string> {
  if (!native) return "unknown";
  try {
    return await native.currentOutput();
  } catch {
    return "unknown";
  }
}
