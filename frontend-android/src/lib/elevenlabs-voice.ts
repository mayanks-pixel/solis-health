/**
 * Premium voice: stream Solis's reply from ElevenLabs instead of the device.
 *
 * The backend has had /api/voice/synthesize since Phase 13 -- it gates on tier,
 * streams MP3 from ElevenLabs, and returns 402 for free accounts or 503 when no
 * key is configured. The app never called it. Every user, paid or not, heard
 * expo-speech (the system voice: Siri on iOS, the Google engine on Android),
 * so the ElevenLabs entitlement people were paying for did nothing.
 *
 * Entitlement is NOT decided here. We simply ask; the server answers 402 if the
 * account is not premium and the caller falls back to the device voice. That
 * keeps one source of truth for who is entitled -- duplicating the tier check
 * in the client would drift the moment a plan changed mid-session.
 */
import { createAudioPlayer } from "expo-audio";
import { File, Paths } from "expo-file-system";

import { V2, authHeaders } from "@/src/lib/api";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

export interface ElevenLabsPlayOptions {
  /** Measured playback duration, for the same metering the device voice reports. */
  onDuration?: (ms: number) => void;
}

/** Set while a premium clip is playing so stopVoice() can interrupt it. */
let _active: { stop: () => void } | null = null;

/** Stops an in-flight premium clip. No-op when the device voice is speaking. */
export function stopElevenLabsVoice(): void {
  try {
    _active?.stop();
  } catch {
    /* already gone */
  }
  _active = null;
}

/**
 * Speak `text` in the ElevenLabs voice.
 *
 * Returns TRUE only when audio actually played. FALSE means the caller should
 * fall back to the device voice -- free tier (402), unconfigured key (503),
 * offline, or any playback failure. It never throws, because a voice problem
 * must not break the conversation.
 */
export async function playElevenLabsVoice(
  text: string,
  opts: ElevenLabsPlayOptions = {},
): Promise<boolean> {
  const trimmed = (text || "").trim();
  if (!trimmed || !BASE) return false;

  let file: File | null = null;
  try {
    const res = await fetch(`${V2}/voice/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ text: trimmed }),
    });

    // 402 = not premium, 503 = no key on the server. Both are normal answers,
    // not errors: the device voice takes over and the user hears a reply.
    if (!res.ok) return false;

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength < 512) return false; // truncated stream -- prefer the device voice

    file = new File(Paths.cache, `solis-tts-${Date.now()}.mp3`);
    file.create();
    file.write(bytes);

    const player = createAudioPlayer(file.uri);
    const startedAt = Date.now();

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      _active = {
        stop: () => {
          try { player.pause(); } catch { /* already stopped */ }
          finish();
        },
      };
      const sub = player.addListener("playbackStatusUpdate", (status) => {
        if (status?.didJustFinish) {
          try { sub?.remove?.(); } catch { /* no-op */ }
          finish();
        }
      });
      player.play();
      // Safety net: if the finish event never arrives we must not leave the
      // promise pending forever and strand the conversation.
      setTimeout(finish, 120_000);
    });

    const durationMs = Date.now() - startedAt;
    try { player.remove(); } catch { /* no-op */ }
    if (durationMs >= 250) opts.onDuration?.(durationMs);
    return true;
  } catch {
    return false;
  } finally {
    _active = null;
    try { file?.delete(); } catch { /* cache file, harmless if it lingers */ }
  }
}
