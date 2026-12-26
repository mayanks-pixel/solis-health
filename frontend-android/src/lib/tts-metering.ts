/**
 * Sprint C.5 — TTS Metering Helper
 *
 * Wraps `playSolisVoice` with:
 *   1. Actual playback-duration measurement via `Speech.onDone`.
 *   2. A POST to `/api/usage/tts` reporting the duration_ms.
 *   3. A soft-paywall trigger when the backend reports
 *      `soft_paywall_active = true` (Tier-1 / Sanctuary 30s nudge).
 *
 * The helper is decoupled from the React tree (uses a singleton listener
 * registry) so any call site can fire-and-forget speak + meter without
 * threading hooks through component props.
 */
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { playSolisVoice, stopSolisVoice } from "@/src/lib/solis-voice";
import { playElevenLabsVoice, stopElevenLabsVoice } from "@/src/lib/elevenlabs-voice";
import { reapplyAudioRoute } from "@/src/components/AudioRouteControls";
import { subscriptionApi, TtsUsageBlock } from "@/src/lib/subscription";

type Listener = (status: TtsUsageBlock) => void;
const listeners = new Set<Listener>();

// Phase 2C · Batch 6 companion — Raw playback listeners. Fires with the
// measured `durationMs` of every real TTS playback BEFORE the backend
// round-trip, so consumers (e.g. SovereignLadderProvider's conversation
// timer) can advance a counter only while Solis is actually speaking —
// not on wall-clock idle time.
type PlaybackListener = (durationMs: number) => void;
const playbackListeners = new Set<PlaybackListener>();

/**
 * Register a callback that fires after every TTS recording.  The
 * `<SoftPaywallSheet>` provider hooks into this to surface the upgrade
 * nudge when the backend flags it.
 */
export function onTtsStatus(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Register a callback that fires with the raw measured playback duration
 * (in milliseconds) for every real TTS synthesis event. Fires BEFORE the
 * backend record round-trip so downstream metering (like the Sovereign
 * Ladder conversation timer) advances in real time even when the network
 * is slow. Guarded by the same `< 250ms` no-op threshold as the backend
 * record path so synthesis errors don't pollute the signal.
 */
export function onTtsPlayback(listener: PlaybackListener): () => void {
  playbackListeners.add(listener);
  return () => {
    playbackListeners.delete(listener);
  };
}

async function _recordToBackend(
  text: string,
  durationMs: number,
  // Was hardcoded to "native", so premium playback was billed and reported as
  // device speech. The caller now passes what actually spoke.
  provider: "native" | "elevenlabs" = "native",
) {
  try {
    const body = await subscriptionApi.recordTts({
      duration_ms: durationMs,
      text,
      voice_provider: provider,
    });
    // Fan out to any listener (e.g., SoftPaywallProvider).
    listeners.forEach((l) => {
      try {
        l(body);
      } catch {
        /* swallow listener errors */
      }
    });
  } catch (e) {
    // Network / 4xx hiccups should never disrupt the speech UX.
    // eslint-disable-next-line no-console
    console.warn("[tts-metering] record failed", e);
  }
}

// ── Voice session lock ─────────────────────────────────────────────────────
// Every phone signed into the same account draws from one shared allowance,
// and only one of them may speak at a time. Minutes are billed every few
// seconds while Solis speaks; at zero the server says stop and she stops.
const BEAT_MS = 5000;
const DEVICE_KEY = "solis.voice.device_id";
let _deviceId: string | null = null;

async function deviceId(): Promise<string> {
  if (_deviceId) return _deviceId;
  let id = await AsyncStorage.getItem(DEVICE_KEY).catch(() => null);
  if (!id) {
    id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem(DEVICE_KEY, id).catch(() => undefined);
  }
  _deviceId = id;
  return id;
}

function fanOut(status: TtsUsageBlock) {
  listeners.forEach((l) => {
    try { l(status); } catch { /* swallow listener errors */ }
  });
}

type VoiceSession = {
  id: string; startedAt: number; timer: ReturnType<typeof setInterval> | null; ended: boolean; maxMs: number;
};

/** Opens a session; null = speak without one (offline), false = must stay silent. */
async function openVoiceSession(text: string): Promise<VoiceSession | null | false> {
  try {
    const r = await subscriptionApi.voiceStart(await deviceId());
    // Ceiling: ~2.5x the time this text takes to read aloud, plus fetch time.
    // A playback that never reports "done" can't hold the lock or bill on.
    const maxMs = Math.ceil((text.length / 14) * 1000 * 2.5) + 20_000;
    return { id: r.session_id, startedAt: Date.now(), timer: null, ended: false, maxMs };
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 409) {
      Alert.alert("Solis is speaking on another device", "Your account is using voice on another device right now. Text replies still appear here.");
      return false;
    }
    if (status === 402) {
      Alert.alert("Monthly voice allowance reached", "You've used this month's voice minutes. Solis will keep replying in text until your allowance renews.");
      return false;
    }
    return null; // network hiccup: speak, and bill afterwards the old way
  }
}

