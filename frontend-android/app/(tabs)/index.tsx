import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius, softShadow } from "@/src/theme";
import { api, ActivityDay, CycleSummary, Biometric, LogEntry, Profile, isAccountIdUnavailable } from "@/src/lib/api";
import RingCalendar, { ringPhaseForDay, RING_PHASE_TITLES } from "@/src/components/RingCalendar";
import { FirstSyncModal } from "@/src/components/FirstSyncModal";
import { NoWearableNotice } from "@/src/components/NoWearableNotice";
import BiometricCard from "@/src/components/BiometricCard";
import CitationChips from "@/src/components/CitationChips";
import MedicalContextChips from "@/src/components/MedicalContextChips";
import SpeakerButton from "@/src/components/SpeakerButton";
import MoonTimelineStrip from "@/src/components/MoonTimelineStrip";
import MoonGlyph from "@/src/components/MoonGlyph";
import { moonPhaseName } from "@/src/lib/moon";
import { emitHealthDataChanged, onHealthDataChanged } from "@/src/lib/health-events";
import { openWearableSettings } from "@/src/lib/wearable-deeplink";
import { requestHealthPermissions, pullDailyBiometrics, markSynced, hasUserConsentedToHealthKit } from "@/src/lib/health";
import { getWearableStatus, onWearableStatusChanged, recordWearableCheck } from "@/src/lib/wearable-detect";
import { useSunBattery } from "@/src/hooks/use-sun-battery";
import { preloadVault } from "@/src/lib/vault";
import { useT } from "@/src/lib/i18n";

