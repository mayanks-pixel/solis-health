import React, { useCallback, useEffect, useState } from "react";
import { TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "@/src/theme";
import { stopSolisVoice } from "@/src/lib/solis-voice";
import { playSolisVoiceMetered } from "@/src/lib/tts-metering";

interface Props {
  text: string;
  size?: number;
  testID?: string;
}

/**
 * Tap-to-replay button for assistant messages.
 *
 * Phase 13 — delegates to `playSolisVoice`, which prefers the ElevenLabs
 * "Charlotte" streaming TTS and silently falls back to `expo-speech` when
 * the cloud key is unavailable.  Toggling the button mid-playback stops
 * whichever provider is active.
 */
export default function SpeakerButton({ text, size = 16, testID }: Props) {
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      stopSolisVoice();
    };
  }, []);

  const onPress = useCallback(async () => {
    try {
      if (speaking) {
        stopSolisVoice();
        setSpeaking(false);
        return;
      }
      setBusy(true);
      setSpeaking(true);
      await playSolisVoiceMetered(text);
      // We don't have a reliable "finished" callback that works across
      // both providers, so we clear the visual state after a generous
      // estimated duration (≈100 wpm).  Tapping again forces stop.
      const wordCount = text.trim().split(/\s+/).length;
      const estMs = Math.max(2500, Math.min(45000, wordCount * 360));
      setTimeout(() => setSpeaking(false), estMs);
    } finally {
      setBusy(false);
    }
  }, [text, speaking]);

  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      style={[styles.btn, speaking && styles.btnActive]}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={speaking ? "Stop reading aloud" : "Read aloud"}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <Ionicons
          name={speaking ? "stop-outline" : "volume-medium-outline"}
          size={size}
          color={speaking ? colors.bg : colors.primaryDeep}
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 32,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceWarm,
    alignItems: "center",
    justifyContent: "center",
  },
  btnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
});