function startBeats(session: VoiceSession) {
  session.timer = setInterval(async () => {
    if (session.ended) return;
    if (Date.now() - session.startedAt > session.maxMs) {
      void closeVoiceSession(session, Math.min(Date.now() - session.startedAt, session.maxMs));
      return;
    }
    try {
      const r = await subscriptionApi.voiceBeat(session.id, Date.now() - session.startedAt);
      if (r.stop && !session.ended) {
        session.ended = true;
        if (session.timer) clearInterval(session.timer);
        stopSolisVoice();
        stopElevenLabsVoice();
        fanOut(r);
        Alert.alert("Monthly voice allowance reached", "Solis stopped speaking because this month's voice minutes are used up. Her replies continue in text.");
      }
    } catch { /* a missed beat is billed on the next one */ }
  }, BEAT_MS);
}

async function closeVoiceSession(session: VoiceSession, elapsedMs: number) {
  if (session.timer) clearInterval(session.timer);
  if (session.ended) return;
  session.ended = true;
  try {
    fanOut(await subscriptionApi.voiceEnd(session.id, elapsedMs));
  } catch { /* the lease expires on its own */ }
}

/**
 * Drop-in replacement for `playSolisVoice` that also records duration
 * and emits the status update to listeners.
 */
export async function playSolisVoiceMetered(
  text: string,
  locale?: string | null,
): Promise<boolean> {
  const trimmed = (text || "").trim();
  if (!trimmed) return false;

  // Guard against absurdly short callbacks (some Android backends fire
  // onDone immediately on synthesis errors). Anything under 250ms is
  // treated as a non-event.
  //
  // Fan the raw duration out to any playback listener FIRST so consumers
  // (like the Sovereign Ladder conversation timer) advance in real time even
  // if the backend record is slow / offline.
  const session = await openVoiceSession(trimmed);
  if (session === false) return false;
  if (session) startBeats(session);

  const meter = (provider: "native" | "elevenlabs") => (ms: number) => {
    if (session) void closeVoiceSession(session, ms);
    if (ms < 250) return;
    playbackListeners.forEach((l) => {
      try { l(ms); } catch { /* swallow listener errors */ }
    });
    // Billed live through the session; only an offline start bills afterwards.
    if (!session) void _recordToBackend(trimmed, ms, provider);
  };

  // Recording (and expo-audio's recorder) leave the iOS session in
  // playAndRecord, whose default output is the earpiece. Re-assert the
  // user's chosen route before every reply, not just when she taps it.
  await reapplyAudioRoute();

  // Premium first. The server decides entitlement -- it answers 402 for a free
  // account and 503 when no key is configured, and in both cases this returns
  // false and the device voice speaks instead. So a subscriber hears the
  // ElevenLabs studio voice and everyone else hears Siri / the Android engine,
  // with no tier check duplicated in the client.
  const spokePremium = await playElevenLabsVoice(trimmed, {
    onDuration: meter("elevenlabs"),
  });
  if (spokePremium) return true;

  const spoke = await playSolisVoice(trimmed, locale, { onDuration: meter("native") });
  if (!spoke && session) void closeVoiceSession(session, 0);
  return spoke;
}