import { reportHealthSync } from "@/src/lib/health-sync-alert";
import { ConsultChartButton, buildChartPrompt } from "@/src/components/ConsultChartButton";
function todayISO() {
  // Local-date helper (mirrors onboarding.tsx / ProfileDateField.tsx) —
  // avoids the UTC drift from `toISOString().slice(0, 10)` which would flip
  // the calendar day for users in negative UTC offsets past midnight local
  // time. Emits `YYYY-MM-DD` in the device's local timezone.
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtDate(iso: string) {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

export default function Today() {
  const t = useT();
  const router = useRouter();
  const [summary, setSummary] = useState<CycleSummary | null>(null);
  const [bios, setBios] = useState<Biometric[]>([]);
  // Daily steps (phone-measured; no wearable needed).
  const [activity, setActivity] = useState<ActivityDay[]>([]);
  // Last sync found no wearable-only readings (see src/lib/wearable-detect.ts).
  const [noWearable, setNoWearable] = useState(false);
  useEffect(() => {
    let alive = true;
    getWearableStatus()
      .then((s) => { if (alive) setNoWearable(!!s && !s.hasWearable); })
      .catch(() => undefined);
    const off = onWearableStatusChanged((s) => setNoWearable(!s.hasWearable));
    return () => {
      alive = false;
      off();
    };
  }, []);
  const [todayLog, setTodayLog] = useState<LogEntry | null>(null);
  // Sprint 1 Punch-list — load the user profile so we can hard-gate
  // biometric tile rendering on `profile.biometrics_linked === true`.
  // This is the durable signal that the user actively connected a
  // wearable — stale biometric rows (e.g. from previous QA runs) no
  // longer leak fabricated numbers into the dashboard.
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Sprint 10 — recent log window for the horizontal timeline strip
  // (used for flow-day soft-gold overlay) AND the Daily Summary modal
  // body (mood/energy/pain/notes lookup). 60-day window is plenty.
  const [recentLogs, setRecentLogs] = useState<LogEntry[]>([]);
  // Sprint 10 — Daily Summary modal: holds the ISO date currently being
  // inspected, or null when the modal is closed.
  const [openDayISO, setOpenDayISO] = useState<string | null>(null);
  // The wearable prompt waits for the first-sync notice so two modals never stack.
  // When the stored account id cannot be read, every request fails. Without
  // this the screen sat on its spinner for ever -- `summary` stayed null, so
  // the loading branch never released and the user saw an empty app with no
  // explanation and nothing to press.
  const [loadFailed, setLoadFailed] = useState(false);
  // Apple Health / Health Connect already switched on in Solis: the
  // "Connect wearable" card must not show again.
  const [healthOn, setHealthOn] = useState(false);
  // The no-wearable notice waits for the one-time first-sync notice, so two
  // modals never stack.
  const [firstSyncDone, setFirstSyncDone] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void hasUserConsentedToHealthKit().then(setHealthOn).catch(() => setHealthOn(false));
    }, []),
  );

  // Phase 14b — silent Sun Battery foreground logger.  No visible
  // countdown / progress bar (by spec) -- we only surface the universal
  // "100% charged" notification at the moment it transitions.
  const sun = useSunBattery();
  const [sunToastVisible, setSunToastVisible] = useState(false);
  useEffect(() => {
    if (sun.just_charged && sun.notification) {
      setSunToastVisible(true);
      const t = setTimeout(() => setSunToastVisible(false), 7000);
      return () => clearTimeout(t);
    }
  }, [sun.just_charged, sun.notification]);

  const load = useCallback(async () => {
    const [s, b, l, p, rl, act] = await Promise.all([
      api.cycleSummary(),
      api.getBiometrics(60),
      api.getLog(todayISO()),
      api.getProfile(),
      // Sprint 10 — 60-day log window for the timeline strip + daily-summary modal.
      api.listLogs(60).catch(() => [] as LogEntry[]),
      // Optional: an older backend without /activity must not break Today.
      api.getActivity(7).catch(() => [] as ActivityDay[]),
    ]);
    setSummary(s);
    setBios(b);
    setActivity(act);
    setTodayLog(l);
    setProfile(p);
    setRecentLogs(rl);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setLoadFailed(false);
        await load();
      } catch (e) {
        // An unreadable account id is the recoverable case this screen has to
        // handle; anything else lands here too rather than rejecting silently.
        if (!isAccountIdUnavailable(e)) {
          console.warn("[today] load failed:", e);
        }
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    })();
    // Warm the Vault corpus in the background. This screen renders the
    // "SHOW ME THE SCIENCE" citations, and tapping one used to navigate to the
    // Vault tab and only THEN fetch the corpus -- so the article (and its
    // summary) appeared after a wait. With the cache warm it opens instantly.
    void preloadVault();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load()
        .then(() => setLoadFailed(false))
        .catch(() => setLoadFailed(true));
    }, [load])
  );

  // New wearable data synced in the background: re-read straight away.
  useEffect(
    () =>
      onHealthDataChanged(() => {
        load().catch(() => { /* keep what is on screen */ });
      }),
    [load],
  );

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  if (!loading && !summary && loadFailed) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center} testID="today-load-failed">
          <Ionicons name="cloud-offline-outline" size={28} color={colors.textMuted} />
          <Text style={styles.loadFailedText}>{t("today.unknownError")}</Text>
          <TouchableOpacity
            testID="today-load-retry"
            style={styles.loadRetryBtn}
            onPress={() => {
              setLoading(true);
              setLoadFailed(false);
              load()
                .catch(() => setLoadFailed(true))
                .finally(() => setLoading(false));
            }}
          >
            <Text style={styles.loadRetryText}>{t("common.retry")}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (loading || !summary) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  // Overnight biometrics are TODAY's row only (local calendar day, i.e.
  // date >= start of today). The newest row of the 60-day list used to be
  // shown even when it was days old, so a day with no Apple Health data
  // displayed an earlier night's numbers as if they were last night's.
  // Apple Health often files an overnight session under the evening it
  // started (yesterday's date), so last night = today's row, else
  // yesterday's. Anything older is never shown as last night.
  const today = todayISO();
  const yd = new Date(today + "T12:00:00");
  yd.setDate(yd.getDate() - 1);
  const yesterday = `${yd.getFullYear()}-${String(yd.getMonth() + 1).padStart(2, "0")}-${String(yd.getDate()).padStart(2, "0")}`;
  const hasReading = (b: Biometric) => !!(b.bbt || b.hrv || b.rhr || b.sleep_total);
  const rawBio =
    bios.find((b) => b.date === today && hasReading(b)) ??
    bios.find((b) => b.date === yesterday && hasReading(b)) ??
    null;
  // Biometric metrics are nullable (null = the device never reported that
  // metric; the backend no longer fills in constants). This screen already
  // treats 0 as "no data" in every guard below, so normalise once here
  // instead of sprinkling `?? 0` through the JSX.
  const bio = rawBio
    ? {
        ...rawBio,
        bbt: rawBio.bbt ?? 0,
        hrv: rawBio.hrv ?? 0,
        rhr: rawBio.rhr ?? 0,
        sleep_total: rawBio.sleep_total ?? 0,
        sleep_deep: rawBio.sleep_deep ?? 0,
        sleep_rem: rawBio.sleep_rem ?? 0,
        sleep_light: rawBio.sleep_light ?? 0,
        screen_time_pre_bed: rawBio.screen_time_pre_bed ?? 0,
      }
    : null;
  const maskCycleUI = !!summary.suppress_cycle_ui;
  const phaseColor = maskCycleUI ? colors.phases.baseline : summary.phase.color;
  // Sprint 8 — Awaiting Entry baseline. When the user skipped
  // last_period_start during onboarding, we DO NOT fabricate a Day-N
  // ring. The dashboard shows an empty-state card that points the
  // user back to t("today.logTodayShort") so they can anchor their own rhythm.
  const cycleUninitialized = !!summary.cycle_uninitialized;

  // Helpers to convert between ISO date and day-of-cycle.
  const isoToDayOfCycle = (iso: string): number | null => {
    if (!summary.day_of_cycle) return null;
    const todayDate = new Date(summary.today + "T12:00:00");
    const target = new Date(iso + "T12:00:00");
    const diff = Math.round((target.getTime() - todayDate.getTime()) / 86_400_000);
    const doc = ((summary.day_of_cycle - 1 + diff) % summary.cycle_length + summary.cycle_length) % summary.cycle_length + 1;
    return doc;
  };
  const dayOfCycleToIso = (doc: number): string => {
    if (!summary.day_of_cycle) return summary.today;
    const offset = doc - summary.day_of_cycle;
    const dt = new Date(summary.today + "T12:00:00");
    dt.setDate(dt.getDate() + offset);
    // Format from the LOCAL date parts. toISOString() converts to UTC first,
    // so every timezone east of UTC+12 got the previous calendar day back
    // and the sheet opened on the wrong date.
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    return `${yy}-${mm}-${dd}`;
  };
  // Sprint 1 Punch-list — biometric tiles render ONLY when the user has
  // explicitly linked a wearable AND we have a non-zero reading. This
  // closes the "stale seed numbers still visible at first login" gap by
  // anchoring on the durable `biometrics_linked` profile flag rather
  // than the presence of any database row (which can survive QA resets).
  const wearableLinked = !!profile?.biometrics_linked || healthOn;
  const stepsDay = (() => {
    const today = todayISO();
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
    const byDate = new Map(activity.map((a) => [a.date, a]));
    const hit = byDate.get(today) || byDate.get(yesterday);
    return hit && hit.steps > 0 ? hit : null;
  })();
  const hasBio = !!(
    wearableLinked &&
    bio &&
    (bio.bbt > 0 || bio.hrv > 0 || bio.rhr > 0 || bio.sleep_total > 0)
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl tintColor={colors.primary} refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.dateText} testID="today-date">{fmtDate(summary.today)}</Text>
            <Text style={styles.h1}>
              {cycleUninitialized
                ? t("today.awaitingEntry")
                : summary.life_stage === "menopause" || maskCycleUI
                  ? t("today.baseline")
                  : summary.phase.label}{" "}
              <Text style={{ color: phaseColor }}>•</Text>
            </Text>
          </View>
          {/* Sprint 10 — moon chip removed from the header; the live moon
              now lives inside the cycle ring core, and a tiny glyph for
              every visible day appears on the horizontal timeline below. */}
        </View>

        {/* Sprint 10 — horizontal swipeable moon-phase timeline strip.
            Tiny moon glyph per day; soft-gold radiant ring overlays the
            menstrual days inferred from the cycle anchor. Tapping any
            day opens the Daily Summary modal. */}
        {!cycleUninitialized && !maskCycleUI ? (
          <MoonTimelineStrip
            today={summary.today}
            cycleStart={profile?.last_period_start ?? null}
            cycleLength={summary.cycle_length}
            flowDays={recentLogs.map((l) => ({ date: l.date, flow: l.flow }))}
            onDayPress={(iso) => setOpenDayISO(iso)}
          />
        ) : null}

        {/* Sprint E — Adaptive medical context chips (renders only when active) */}
        <MedicalContextChips compact />

        {/* UV, pressure and pollen trends live on the Insights tab only. */}

        {/* Sprint 8 — Awaiting Entry empty state. Replaces the hero ring
            when the user skipped last_period_start during onboarding. */}
        {cycleUninitialized ? (
          <View
            style={[styles.phaseCard, { marginTop: 16, alignItems: "center" }]}
            testID="cycle-uninitialized-card"
          >
            <View style={styles.awaitingIcon}>
              <Ionicons name="calendar-outline" size={28} color={colors.primary} />
            </View>
            <Text style={[styles.briefingTitle, { marginTop: 12, marginBottom: 6 }]}>
              AWAITING ENTRY
            </Text>
            <Text style={[styles.phaseDesc, { textAlign: "center" }]}>{t("home.logLastPeriod")}</Text>
            <Text
              style={[styles.phaseDesc, { textAlign: "center", marginTop: 6, opacity: 0.75, fontSize: 13 }]}
            >{t("home.logHint")}</Text>
          </View>
        ) : !maskCycleUI ? (
          <View style={styles.ringWrap}>
            <RingCalendar
              size={300}
              dayOfCycle={summary.day_of_cycle}
              cycleLength={summary.cycle_length}
              ovulationDay={summary.ovulation_day}
              phaseColor={phaseColor}
              phaseLabel={summary.phase.label}
              lifeStage={summary.life_stage}
              moonPhase={summary.moon?.phase ?? null}
              onDayPress={(doc) => setOpenDayISO(dayOfCycleToIso(doc))}
            />
          </View>
        ) : (
          <View style={[styles.phaseCard, { marginTop: 16 }]} testID="longevity-card">
            <Text style={[styles.briefingTitle, { marginBottom: 8 }]}>{t("today.overline")}</Text>
            <Text style={styles.phaseDesc}>
              {summary.on_hrt
                ? `You're on ${summary.hrt_type ? `${summary.hrt_type} ` : ""}HRT — Solis is tracking medication response, sleep architecture, temperature regulation, and metabolic stability rather than a natural cycle.`
                : "Solis is tracking sleep, neurochemistry, and metabolic maintenance today — the foundations of longevity balance."}
            </Text>
            {bio ? (
              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <View style={[styles.bioGrid, { flex: 1, flexDirection: "column", gap: 8 }]}>
                  {bio.sleep_total > 0 ? (
                    <BiometricCard
                      testID="bio-sleep-lng"
                      label={t("today.sleep")}
                      value={bio.sleep_total.toFixed(1)}
                      unit="h"
                      icon="moon-outline"
                      hint={bio.sleep_deep > 0 ? `${bio.sleep_deep.toFixed(1)}h deep` : undefined}
                    />
                  ) : null}
                  {bio.rhr > 0 ? (
                    <BiometricCard
                      testID="bio-rhr-lng"
                      label={t("today.wakingHr")}
                      value={String(bio.rhr)}
                      unit="bpm"
                      icon="pulse-outline"
                      accent={colors.silver}
                      hint="vs baseline"
                    />
                  ) : null}
                  {bio.hrv > 0 ? (
                    <BiometricCard
                      testID="bio-hrv-lng"
                      label={t("today.hrvTrend")}
                      value={String(Math.round(bio.hrv))}
                      unit="ms"
                      icon="heart-outline"
                      accent={colors.terracotta}
                      hint="Recovery"
                    />
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>
        )}

        {/* Phase description — only when cycle UI is active AND backend
            actually returned a description (not an empty string).  Hidden
            in the Sprint 8 t("today.awaitingEntry") state — the empty-state card
            above already carries the prompt copy. */}
        {!maskCycleUI && !cycleUninitialized && summary.phase?.description && summary.phase.description.trim().length > 0 ? (
          <View style={styles.phaseCard} testID="phase-card">
            <Text style={styles.phaseDesc}>{summary.phase.description}</Text>
          </View>
        ) : null}

        {/* Daily briefing — only when Solis returned actual copy */}
        {summary.briefing && summary.briefing.trim().length > 0 ? (
          <View style={styles.briefingCard} testID="briefing-card">
            <View style={styles.briefingHead}>
              <View style={[styles.aiOrb, { backgroundColor: phaseColor }]} />
              <Text style={styles.briefingTitle}>{t("today.briefingTitle")}</Text>
              <View style={{ flex: 1 }} />
              <SpeakerButton testID="briefing-tts" text={summary.briefing} />
            </View>
            <Text style={styles.briefingText}>{summary.briefing}</Text>
            {summary.related_articles && summary.related_articles.length > 0 ? (
              <CitationChips testID="briefing-citations" articles={summary.related_articles} variant="compact" />
            ) : null}
          </View>
        ) : null}

        {/* CTA - log today */}
        <TouchableOpacity
          testID="log-today-cta"
          activeOpacity={0.85}
          onPress={() => router.push("/log")}
          style={styles.cta}
        >
          <Ionicons name={todayLog ? "checkmark-circle" : "add-circle-outline"} size={20} color={colors.bg} />
          <Text style={styles.ctaText}>
            {todayLog ? t("today.updateLog") : t("today.logToday")}
          </Text>
        </TouchableOpacity>

        {/* Biometrics — Sprint 1 Punch-list null-data hard-strip.
            Tiles render ONLY when (a) the user has explicitly linked a
            wearable (profile.biometrics_linked) AND (b) at least one
            metric has a real non-zero reading. Anything else falls back
            to the Connect-Wearable CTA so seed/stale rows never leak. */}
        {hasBio && bio ? (
          <>
            <Text style={styles.sectionTitle}>{t("today.overnightBiometrics")}</Text>
            {(bio.bbt > 0 || bio.hrv > 0) ? (
              <View style={styles.bioGrid}>
                {bio.bbt > 0 ? (
                  <BiometricCard
                    testID="bio-bbt"
                    label="BBT"
                    value={bio.bbt.toFixed(2)}
                    unit="°C"
                    icon="thermometer-outline"
                    hint={t("today.basalTemp")}
                  />
                ) : null}
                {bio.hrv > 0 ? (
                  <BiometricCard
                    testID="bio-hrv"
                    label="HRV"
                    value={Math.round(bio.hrv).toString()}
                    unit="ms"
                    icon="heart-outline"
                    accent={colors.terracotta}
                    hint="Recovery"
                  />
                ) : null}
              </View>
            ) : null}
            {(bio.rhr > 0 || bio.sleep_total > 0) ? (
              <View style={styles.bioGrid}>
                {bio.rhr > 0 ? (
                  <BiometricCard
                    testID="bio-rhr"
                    label={t("today.restingHr")}
                    value={bio.rhr.toString()}
                    unit="bpm"
                    icon="pulse-outline"
                    accent={colors.silver}
                    hint={t("today.belowBaseline")}
                  />
                ) : null}
                {bio.sleep_total > 0 ? (
                  <BiometricCard
                    testID="bio-sleep"
                    label={t("today.sleep")}
                    value={bio.sleep_total.toFixed(1)}
                    unit="h"
                    icon="moon-outline"
                    hint={
                      bio.sleep_deep > 0 || bio.sleep_rem > 0
                        ? `${bio.sleep_deep > 0 ? bio.sleep_deep.toFixed(1) + "h deep" : ""}${bio.sleep_deep > 0 && bio.sleep_rem > 0 ? " · " : ""}${bio.sleep_rem > 0 ? bio.sleep_rem.toFixed(1) + "h REM" : ""}`
                        : undefined
                    }
                  />
                ) : null}
              </View>
            ) : null}
            {(bio.hrv > 0 || bio.rhr > 0 || bio.sleep_total > 0 || bio.bbt > 0) ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                {bio.sleep_total > 0 ? (
                  <ConsultChartButton
                    testID="consult-bio-sleep"
                    label="Consult Solis on Sleep"
                    prompt={buildChartPrompt("Overnight Sleep", 1, [
                      { date: bio.date, display: `${bio.sleep_total.toFixed(1)} h` },
                    ], "From my Overnight Biometrics card on Today.", "card on Today")}
                  />
                ) : null}
                {bio.bbt > 0 ? (
                  <ConsultChartButton
                    testID="consult-bio-bbt"
                    label="Consult Solis on BBT"
                    prompt={buildChartPrompt("Basal Body Temperature", 1, [
                      { date: bio.date, display: `${bio.bbt.toFixed(2)} °C` },
                    ], "From my Overnight Biometrics card on Today.", "card on Today")}
                  />
                ) : null}
                {bio.hrv > 0 ? (
                  <ConsultChartButton
                    testID="consult-bio-hrv"
                    label="Consult Solis on HRV"
                    prompt={buildChartPrompt("Overnight HRV", 1, [
                      { date: bio.date, display: `${Math.round(bio.hrv)} ms` },
                    ], "From my Overnight Biometrics card on Today.", "card on Today")}
                  />
                ) : null}
                {bio.rhr > 0 ? (
                  <ConsultChartButton
                    testID="consult-bio-rhr"
                    label="Consult Solis on Resting HR"
                    prompt={buildChartPrompt("Overnight Resting Heart Rate", 1, [
                      { date: bio.date, display: `${bio.rhr} bpm` },
                    ], "From my Overnight Biometrics card on Today.", "card on Today")}
                  />
                ) : null}
              </View>
            ) : null}
          </>
        ) : wearableLinked ? (
          <View testID="bio-waiting">
            <Text style={styles.sectionTitle}>{t("today.overnightBiometrics")}</Text>
            <Text style={styles.bioConnectBody}>
              {noWearable
                ? t("today.noWearableOvernight", { store: Platform.OS === "android" ? "Health Connect" : "Apple Health" })
                : Platform.OS === "android"
                  ? "Health Connect is connected. Last night's readings will appear here once your watch or ring app has shared them with Health Connect."
                  : "Apple Health is connected. Last night's readings will appear here once your device has shared them."}
            </Text>
          </View>
        ) : (
          <View testID="bio-null-state">
            <Text style={styles.sectionTitle}>{t("today.overnightBiometrics")}</Text>
            <View style={styles.bioConnectCard} testID="bio-connect-cta">
              <View style={styles.bioConnectIconWrap}>
                <Ionicons name="watch-outline" size={22} color={colors.primaryDeep} />
              </View>
              <Text style={styles.bioConnectTitle}>{t("today.noSensorData")}</Text>
              <Text style={styles.bioConnectBody}>{t("home.wearableHint")}</Text>
              <TouchableOpacity
                testID="bio-connect-action"
                activeOpacity={0.85}
                onPress={() => {
                  // Bug 1 fix — actually request permissions, read HealthKit /
                  // Health Connect, push to the backend, record the sync, THEN
                  // open the OS Health app. Mirrors settings.tsx > runHealthSync.
                  void (async () => {
                    try {
                      const perm = await requestHealthPermissions();
                      if (!perm.granted) {
                        openWearableSettings().catch(() => {});
                        Alert.alert(
                          t("today.healthUnreachableTitle"),
                          perm.reason ||
                            t("today.healthUnreachableBody"),
                        );
                        return;
                      }
                      const rows = await pullDailyBiometrics(14);
                      // Was any of it from a wearable? (no extra native call)
                      if (rows) await recordWearableCheck(rows).catch(() => undefined);
                      if (!rows) {
                        openWearableSettings().catch(() => {});
                        Alert.alert(
                          t("today.nativeBuildRequired"),
                          Platform.OS === "android"
                            ? "Health Connect only works in the installed app from the Play Store or an APK build — not Expo Go or the web preview."
                            : "HealthKit / Health Connect only work on a published dev/prod build — not Expo Go or the web preview.",
                        );
                        return;
                      }
                      let inserted = 0;
                      let updated = 0;
                      if (rows.length > 0) {
                        const res = await api.healthSync(rows);
                        inserted = res.inserted;
                        updated = res.updated;
                        emitHealthDataChanged();
                      }
                      await markSynced(new Date());
                      openWearableSettings().catch(() => {});
                      reportHealthSync(t, { pulled: rows.length, inserted, updated });
                    } catch (e) {
                      Alert.alert(
                        t("today.syncFailed"),
                        e instanceof Error ? e.message : t("today.unknownError"),
                      );
                    }
                  })();
                }}
                style={styles.bioConnectBtn}
                accessibilityRole="button"
                accessibilityLabel={t("today.connectWearable")}
              >
                <Ionicons name="bluetooth-outline" size={14} color={colors.surface} />
                <Text style={styles.bioConnectBtnLabel}>{t("today.connectWearable")}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Steps — measured by the phone itself, so this shows with or
            without a wearable. Today's total, else yesterday's (the morning
            before the first walk would otherwise show nothing). */}
        {wearableLinked && stepsDay ? (
          <View style={styles.bioGrid} testID="steps-card-row">
            <BiometricCard
              testID="bio-steps"
              label={stepsDay.date === todayISO() ? t("today.stepsToday") : t("today.stepsYesterday")}
              value={stepsDay.steps.toLocaleString()}
              icon="footsteps-outline"
              hint={t("today.stepsHint")}
            />
          </View>
        ) : null}

        {/* Next period — masked when cycle UI is suppressed OR when we don't
            actually have a forecast date. */}
        {!maskCycleUI && !["menopause", "no_periods"].includes(summary.life_stage) && summary.next_period ? (
          <View style={styles.nextRow} testID="next-period">
            <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
            <Text style={styles.nextLabel}>{t("today.nextPeriod")}</Text>
            <Text style={styles.nextValue}>{fmtDate(summary.next_period)}</Text>
          </View>
        ) : null}
        {!maskCycleUI && summary.cycle_length_estimating && summary.cycle_baseline_note ? (
          <View style={styles.nextRow} testID="cycle-baseline-note">
            <Ionicons name="leaf-outline" size={16} color={colors.textMuted} />
            <Text style={[styles.nextLabel, { flex: 1 }]}>{summary.cycle_baseline_note}</Text>
          </View>
        ) : null}

        <View style={{ height: 100 }} />
      </ScrollView>
      {/* One-time first-sync notice. The "Connect your wearable" popup that
          used to follow it was removed at the owner's request: nothing about
          Health opens on its own; Connect lives in Settings and Profile. */}
      <FirstSyncModal userId={profile?.user_id} onDone={() => setFirstSyncDone(true)} />
      <NoWearableNotice enabled={firstSyncDone} />

      {/* Sprint 10 — Daily Summary modal. Opened by tapping either a ring
          position or any horizontal-timeline cell. Pure display layer:
          phase, day-of-cycle, moon, hydration / flow / mood / pain pulled
          from the matching DailyLog when one exists. */}
      <Modal
        transparent
        visible={openDayISO !== null}
        animationType="fade"
        onRequestClose={() => setOpenDayISO(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.daySummaryBackdrop}
          onPress={() => setOpenDayISO(null)}
          testID="day-summary-backdrop"
        >
          <TouchableOpacity activeOpacity={1} style={styles.daySummarySheet} onPress={() => { /* swallow */ }}>
            {(() => {
              if (!openDayISO) return null;
              const log = recentLogs.find((l) => l.date === openDayISO);
              const doc = isoToDayOfCycle(openDayISO);
              const phaseTitle =
                doc && !maskCycleUI && !cycleUninitialized
                  ? RING_PHASE_TITLES[ringPhaseForDay(doc, summary.ovulation_day ?? 14)]
                  : null;
              // The phase of the day being INSPECTED. This used to read
              // summary.moon -- today's phase -- so every date in the ring
              // was labelled with the same moon.
              const moonName = moonPhaseName(openDayISO);
              // That day's overnight readings, so two different days in the
              // ring actually show different numbers.
              const dayBio = bios.find((b) => b.date === openDayISO) ?? null;
              const bioRows: { label: string; value: string }[] = [];
              if (dayBio) {
                if (typeof dayBio.sleep_total === "number" && dayBio.sleep_total > 0) {
                  bioRows.push({ label: t("today.sleep"), value: `${dayBio.sleep_total.toFixed(1)} h` });
                }
                if (typeof dayBio.hrv === "number" && dayBio.hrv > 0) {
                  bioRows.push({ label: t("today.hrvTrend"), value: `${Math.round(dayBio.hrv)} ms` });
                }
                if (typeof dayBio.rhr === "number" && dayBio.rhr > 0) {
                  bioRows.push({ label: t("today.restingHr"), value: `${Math.round(dayBio.rhr)} bpm` });
                }
                if (typeof dayBio.bbt === "number" && dayBio.bbt > 0) {
                  bioRows.push({ label: t("today.basalTemp"), value: `${dayBio.bbt.toFixed(2)} °C` });
                }
              }
              const [yy, mm, dd] = openDayISO.split("-").map((p) => parseInt(p, 10));
              const heading = new Date(yy, (mm || 1) - 1, dd || 1)
                .toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
              const isFuture = openDayISO > summary.today;
              return (
                <>
                  <View style={styles.daySummaryHeader}>
                    <Text style={styles.daySummaryDate}>{heading}</Text>
                    <TouchableOpacity onPress={() => setOpenDayISO(null)} testID="day-summary-close">
                      <Ionicons name="close" size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <View style={{ alignItems: "center", marginTop: 4, marginBottom: 16 }}>
                    {moonName ? <MoonGlyph size={28} phase={moonName} /> : null}
                    {moonName ? <Text style={styles.daySummaryMoon}>{moonName.toUpperCase()}</Text> : null}
                  </View>
                  {phaseTitle ? (
                    <View style={styles.daySummaryRow} testID="day-summary-phase">
                      <Text style={styles.daySummaryLabel}>Cycle phase</Text>
                      <Text style={styles.daySummaryValue}>
                        <Text style={{ color: colors.phases[ringPhaseForDay(doc!, summary.ovulation_day ?? 14)] }}>● </Text>
                        {phaseTitle}
                      </Text>
                    </View>
                  ) : null}
                  {doc ? (
                    <View style={styles.daySummaryRow}>
                      <Text style={styles.daySummaryLabel}>{t("today.dayOfCycle")}</Text>
                      <Text style={styles.daySummaryValue}>Day {doc} of {summary.cycle_length}</Text>
                    </View>
                  ) : null}
                  {bioRows.map((r) => (
                    <View key={r.label} style={styles.daySummaryRow}>
                      <Text style={styles.daySummaryLabel}>{r.label}</Text>
                      <Text style={styles.daySummaryValue}>{r.value}</Text>
                    </View>
                  ))}
                  {log ? (
                    <>
                      {log.flow && log.flow !== "none" ? (
                        <View style={styles.daySummaryRow}>
                          <Text style={styles.daySummaryLabel}>{t("today.flow")}</Text>
                          <Text style={[styles.daySummaryValue, { color: colors.primary, textTransform: "capitalize" }]}>{log.flow}</Text>
                        </View>
                      ) : null}
                      <View style={styles.daySummaryRow}>
                        <Text style={styles.daySummaryLabel}>{t("today.moodEnergy")}</Text>
                        <Text style={styles.daySummaryValue}>{log.mood}/5 · {log.energy}/5</Text>
                      </View>
                      <View style={styles.daySummaryRow}>
                        <Text style={styles.daySummaryLabel}>{t("today.pain")}</Text>
                        <Text style={styles.daySummaryValue}>{log.pain === 0 ? "None" : `${log.pain}/5`}</Text>
                      </View>
                      {log.symptoms && log.symptoms.length ? (
                        <View style={[styles.daySummaryRow, { alignItems: "flex-start" }]}>
                          <Text style={styles.daySummaryLabel}>{t("today.symptoms")}</Text>
                          <Text style={[styles.daySummaryValue, { flex: 1, textAlign: "right" }]}>{log.symptoms.join(", ")}</Text>
                        </View>
                      ) : null}
                      {log.notes ? (
                        <View style={styles.daySummaryNotes}>
                          <Text style={styles.daySummaryLabel}>{t("today.notes")}</Text>
                          <Text style={styles.daySummaryNotesText}>{log.notes}</Text>
                        </View>
                      ) : null}
                    </>
                  ) : bioRows.length === 0 ? (
                    <View style={styles.daySummaryEmpty}>
                      <Text style={styles.daySummaryEmptyText}>
                        {isFuture ? t("today.noLogAhead") : t("today.noLogCaptured")}
                      </Text>
                    </View>
                  ) : null}
                </>
              );
            })()}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  loadFailedText: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    marginTop: 12,
    marginHorizontal: 32,
    lineHeight: 20,
  },
  loadRetryBtn: {
    marginTop: 18,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  loadRetryText: { color: colors.primaryDeep, fontSize: 13, fontWeight: "600" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { paddingHorizontal: 20, paddingTop: 8 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
    marginTop: 4,
  },
  dateText: { color: colors.textMuted, fontSize: 12, letterSpacing: 1.4, textTransform: "uppercase" },
  h1: {
    color: colors.textPrimary,
    fontSize: 30,
    fontWeight: "300",
    marginTop: 4,
    letterSpacing: -0.6,
  },
  moonChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  moonText: { color: colors.silver, fontSize: 11, marginLeft: 4, letterSpacing: 0.8 },
  ringWrap: { alignItems: "center", marginTop: 12, marginBottom: 14 },
  phaseCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    marginBottom: 12,
  },
  phaseDesc: { color: colors.textPrimary, fontSize: 14, lineHeight: 22, fontWeight: "300" },
  // Sprint 10 — Daily Summary modal opened from the ring/timeline taps.
  daySummaryBackdrop: {
    flex: 1,
    backgroundColor: "rgba(20,16,12,0.45)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  daySummarySheet: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 22,
  },
  daySummaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  daySummaryDate: { color: colors.textPrimary, fontSize: 17, fontWeight: "500", letterSpacing: 0.2 },
  daySummaryMoon: { color: colors.primary, fontSize: 10, letterSpacing: 2.4, fontWeight: "600", marginTop: 6 },
  daySummaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(42,27,20,0.08)",
  },
  daySummaryLabel: { color: colors.textMuted, fontSize: 12, letterSpacing: 1, textTransform: "uppercase", fontWeight: "600" },
  daySummaryValue: { color: colors.textPrimary, fontSize: 14, fontWeight: "500" },
  daySummaryNotes: {
    paddingTop: 12,
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(42,27,20,0.08)",
  },
  daySummaryNotesText: { color: colors.textPrimary, fontSize: 13.5, lineHeight: 20, marginTop: 8, opacity: 0.9 },
  daySummaryEmpty: {
    paddingVertical: 16,
    alignItems: "center",
  },
  daySummaryEmptyText: { color: colors.textMuted, fontSize: 13, fontStyle: "italic" },
  // Sprint 8 — Awaiting Entry empty-state icon container.
  awaitingIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  briefingCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
    marginBottom: 14,
  },
  briefingHead: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  aiOrb: {
    width: 14,
    height: 14,
    borderRadius: 999,
    marginRight: 10,
    ...softShadow({ color: "#D4AF37", opacity: 0.6, radius: 8, offsetY: 0, elevation: 3 }),
  },
  briefingTitle: {
    color: colors.primary,
    fontSize: 12,
    letterSpacing: 2,
    fontWeight: "600",
    textTransform: "uppercase",
  },
  briefingText: { color: colors.textPrimary, fontSize: 14, lineHeight: 22, fontWeight: "300" },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 16,
    borderRadius: 999,
    marginBottom: 28,
    marginTop: 4,
  },
  ctaText: { color: colors.bg, fontSize: 15, fontWeight: "600", letterSpacing: 0.3 },
  sectionTitle: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 2.4,
    fontWeight: "600",
    marginBottom: 10,
    textTransform: "uppercase",
  },
  bioGrid: { flexDirection: "row", gap: 10, marginBottom: 10 },
  // Sprint Pricing-Cleanse — empty-state t("today.connectWearableShort") card.
  bioConnectCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 22,
    paddingHorizontal: 20,
    alignItems: "center",
    marginBottom: 10,
  },
  bioConnectIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(212,175,55,0.10)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginBottom: 12,
  },
  bioConnectTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 6,
    textAlign: "center",
  },
  bioConnectBody: {
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  bioConnectBtn: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  bioConnectBtnLabel: {
    color: colors.surface,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  nextRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 18,
    padding: 14,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nextLabel: { color: colors.textMuted, fontSize: 12, flex: 1, marginLeft: 8 },
  nextValue: { color: colors.textPrimary, fontSize: 13, fontWeight: "500" },
});
