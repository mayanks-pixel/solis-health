/**
 * Voice note → Today's Log. Records, sends to /api/v1/voice-log (Whisper +
 * parser), selects the matching pills, writes symptoms to Apple Health /
 * Health Connect (when write-back is on) and offers to hand the note to
 * Solis so she can confirm what was logged.
 */
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { AudioModule, RecordingPresets, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { uploadErrorMessage, uploadForm } from "@/src/utils/upload";
import { isHealthWriteBackEnabled, pushSolisSymptoms } from "@/src/lib/health";
import { colors, radius } from "@/src/theme";
import { VOICE_NOTE_MAX_SECONDS } from "@/src/lib/plan-limits";

export interface VoiceLogResult {
  transcript: string;
  added_symptoms: string[];
  flow: string | null;
  mood: number | null;
  energy: number | null;
  pain: number | null;
  note?: string | null;
}

export default function VoiceLogButton({
  date,
  onLogged,
  locked = false,
  onLocked,
}: {
  date: string;
  onLogged: (r: VoiceLogResult) => void;
  /** Below Resonance: tapping shows the upgrade prompt instead. */
  locked?: boolean;
  onLocked?: () => void;
}) {
  const router = useRouter();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rs = useAudioRecorderState(recorder);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<VoiceLogResult | null>(null);
  const stopping = useRef(false);

  const start = async () => {
    try {
      const cur = await AudioModule.getRecordingPermissionsAsync();
      let granted = cur.granted;
      if (!granted && cur.canAskAgain) granted = (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (!granted) {
        Alert.alert("Microphone needed", "Allow the microphone to log by voice.", [
          { text: "Not now", style: "cancel" },
          { text: "Open Settings", onPress: () => Linking.openSettings() },
        ]);
        return;
      }
      await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      Alert.alert("Voice unavailable", e instanceof Error ? e.message : String(e));
    }
  };

  const stop = async () => {
    // Manual tap and the 20s auto-stop can race; only one may upload.
    if (stopping.current || (!recorder.isRecording && !rs.isRecording)) return;
    stopping.current = true;
    try {
      await recorder.stop();
    } catch (e) {
      stopping.current = false;
      throw e;
    }
    const uri = recorder.uri;
    if (!uri) {
      stopping.current = false;
      return;
    }
    setBusy(true);
    try {
      const r = await uploadForm<VoiceLogResult>(
        "/v1/voice-log",
        { uri, name: "voice-note.m4a", type: "audio/m4a" },
        { date },
      );
      setLast(r);
      onLogged(r);
      if (r.added_symptoms.length && (await isHealthWriteBackEnabled())) {
        await pushSolisSymptoms([{ date, symptoms: r.added_symptoms }]).catch(() => undefined);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(
        "Voice note failed",
        msg.includes("no_speech") ? "I couldn't hear a full note — try again a little closer to the mic." : uploadErrorMessage(e),
      );
    } finally {
      setBusy(false);
      stopping.current = false;
    }
  };

  // Fair Usage: notes stop and log themselves at 20 seconds.
  const secs = Math.floor((rs.durationMillis || 0) / 1000);
  useEffect(() => {
    if (rs.isRecording && secs >= VOICE_NOTE_MAX_SECONDS) void stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rs.isRecording, secs]);

  const askSolis = () => {
    if (!last) return;
    const logged = last.added_symptoms.length ? last.added_symptoms.join(", ") : "no symptoms";
    router.push({
      pathname: "/(tabs)/solis",
      params: {
        prefill: `Hi Solis, I just logged a voice note for ${date}: "${last.transcript}". You logged: ${logged}${
          last.flow && last.flow !== "none" ? `, flow ${last.flow}` : ""
        }. Can you confirm that's right and tell me what might be going on?`,
      },
    });
  };

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        testID="voice-log-btn"
        onPress={locked ? onLocked : rs.isRecording ? stop : start}
        disabled={busy}
        style={[styles.btn, rs.isRecording && styles.btnRec]}
        accessibilityRole="button"
        accessibilityLabel={rs.isRecording ? "Stop and log voice note" : "Log by voice"}
      >
        {busy ? (
          <ActivityIndicator color={colors.primaryDeep} />
        ) : (
          <>
            <Ionicons name={rs.isRecording ? "stop-circle" : "mic-outline"} size={18} color={colors.primaryDeep} />
            <Text style={styles.label}>{rs.isRecording ? `Stop & log · ${Math.max(0, VOICE_NOTE_MAX_SECONDS - secs)}s` : "Log by voice"}</Text>
          </>
        )}
      </TouchableOpacity>
      {last ? (
        <View style={styles.result} testID="voice-log-result">
          <Text style={styles.resultText}>
            {`“${last.transcript}” → ${last.added_symptoms.length ? last.added_symptoms.join(", ") : "no new symptoms"}`}
          </Text>
          <TouchableOpacity testID="voice-log-ask-solis" onPress={askSolis} style={styles.ask}>
            <Text style={styles.label}>Ask Solis about this</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 16, gap: 8 },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  btnRec: { backgroundColor: colors.surfaceAlt },
  label: { color: colors.primaryDeep, fontWeight: "700", fontSize: 14 },
  result: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, gap: 8, borderWidth: 1, borderColor: colors.border },
  resultText: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },
  ask: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
});
