import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";

import { colors, radius } from "@/src/theme";
import { api, VaultProtocol } from "@/src/lib/api";

/**
 * Interactive sequence player for Solis Vault Somatic Support Protocols.
 *
 * - Reads the protocol id from the route (`/vault/protocol/[id]`).
 * - Walks the user through each step with a circular countdown timer.
 * - Posts `launched` telemetry on mount and `completed` / `abandoned`
 *   on exit so the AI conversation memory can track recovery pace.
 */
export default function ProtocolPlayer() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [protocol, setProtocol] = useState<VaultProtocol | null>(null);
  const [loading, setLoading] = useState(true);
  const [stepIdx, setStepIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const launchedRef = useRef(false);
  const completedRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // -------- load -----------------------------------------------------------
  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!id) return;
      try {
        const p = await api.vaultProtocolGet(String(id));
        if (!mounted) return;
        setProtocol(p);
        setSecondsLeft(p.steps[0]?.duration ?? 0);
      } catch (e) {
        Alert.alert("Could not load protocol", String(e));
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [id]);

  // -------- launched telemetry --------------------------------------------
  useEffect(() => {
    if (!protocol || launchedRef.current) return;
    launchedRef.current = true;
    void api.vaultProtocolLog(protocol.id, "launched").catch(() => {});
  }, [protocol]);

  // -------- abandoned-on-unmount safety net -------------------------------
  useEffect(() => {
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (protocol && launchedRef.current && !completedRef.current) {
        void api.vaultProtocolLog(protocol.id, "abandoned").catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [protocol]);

  // -------- timer ticking --------------------------------------------------
  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (!running) return;
    intervalRef.current = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          if (intervalRef.current) clearInterval(intervalRef.current);
          intervalRef.current = null;
          // Step finished → advance.
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          setRunning(false);
          setTimeout(() => advance(), 0);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const advance = useCallback(() => {
    if (!protocol) return;
    if (stepIdx + 1 >= protocol.steps.length) {
      // Last step finished.
      setFinished(true);
      if (!completedRef.current) {
        completedRef.current = true;
        void api.vaultProtocolLog(protocol.id, "completed").catch(() => {});
      }
      return;
    }
    const next = stepIdx + 1;
    setStepIdx(next);
    setSecondsLeft(protocol.steps[next].duration);
  }, [protocol, stepIdx]);

  const start = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setRunning(true);
  };
  const pause = () => setRunning(false);

  const skipStep = () => {
    if (!protocol) return;
    setRunning(false);
    advance();
  };

  const restart = () => {
    if (!protocol) return;
    completedRef.current = false;
    setFinished(false);
    setStepIdx(0);
    setSecondsLeft(protocol.steps[0]?.duration ?? 0);
    setRunning(false);
  };

  const exit = () => {
    router.back();
  };

  // -------- loading state --------------------------------------------------
  if (loading || !protocol) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  // -------- finished state -------------------------------------------------
  if (finished) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={[styles.headerRow, { paddingTop: insets.top + 4 }]}>
          <TouchableOpacity testID="protocol-close" onPress={exit} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        <View style={styles.finishedWrap}>
          <View style={styles.finishedOrb}>
            <Ionicons name="checkmark" size={36} color={colors.bg} />
          </View>
          <Text style={styles.finishedTitle}>You did it.</Text>
          <Text style={styles.finishedBody}>
            All {protocol.steps.length} phases of the {protocol.title} are complete. Take a moment to
            notice how your inner ear feels. If symptoms persist, please consult a qualified medical professional. You may consider repeating the sequence within 8 hours.
          </Text>
          <View style={styles.finishedActions}>
            <TouchableOpacity testID="protocol-restart" onPress={restart} style={styles.outlineBtn}>
              <Ionicons name="refresh" size={16} color={colors.primaryDeep} />
              <Text style={styles.outlineBtnText}>Run again</Text>
            </TouchableOpacity>
            <TouchableOpacity testID="protocol-done" onPress={exit} style={styles.cta}>
              <Text style={styles.ctaText}>Return to Vault</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.bg} />
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // -------- in-progress / idle --------------------------------------------
  const step = protocol.steps[stepIdx];
  const progress = (stepIdx + (step.duration === 0 ? 1 : (step.duration - secondsLeft) / step.duration)) / protocol.steps.length;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.headerRow, { paddingTop: insets.top + 4 }]}>
        <TouchableOpacity testID="protocol-close" onPress={exit} style={styles.closeBtn} accessibilityLabel="Close protocol">
          <Ionicons name="close" size={22} color={colors.textMuted} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>{protocol.title}</Text>
          <Text style={styles.headerSubtitle}>{protocol.subtitle}</Text>
        </View>
        <View style={styles.closeBtn} />
      </View>

      {/* progress bar */}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, progress * 100))}%` }]} />
      </View>

      <ScrollView contentContainerStyle={styles.bodyScroll}>
        <Text style={styles.stepCounter} testID="protocol-step-counter">
          PHASE {stepIdx + 1} / {protocol.steps.length}
        </Text>
        <Text style={styles.stepTitle} testID="protocol-step-title">{step.title}</Text>
        <Text style={styles.stepBody}>{step.body}</Text>

        {/* timer module */}
        <View style={styles.timerRing} testID="protocol-timer">
          <Text style={styles.timerValue}>{secondsLeft}s</Text>
          <Text style={styles.timerLabel}>{running ? "hold" : "ready"}</Text>
        </View>

        <View style={styles.controlsRow}>
          {running ? (
            <TouchableOpacity testID="protocol-pause" onPress={pause} style={styles.cta}>
              <Ionicons name="pause" size={16} color={colors.bg} />
              <Text style={styles.ctaText}>Pause</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              testID="protocol-start"
              onPress={start}
              style={styles.cta}
              disabled={secondsLeft <= 0}
            >
              <Ionicons name="play" size={16} color={colors.bg} />
              <Text style={styles.ctaText}>
                {secondsLeft <= 0 ? "Phase complete" : stepIdx === 0 ? "Begin phase" : "Resume"}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity testID="protocol-skip" onPress={skipStep} style={styles.outlineBtn}>
            <Text style={styles.outlineBtnText}>
              {stepIdx + 1 < protocol.steps.length ? "Skip phase" : "Finish"}
            </Text>
            <Ionicons name="arrow-forward" size={14} color={colors.primaryDeep} />
          </TouchableOpacity>
        </View>

        <Text style={styles.disclaimer} testID="protocol-disclaimer">
          Solis provides peer-level baseline validation and lifestyle data logging, not clinical
          medical advice or diagnostics. If symptoms intensify or persist, please contact your
          health professional.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "600", letterSpacing: 0.4 },
  headerSubtitle: { color: colors.textFaint, fontSize: 10.5, letterSpacing: 1, textTransform: "uppercase", marginTop: 2 },
  closeBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  progressTrack: { height: 3, backgroundColor: colors.border, marginHorizontal: 18, borderRadius: 999 },
  progressFill: { height: 3, backgroundColor: colors.primary, borderRadius: 999 },
  bodyScroll: { paddingHorizontal: 22, paddingTop: 26, paddingBottom: 40, alignItems: "stretch" },
  stepCounter: {
    color: colors.primaryDeep,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  stepTitle: { color: colors.textPrimary, fontSize: 24, fontWeight: "300", letterSpacing: 0.4, marginBottom: 10 },
  stepBody: { color: colors.textMuted, fontSize: 15, lineHeight: 22 },
  timerRing: {
    alignSelf: "center",
    marginTop: 28,
    marginBottom: 28,
    width: 168,
    height: 168,
    borderRadius: 999,
    borderWidth: 3,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceWarm,
  },
  timerValue: { color: colors.textPrimary, fontSize: 44, fontWeight: "200", letterSpacing: 1.2 },
  timerLabel: { color: colors.primaryDeep, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", marginTop: 4 },
  controlsRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 12, marginBottom: 26 },
  cta: {
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radius.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ctaText: { color: colors.bg, fontWeight: "600", fontSize: 14, letterSpacing: 0.3 },
  outlineBtn: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.surface,
  },
  outlineBtnText: { color: colors.primaryDeep, fontSize: 13, fontWeight: "500" },
  disclaimer: {
    color: colors.textFaint,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    fontStyle: "italic",
    marginTop: 4,
  },
  // Finished
  finishedWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 30 },
  finishedOrb: {
    width: 84,
    height: 84,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  finishedTitle: { color: colors.textPrimary, fontSize: 28, fontWeight: "300", letterSpacing: 0.5, marginBottom: 12 },
  finishedBody: { color: colors.textMuted, fontSize: 15, lineHeight: 23, textAlign: "center", marginBottom: 30 },
  finishedActions: { flexDirection: "row", gap: 12, justifyContent: "center" },
});
