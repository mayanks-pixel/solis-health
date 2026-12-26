/**
 * Solis voice-out helper — Phase 14a.
 *
 * Strict on-device routing with a **fail-safe silence rule**.
 *
 * Architecture (no cloud, no streaming, by design):
 *   1. Query the host OS via `expo-speech` for available voices.
 *   2. Bind to a verified premium female identifier from our allow-list
 *      (iOS: Samantha / Karen / Moira / Tessa / Fiona / Allison / Ava;
 *      Android: any voice in the `en-GB` female cluster from Google TTS,
 *      preferring "high-quality" / "premium" / "neural" variants).
 *   3. If — and only if — a verified female voice is bound, speak the
 *      response with that voice locked in.
 *   4. If the OS errors, times out, or returns no verified female voice,
 *      remain **completely silent** and render the response strictly as
 *      on-screen text.  Under no circumstances do we let the OS pick a
 *      default voice (which could accidentally be male).
 *
 * The cloud streaming path (ElevenLabs) is intentionally removed from
 * runtime — `ELEVENLABS_API_KEY` stays unprovisioned per Phase 14
 * directive.
 */
import * as Speech from "expo-speech";

const VOICE_INIT_TIMEOUT_MS = 4000;

// --- Verified female-voice allow-list ---------------------------------------
// Names below are matched case-insensitively against `Voice.name`.  Order
// matters — premium / enhanced identifiers come first.
const PREMIUM_FEMALE_NAMES = [
  // iOS — Samantha is the Siri-Premium default English female on US devices;
  // the rest are documented Apple system voices known to be female.
  "samantha",
  "ava",
  "allison",
  "susan",
  "karen", // en-AU female
  "moira", // en-IE female
  "tessa", // en-ZA female
  "fiona", // en-scotland female
  "kate",
  "serena",
  "victoria",
  "veena", // en-IN female
];

const FEMALE_KEYWORDS = ["female", "woman", "girl"];

// --- Cache the picked voice id so we don't re-query on every utterance ------
type VoiceState =
  | { kind: "unresolved" }
  | { kind: "bound"; voice: Speech.Voice }
  | { kind: "muted"; reason: string };

let _voiceState: VoiceState = { kind: "unresolved" };

function _isFemaleVoice(v: Speech.Voice): boolean {
  const name = (v.name || "").toLowerCase();
  const id = (v.identifier || "").toLowerCase();
  // 1) Explicit allow-list of known female system voice names.
  if (PREMIUM_FEMALE_NAMES.some((n) => name.includes(n) || id.includes(n))) {
    return true;
  }
  // 2) The voice metadata explicitly identifies as female.
  if (FEMALE_KEYWORDS.some((k) => name.includes(k) || id.includes(k))) {
    return true;
  }
  return false;
}

function _isPremium(v: Speech.Voice): boolean {
  // expo-speech surfaces `quality: VoiceQuality.Enhanced` on iOS for
  // the downloaded Siri voices (Samantha-Enhanced, etc.).  On Android,
  // the Google TTS engine exposes its high-fidelity voices through
  // `quality: 'Enhanced'` too — and the voice name often includes
  // "network" or "neural".
  if (v.quality === Speech.VoiceQuality.Enhanced) return true;
  const n = (v.name || "").toLowerCase();
  return /enhanced|premium|neural|network|wavenet|natural/.test(n);
}

function _rankVoice(v: Speech.Voice): number {
  // Higher number wins.
  let score = 0;
  if (_isPremium(v)) score += 100;
  // Prefer en-GB → en-US → other English locales → others.
  const lang = (v.language || "").toLowerCase();
  if (lang.startsWith("en-gb")) score += 30;
  else if (lang.startsWith("en-us")) score += 20;
  else if (lang.startsWith("en")) score += 10;
  // Allow-list position bonus — earlier entries are stronger picks.
  const name = (v.name || "").toLowerCase();
  const idx = PREMIUM_FEMALE_NAMES.findIndex((n) => name.includes(n));
  if (idx !== -1) score += Math.max(0, 20 - idx);
  return score;
}

async function _withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return await Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`voice_init_timeout_${ms}ms`)), ms),
    ),
  ]);
}

/**
 * Resolve and cache the verified premium female voice id once.
 *
 * Returns the bound voice on success, OR null when no verified female
 * voice can be found / the OS times out / the OS errors.  A null return
 * **mutes Solis** for the rest of the session.
 */
