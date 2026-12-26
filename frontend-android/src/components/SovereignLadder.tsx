// Phase 2C · Batch 6 — Sovereign Ladder frame, gating hooks + paywall polish.
//
// Wraps the Solis chat surface. Free-tier users see:
//   * Phase 1 (0-10 min) and Phase 2 (11-30 min): no chrome at all -- no
//     countdown, no frame, no upgrade interrupt. The phases still differ
//     server-side (Phase 1 grants 30-day historical context), they simply
//     no longer announce themselves.
//   * Phase 3 (30 min+): silent-vault. Solis's voice is paused; typed
//     questions are banked and answered when the allowance reopens, with an
//     upgrade CTA. Microphone stays fully live so voice/manual logging
//     continue to feed the user's local pool for next month.
// Companion / Resonance / Sovereign tiers → frame renders nothing (unlimited).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/src/lib/i18n";
import { AppState, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { colors, radius } from "@/src/theme";
import { req } from "@/src/lib/api";
import { onTtsPlayback } from "@/src/lib/tts-metering";
import { onPlanChanged } from "@/src/lib/plan-events";

export type LadderPhase = "premium_synthesis" | "free_conversation" | "silent_vault" | "unlimited";

export type LadderStatus = {
  tier: string;
  phase: LadderPhase;
  seconds_used: number;
  seconds_remaining: number | null;
  phase_end_seconds: number | null;
  interrupt_interval: number | null;
  silent_vault: boolean;
  allow_historical: boolean;
  allow_voice_output: boolean;
  /** Questions banked during Silent Vault that are still awaiting an answer. */
  queued_queries?: number;
};

export type LadderGates = {
  /** True in Phase 3 — Solis cannot answer yet; questions are banked instead. */
  silentVault: boolean;
  /**
   * Whether the user may type. ALWAYS true: Silent Vault used to disable the
   * input, which threw away the questions the user wanted to ask. They are now
   * stored and answered as soon as the ladder reopens, so taking the keyboard
   * away would only hide a feature that works.
   */
  textEnabled: boolean;
  /** Questions banked during Silent Vault still awaiting an answer. */
  queuedQueries: number;
  /** Always true — mic input never gets gated (offline vault still needs it). */
  micEnabled: boolean;
  /** Suppresses TTS + assistant LLM output when false. */
  voiceOutputEnabled: boolean;
  /** Current phase for downstream UI hints. */
  phase: LadderPhase;
};

interface Ctx {
  status: LadderStatus | null;
  gates: LadderGates;
  refresh: () => Promise<void>;
}

const DEFAULT_GATES: LadderGates = {
  silentVault: false,
  textEnabled: true,
  queuedQueries: 0,
  micEnabled: true,
  voiceOutputEnabled: true,
  phase: "unlimited",
};

const LadderCtx = createContext<Ctx>({
  status: null,
  gates: DEFAULT_GATES,
  refresh: async () => {},
});

export function useLadder() {
  return useContext(LadderCtx);
}

function statusToGates(status: LadderStatus | null): LadderGates {
  if (!status) return DEFAULT_GATES;
  const silent = status.phase === "silent_vault" || !!status.silent_vault;
  return {
    silentVault: silent,
    // Typing stays live in Silent Vault — the question is banked and answered
    // when the allowance resets or the user upgrades. Only the VOICE is gated.
    textEnabled: true,
    queuedQueries: status.queued_queries ?? 0,
    micEnabled: true,
    voiceOutputEnabled: status.allow_voice_output !== false && !silent,
    phase: status.phase,
  };
}

export function SovereignLadderProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<LadderStatus | null>(null);
  // Phase-Final — the conversation timer no longer counts wall-clock time.
  // It advances ONLY when Solis actually speaks (real TTS playback duration
  // reported by `tts-metering`). Idle screens, waiting on the user, or
  // background time never burn the free-tier budget.
  //
  // Pending speech duration is accumulated locally in milliseconds and
  // flushed to `/sovereign-ladder/ping` in two ways:
  //   1. Immediately once the accumulator crosses `PING_FLUSH_MS`
  //      (long-form Solis replies push the counter quickly).
  //   2. On a 60s timer, which costs nothing while Solis is silent.
  // Status itself is re-read on return to the app and every STATUS_EVERY_MS.
  const pendingMsRef = useRef<number>(0);
  const flushingRef = useRef<boolean>(false);
  const PING_FLUSH_MS = 5000; // 5s of speech → send an update
  const lastRefreshRef = useRef<number>(0);
  // Speech pings already return the new status, so silence only needs a rare
  // check (allowance reset). A request every minute kept the phone's radio awake.
  const STATUS_EVERY_MS = 10 * 60 * 1000;

  const refresh = useCallback(async () => {
    lastRefreshRef.current = Date.now();
    try {
      const s = await req<LadderStatus>("/sovereign-ladder/status");
      setStatus(s);
    } catch {
      /* swallow — offline path is silent by design */
    }
  }, []);

  const flushPing = useCallback(async () => {
    if (flushingRef.current) return;
    const ms = pendingMsRef.current;
    if (ms < 1000) return; // <1s of speech — nothing meaningful to report
    flushingRef.current = true;
    pendingMsRef.current = ms % 1000; // keep fractional millis for next flush
    const seconds = Math.floor(ms / 1000);
    try {
      const s = await req<LadderStatus>("/sovereign-ladder/ping", {
        method: "POST",
        body: JSON.stringify({ seconds }),
      });
      setStatus(s);
    } catch {
      // On network failure, roll the seconds back into the accumulator so
      // we don't silently lose the user's spoken time.
      pendingMsRef.current += seconds * 1000;
    } finally {
      flushingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();

    // Subscribe to real TTS playback events — this is the ONLY source of
    // counter advancement. If Solis never speaks, the counter never moves.
    const unsub = onTtsPlayback((durationMs) => {
      pendingMsRef.current += durationMs;
      if (pendingMsRef.current >= PING_FLUSH_MS) {
        void flushPing();
      }
    });

    // Flushes small pending speech that hasn't crossed the 5s threshold, and
    // re-reads the status when it is old. Nothing runs in the background.
    const tick = () => {
      if (AppState.currentState !== "active") return;
      void flushPing();
      if (Date.now() - lastRefreshRef.current >= STATUS_EVERY_MS) void refresh();
    };
    const heartbeat = setInterval(tick, 60000);
    const appSub = AppState.addEventListener("change", (s) => {
      if (s === "active" && Date.now() - lastRefreshRef.current >= 60000) void refresh();
    });

    // A verified purchase / restore refreshes Solis's gates straight away.
    const unsubPlan = onPlanChanged(() => {
      void refresh();
    });

    return () => {
      unsub();
      unsubPlan();
      clearInterval(heartbeat);
      appSub.remove();
    };
  }, [flushPing, refresh]);

  const gates = useMemo(() => statusToGates(status), [status]);
  const value = useMemo<Ctx>(() => ({ status, gates, refresh }), [status, gates, refresh]);

  return <LadderCtx.Provider value={value}>{children}</LadderCtx.Provider>;
}

export function SovereignLadderFrame({ children }: { children: React.ReactNode }) {
  const t = useT();
  const { status } = useLadder();

  if (!status || status.phase === "unlimited") return <>{children}</>;

  // Phases 1 and 2 render with no chrome at all. The gold "PREMIUM SYNTHESIS
  // · mm:ss" badge (0-10 min), the "FREE CONVERSATION · mm:ss left" strip
  // (11-30 min) and the upgrade interrupt that fired every 72 seconds of
  // speech in Phase 2 were all removed at the owner's request: the free
  // half-hour should read as a conversation, not as a countdown towards a
  // paywall. The only upgrade prompt left is the Silent Vault CTA below,
  // shown once the free minutes are actually used up.
  if (status.phase === "premium_synthesis" || status.phase === "free_conversation") {
    return (
      <View style={styles.premiumChild} testID={`ladder-phase-${status.phase}`}>
        {children}
      </View>
    );
  }

  // silent_vault
  return (
    <View style={styles.silentWrap} testID="ladder-phase-silent_vault">
      <View style={styles.silentBadge}>
        <Ionicons name="moon-outline" size={12} color={colors.textPrimary} />
        <Text style={styles.silentBadgeText}>{t("ladder.silentVault")}</Text>
      </View>
      <View style={styles.silentChild}>{children}</View>
      <TouchableOpacity
        testID="ladder-upgrade-cta"
        style={styles.upgradeCta}
        onPress={() => router.push("/settings")}
        accessibilityRole="button"
      >
        <Ionicons name="lock-open-outline" size={14} color={colors.bg} />
        <Text style={styles.upgradeLabel}>{t("ladder.unlockFull")}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  premiumWrap: {
    flex: 1,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  premiumBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: "flex-start",
    borderBottomRightRadius: radius.sm,
  },
  premiumBadgeText: { color: colors.bg, fontSize: 10, fontWeight: "800", letterSpacing: 1.6 },
  premiumChild: { flex: 1 },

  silentWrap: { flex: 1 },
  silentBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: colors.surfaceAlt,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  silentBadgeText: { color: colors.textPrimary, fontSize: 10, fontWeight: "700", letterSpacing: 1.4 },
  silentChild: { flex: 1 },
  upgradeCta: {
    padding: 14,
    backgroundColor: colors.primary,
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
  },
  upgradeLabel: { color: colors.bg, fontSize: 13, fontWeight: "700" },
});
