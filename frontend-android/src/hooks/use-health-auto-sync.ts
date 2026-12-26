/**
 * useHealthAutoSync — silent automatic HealthKit / Health Connect sync.
 *
 * Bug 2: the Connect-wearable buttons (Today / Profile / Settings) only sync on
 * an explicit tap, so the backend goes stale between visits. This hook keeps it
 * fresh with zero user interaction: on foreground-resume when stale (>15 min),
 * and on a 30-minute foreground interval.
 *
 * CRASH HISTORY — read this before changing how the first sync is triggered.
 * This hook used to run its first sync synchronously on mount from
 * app/(tabs)/_layout.tsx. The tabs layout is the first screen after the splash,
 * so HealthKit was being called during app startup. The Nitro / Objective-C
 * health layer can fault in ways a JS try/catch CANNOT catch (C++ exceptions
 * crossing JSI, ObjC NSException), so any health problem became a hard crash
 * right after the launch screen. Two guards now make that impossible:
 *
 *   1. PROVEN-NATIVE GATE — auto-sync refuses to run until a *user-initiated*
 *      sync has completed once on this install (`isHealthNativeProven()`). So
 *      the first-ever call into the health layer is always a deliberate tap
 *      with the UI already up. On a build where the native layer is broken,
 *      auto-sync can never reach it at all.
 *   2. BOOT DEFERRAL — even once proven, the first sync waits for interactions
 *      to settle plus BOOT_DEFER_MS, so it never lands inside the launch /
 *      first-render window.
 *
 * Failures are console-only and NEVER surface an Alert.
 */
import { useEffect, useRef } from "react";
import { AppState, InteractionManager } from "react-native";

import { api } from "@/src/lib/api";
import { emitHealthDataChanged } from "@/src/lib/health-events";
import {
  auditHealthAuthCrash,
  backfillHealthHistory,
  isHistoryBackfilled,
  getHealthAvailability,
  getLastSyncAt,
  hasUserConsentedToHealthKit,
  isHealthNativeProven,
  markSynced,
  pullDailyBiometrics,
} from "@/src/lib/health";
import { recordWearableCheck } from "@/src/lib/wearable-detect";

// Foreground trigger only re-syncs when the last sync is at least this old.
const STALE_AFTER_MS = 15 * 60 * 1000; // 15 minutes
// Periodic foreground re-sync cadence.
const INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
// Hard debounce floor — never run two syncs closer together than this,
// regardless of trigger. Guards against rapid foreground/background flicks.
const DEBOUNCE_MS = 60 * 1000; // 1 minute
// How long after interactions settle before the FIRST sync may run. Keeps the
// health layer off the launch / first-render path. See CRASH HISTORY above.
const BOOT_DEFER_MS = 4 * 1000; // 4 seconds
// SELF-PROVE WINDOW -- how long the app must have been up and interactive
// before auto-sync is allowed to make the FIRST-EVER native health call on
// this install (i.e. without a prior user-initiated sync to prove it).
//
// Why this exists: the proven-native gate alone made "no data" permanent. A
// fresh install (or a delete-and-reinstall, which is exactly what testers are
// told to do) starts unproven, so auto-sync refused to run and nothing was
// ever ingested unless the user happened to tap Connect/Sync -- which is why
// biometrics stopped arriving after the last build and the summary went blank.
// Waiting this long is still far outside the launch / first-render window the
// crash lived in: the UI is up, idle and interactive by then.
const SELF_PROVE_AFTER_MS = 20 * 1000; // 20 seconds

