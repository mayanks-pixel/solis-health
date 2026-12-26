// Phase 2C · Batch 3 · Item #1 — Audio route + mute state matrix.
//
// Elegant three-way switch surfaced on the Solis chat UI so the user can
// pick where her voice reply plays back:
//   • Loudspeaker            — routes to outer device speaker (full volume).
//   • Earpiece (default)     — routes privately to the upper receiver mesh.
//   • Mute                   — silences outbound audio while keeping the
//                              on-screen transcription live.
//
// The Expo `expo-audio` module exposes `setAudioModeAsync` which drives
// `AVAudioSessionCategoryPlayback` on iOS and `USAGE_MEDIA` on Android.
// NOTE: `expo-audio` does NOT expose an iOS speaker/earpiece switch — for
// that we fall back to `expo-av`'s legacy `Audio.setAudioModeAsync` which
// still carries the `playsThroughEarpieceAndroid` + iOS category matrix.
// The route is SESSION-scoped: it holds for every reply while the chat
// screen is focused and resets to Earpiece when the user leaves the chat.
import React, { useCallback, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";

import { colors, radius } from "@/src/theme";
import { setNativeAudioRoute } from "@/modules/solis-audio-route";

export type AudioRoute = "loudspeaker" | "earpiece" | "mute";

const DEFAULT_ROUTE: AudioRoute = "earpiece";

let _cachedRoute: AudioRoute = DEFAULT_ROUTE;
// True only while the Solis chat screen is focused — re-applying the route
// before playback is scoped to the chat so other screens behave as before.
let _chatFocused = false;
// While the mic is live the session must stay in record mode; switching it
// back to playback here would make expo-audio stop the recorder.
let _recording = false;

/** Called by the chat mic so a reply arriving mid-recording can't kill it. */
export function setRecordingActive(active: boolean): void {
  _recording = active;
}

async function applyRoute(route: AudioRoute): Promise<void> {
  _cachedRoute = route;
  // While recording, leave the session alone; reapplyAudioRoute() restores
  // the route once the mic stops. Mute's stop-playback below still runs.
  const sessionLocked = _recording;

  // ── Primary session — `expo-audio` uses NEW property names since SDK 54:
  //    playsInSilentModeIOS      → playsInSilentMode
  //    playThroughEarpieceAndroid → shouldRouteThroughEarpiece
  //    allowsRecordingIOS        → allowsRecording
  //    interruptionModeIOS       → interruptionMode
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const audio = require("expo-audio");
    if (!sessionLocked && audio?.setAudioModeAsync) {
      await audio.setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: false,
        // Loudspeaker: shouldRouteThroughEarpiece=false. Earpiece: true so
        // playback stays on the receiver. Mute is handled by silencing the
        // player output (see `isMutedForRoute` below).
        shouldRouteThroughEarpiece: route === "earpiece",
        interruptionMode: "mixWithOthers",
      });
    }
  } catch {
    // Native module unavailable (Expo Go / web) — the UI still updates.
  }

  // ── iOS receiver routing. The expo-audio call above only covers Android:
  // `shouldRouteThroughEarpiece` is documented `@platform android`, so on
  // iPhone the earpiece button used to highlight and change nothing. The
  // local `solis-audio-route` module reaches AVAudioSession directly, which
  // is the only way to reach the receiver on iOS.
  //
  // Mute keeps whatever route is already active — silence has no output
  // device, and switching the session under a mute would fight the
  // Speech.stop() below.
  if (route !== "mute" && !sessionLocked) {
    // Returns false in Expo Go / web / if the session refuses, in which case
    // we simply keep the expo-audio behaviour rather than pretending.
    await setNativeAudioRoute(route);
  }

  // ── Mute-mid-playback — if the user flipped to Mute while Solis is
  // speaking, stop any in-flight expo-speech utterance immediately so the
  // silence takes effect on the next syllable, not the next reply.
  if (route === "mute") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Speech = require("expo-speech");
      if (Speech?.stop) {
        await Speech.stop();
      }
    } catch {
      /* expo-speech unavailable — nothing to stop. */
    }
    // Premium replies play through expo-audio, not expo-speech, so the stop
    // above does not reach them. Without this a subscriber tapping Mute
    // mid-sentence would keep hearing the ElevenLabs clip to the end.
    try {
      const { stopElevenLabsVoice } = await import("@/src/lib/elevenlabs-voice");
      stopElevenLabsVoice();
    } catch {
      /* module unavailable — nothing to stop. */
    }
  }
}

/** The route chosen for the current chat session (defaults to earpiece). */
export async function getAudioRoute(): Promise<AudioRoute> {
  return _cachedRoute;
}

/**
 * Re-assert the session's route on the OS audio session. Recording flips
 * iOS into playAndRecord (earpiece by default), so this runs after every
 * recording and before every reply. No-op outside the chat screen.
 */
export async function reapplyAudioRoute(): Promise<void> {
  if (!_chatFocused || _cachedRoute === "mute") return;
  await applyRoute(_cachedRoute);
}

/** Callers should check this before enqueueing TTS. */
export function isMutedForRoute(route: AudioRoute): boolean {
  return route === "mute";
}

export function AudioRouteControls({
  onChange,
  compact = false,
}: {
  onChange?: (route: AudioRoute) => void;
  compact?: boolean;
}) {
  const [route, setRoute] = useState<AudioRoute>(_cachedRoute);

  // Entering the chat starts a session on the default route; leaving it
  // (tab switch, back navigation, unmount) resets to Earpiece for next time.
  useFocusEffect(
    useCallback(() => {
      _chatFocused = true;
      setRoute(_cachedRoute);
      void applyRoute(_cachedRoute);
      return () => {
        _chatFocused = false;
        _recording = false;
        _cachedRoute = DEFAULT_ROUTE;
        setRoute(DEFAULT_ROUTE);
      };
    }, []),
  );

  const pick = useCallback(
    async (next: AudioRoute) => {
      setRoute(next);
      await applyRoute(next);
      onChange?.(next);
    },
    [onChange],
  );

  const items: { key: AudioRoute; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
    { key: "loudspeaker", icon: "volume-high-outline", label: "Speaker" },
    { key: "earpiece", icon: "ear-outline", label: "Earpiece" },
    { key: "mute", icon: "volume-mute-outline", label: "Mute" },
  ];

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]} testID="audio-route-controls">
      {items.map((it) => {
        const active = route === it.key;
        return (
          <TouchableOpacity
            key={it.key}
            testID={`audio-route-${it.key}`}
            onPress={() => pick(it.key)}
            style={[styles.btn, active && styles.btnActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Route audio to ${it.label}`}
          >
            <Ionicons
              name={it.icon}
              size={compact ? 14 : 16}
              color={active ? colors.bg : colors.textPrimary}
            />
            {!compact ? (
              <Text style={[styles.label, active && styles.labelActive]}>{it.label}</Text>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    gap: 6,
    padding: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    // `colors.card` has never existed in the theme, so this strip rendered
    // with no background at all. Every other control surface uses `surface`.
    backgroundColor: colors.surface,
    alignSelf: "flex-start",
  },
  wrapCompact: {
    padding: 2,
    gap: 3,
  },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: "transparent",
  },
  btnActive: {
    backgroundColor: colors.primary,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  labelActive: {
    color: colors.bg,
  },
});