async function _resolveVoice(): Promise<Speech.Voice | null> {
  if (_voiceState.kind === "bound") return _voiceState.voice;
  if (_voiceState.kind === "muted") return null;

  try {
    const voices = await _withTimeout(
      Speech.getAvailableVoicesAsync(),
      VOICE_INIT_TIMEOUT_MS,
    );
    const femaleVoices = (voices || []).filter(_isFemaleVoice);
    if (femaleVoices.length === 0) {
      _voiceState = { kind: "muted", reason: "no_female_voice_available" };
      // eslint-disable-next-line no-console
      console.warn("[Solis voice] muted: no verified female voice on this device");
      return null;
    }
    femaleVoices.sort((a, b) => _rankVoice(b) - _rankVoice(a));
    const picked = femaleVoices[0];
    _voiceState = { kind: "bound", voice: picked };
    return picked;
  } catch (e) {
    _voiceState = {
      kind: "muted",
      reason: `voice_init_error:${e instanceof Error ? e.message : String(e)}`,
    };
    // eslint-disable-next-line no-console
    console.warn("[Solis voice] muted on error:", e);
    return null;
  }
}

/**
 * Hard-stop any active utterance.
 */
export function stopSolisVoice() {
  try {
    void Speech.stop();
  } catch {
    /* noop */
  }
}

/**
 * Returns `true` if the device has a verified female voice bound (and
 * therefore Solis will speak), or `false` if the session is in the
 * mute-by-policy state.  Useful for the UI to show a "voice unavailable
 * — text only" hint.
 */
export async function isSolisVoiceAvailable(): Promise<boolean> {
  const v = await _resolveVoice();
  return v !== null;
}

/**
 * Speak `text` as Solis using the verified premium female system voice.
 *
 * Returns `true` if speech was dispatched, `false` if the policy
 * required silence (no verified female voice / OS error / timeout).
 *
 * The caller is expected to render `text` on screen regardless so the
 * user never loses Solis' words — speech is an enhancement, not a
 * substitute for the text bubble.
 *
 * Sprint C.5 — accepts an `onDuration(ms)` callback fired when the OS
 * reports the utterance is done.  Used by the metering layer to POST
 * actual playback time to `/api/usage/tts`.
 */
export async function playSolisVoice(
  text: string,
  locale?: string | null,
  options?: { onDuration?: (ms: number) => void },
): Promise<boolean> {
  const trimmed = (text || "").trim();
  if (!trimmed) return false;

  // Always interrupt any prior utterance — keep one Solis voice at a time.
  stopSolisVoice();

  const voice = await _resolveVoice();
  if (!voice) {
    // FAIL-SAFE SILENCE — by policy we never let the OS pick.
    return false;
  }

  try {
    const startedAt = Date.now();
    let reported = false;
    const reportOnce = () => {
      if (reported) return;
      reported = true;
      const ms = Date.now() - startedAt;
      try {
        options?.onDuration?.(ms);
      } catch {
        /* swallow telemetry errors */
      }
    };

    Speech.speak(trimmed, {
      voice: voice.identifier,
      // Match the locale of the user when it cleanly maps to the voice's
      // language; otherwise fall back to the voice's own language so the
      // prosody stays correct.
      language: locale && voice.language?.toLowerCase().startsWith(locale.split("-")[0].toLowerCase())
        ? locale
        : voice.language,
      pitch: 1.0,
      rate: 1.0,
      onDone: reportOnce,
      onStopped: reportOnce,
      onError: () => {
        // Even mid-utterance OS errors should trigger silence -- DO NOT
        // restart with a default voice.
        _voiceState = { kind: "muted", reason: "runtime_error" };
        reportOnce();
        // eslint-disable-next-line no-console
        console.warn("[Solis voice] muted: runtime onError");
      },
    });
    return true;
  } catch (e) {
    _voiceState = {
      kind: "muted",
      reason: `speak_throw:${e instanceof Error ? e.message : String(e)}`,
    };
    // eslint-disable-next-line no-console
    console.warn("[Solis voice] muted: speak() threw", e);
    return false;
  }
}

/**
 * Diagnostic helper — surfaces the current voice binding state so the
 * profile screen / debug panel can show "Voice: Samantha (Enhanced)"
 * or "Voice: muted (no verified female voice on this device)".
 */
export async function getSolisVoiceState(): Promise<{
  bound: boolean;
  name?: string;
  identifier?: string;
  language?: string;
  quality?: string;
  muted_reason?: string;
}> {
  await _resolveVoice();
  if (_voiceState.kind === "bound") {
    return {
      bound: true,
      name: _voiceState.voice.name,
      identifier: _voiceState.voice.identifier,
      language: _voiceState.voice.language,
      quality: String(_voiceState.voice.quality ?? "default"),
    };
  }
  if (_voiceState.kind === "muted") {
    return { bound: false, muted_reason: _voiceState.reason };
  }
  return { bound: false, muted_reason: "unresolved" };
}