export function useHealthAutoSync(): void {
  // In-flight guard (prevents overlap) + last-attempt stamp (debounce).
  const runningRef = useRef(false);
  const lastRunRef = useRef(0);

  useEffect(() => {
    let stopped = false;
    // Did a previous Apple Health authorization attempt take the app down?
    // Runs before anything here can touch the health layer.
    void auditHealthAuthCrash();
    let bootTimer: ReturnType<typeof setTimeout> | null = null;
    let selfProveTimer: ReturnType<typeof setTimeout> | null = null;
    const mountedAt = Date.now();

    // ignoreStale=true skips the 15-min freshness gate (used by the periodic
    // interval, which should sync on cadence regardless of recency). The
    // debounce, in-flight, proven-native and availability guards ALWAYS apply.
    const runSilentSync = async (opts?: { ignoreStale?: boolean; allowUnproven?: boolean }) => {
      if (stopped) return;
      const now = Date.now();
      if (runningRef.current) return;
      if (now - lastRunRef.current < DEBOUNCE_MS) return;

      // Claim the slot BEFORE any await so concurrent triggers can't overlap.
      // A rejected attempt still consumes the debounce window on purpose.
      runningRef.current = true;
      lastRunRef.current = now;
      try {
        // Guard 0 — no background reads until she has tapped Connect / Sync.
        // Skipping or dismissing the wearable prompt never sets this.
        if (!(await hasUserConsentedToHealthKit())) return;
        // Guard 1 — never be the first code to touch the native health layer
        // *during startup*. Once the app has been up and interactive for
        // SELF_PROVE_AFTER_MS the caller passes allowUnproven, which lets a
        // never-tapped install bootstrap itself instead of never syncing.
        if (!opts?.allowUnproven && !(await isHealthNativeProven())) return;
        // Skip silently when no native module is wired (Expo Go / web).
        if (!getHealthAvailability().available) return;

        if (!opts?.ignoreStale) {
          const last = await getLastSyncAt();
          if (last && now - last.getTime() < STALE_AFTER_MS) return;
        }
        // Deliberately NOT requesting authorization here. That native call is
        // what crashed build 115 (see the crash guard in src/lib/health.ts) and
        // it must only ever run from a user tap. Reads do not need it: an
        // unauthorized HealthKit query simply returns no samples, so a user who
        // has never connected gets an empty pull and the Connect CTA, while a
        // user who granted once keeps syncing silently.
        const rows = await pullDailyBiometrics(14);
        if (!rows) return; // unwired environment — nothing to send
        // Wearable check rides on this read -- no extra native call, and
        // already deferred off the launch path. See src/lib/wearable-detect.ts.
        await recordWearableCheck(rows).catch(() => undefined);
        if (rows.length > 0) {
          await api.healthSync(rows);
          emitHealthDataChanged();
        }
        // Record the timestamp even on an empty pull so we don't retry on
        // every foreground; the 15-min gate then paces subsequent attempts.
        await markSynced(new Date());
        // One-time import of older history (up to 5 years) once a live
        // sync has proved the native layer and returned data.
        if (rows.length > 0 && !(await isHistoryBackfilled())) {
          await backfillHealthHistory((chunk) => api.healthSync(chunk));
        }
      } catch (e) {
        // Silent by contract — console only, never an Alert.
        console.warn("[useHealthAutoSync] silent sync failed:", e);
      } finally {
        runningRef.current = false;
      }
    };

    // 1. Foreground trigger — only syncs when stale (>15 min).
    const sub = AppState.addEventListener("change", (next) => {
      if (stopped || next !== "active") return;
      void runSilentSync({
        allowUnproven: Date.now() - mountedAt >= SELF_PROVE_AFTER_MS,
      });
    });

    // 2. Guard 2 — first sync deferred until interactions settle, then a
    //    further BOOT_DEFER_MS. Never runs during launch / first render.
    const interaction = InteractionManager.runAfterInteractions(() => {
      if (stopped) return;
      bootTimer = setTimeout(() => {
        if (stopped) return;
        void runSilentSync();
      }, BOOT_DEFER_MS);
      // Second, later attempt for installs that have never proven the native
      // layer via a tap. Deliberately a separate, longer timer so the proven
      // path still syncs promptly at BOOT_DEFER_MS.
      selfProveTimer = setTimeout(() => {
        if (stopped) return;
        if (AppState.currentState !== "active") return;
        void runSilentSync({ allowUnproven: true });
      }, SELF_PROVE_AFTER_MS);
    });

    // 3. Periodic foreground interval — force a sync every 30 min while active.
    const timer = setInterval(() => {
      if (stopped) return;
      if (AppState.currentState !== "active") return;
      void runSilentSync({ ignoreStale: true, allowUnproven: true });
    }, INTERVAL_MS);

    return () => {
      stopped = true;
      sub.remove();
      interaction.cancel();
      if (bootTimer) clearTimeout(bootTimer);
      if (selfProveTimer) clearTimeout(selfProveTimer);
      clearInterval(timer);
    };
  }, []);
}
