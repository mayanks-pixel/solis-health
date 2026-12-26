import React, { useCallback, useEffect, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { ReportRangePicker, type ReportRange } from "@/src/components/ReportRangePicker";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { api, ActivityDay, Biometric, LogEntry, ProtocolsResponse } from "@/src/lib/api";
import { getWearableStatus, onWearableStatusChanged } from "@/src/lib/wearable-detect";
import { useLongevityMode } from "@/src/hooks/use-longevity-mode";
import { EnvironmentCards } from "@/src/components/EnvironmentCards";
import BiometricChart, { ChartDatum } from "@/src/components/BiometricChart";
import { dayAxis } from "@/src/lib/env-series";
import { ConsultChartButton, buildChartPrompt } from "@/src/components/ConsultChartButton";
import { exportHistoryPdf } from "@/src/lib/history-pdf";

const METRIC_EXPLAINER: Record<string, { title: string; body: string }> = {
  sleep: {
    title: "TOTAL SLEEP",
    body: "Total time asleep overnight (Deep + REM + Light). Deep sleep clears metabolic waste; REM consolidates emotion. Both are blunted by alcohol and pre-bed blue light.",
  },
  resp: {
    title: "SLEEP RESPIRATORY RATE",
    body:
      Platform.OS === "android"
        ? "Breaths per minute while you sleep, measured by your watch or ring and read from Health Connect. Typical adults sit around 12–20; it often rises a little in the luteal phase and climbs with illness or poor recovery."
        : "Breaths per minute while you sleep, measured by your Apple Watch and read from Apple Health. Typical adults sit around 12–20; it often rises a little in the luteal phase and climbs with illness or poor recovery.",
  },
  daylight: {
    title: "TIME IN DAYLIGHT",
    body:
      Platform.OS === "android"
        ? "Minutes you spent in daylight. Only Apple Watch measures this — Health Connect has no time-in-daylight data, so on Android this chart stays empty. The UV chart below still shows conditions where you are."
        : "Minutes you actually spent in daylight, measured by your Apple Watch (watchOS 10 or later) and read from Apple Health. The UV chart below shows conditions where you are; this is your own exposure.",
  },
  steps: {
    title: "STEPS",
    body: "Steps per day, counted by your phone (and your watch, if you wear one) — no wearable needed. Movement tends to feel easier in the follicular phase and heavier late in the luteal phase; gentle walking helps cramps and sleep.",
  },
  skin: {
    title: "SKIN TEMPERATURE",
    body: "Change in your night-time skin temperature from your own baseline, measured by a ring or watch and read from Health Connect. Not an absolute reading: 0 is your normal, +0.3 °C means warmer than usual. A sustained rise of a few tenths often follows ovulation; illness, alcohol or a hot room can raise it too.",
  },
  bbt: {
    title: "BASAL BODY TEMP",
    body: "Resting body temperature (°C above 36.0). After ovulation, progesterone raises BBT by 0.2–0.5°C — three consecutive elevated readings confirm ovulation in retrospect.",
  },
};

const CHART_TITLE: Record<string, string> = {
  sleep: "Total Sleep",
  resp: "Sleep Respiratory Rate",
  bbt: "Basal Body Temperature",
  skin: "Skin Temperature (change from baseline)",
  daylight: "Time in Daylight",
  steps: "Steps",
};

/** Charts that only a watch / ring can fill -- a phone alone can't measure these. */
const WEARABLE_ONLY_OVERLAYS = new Set(["resp", "bbt", "skin", "daylight"]);

const FLOW_COLOR: Record<string, string> = {
  none: "transparent",
  light: "rgba(176,94,72,0.35)",
  medium: "rgba(176,94,72,0.65)",
  heavy: "#B05E48",
};

export default function Insights() {
  const t = useT();
  const { longevity } = useLongevityMode();
  const [bios, setBios] = useState<Biometric[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [protocols, setProtocols] = useState<ProtocolsResponse | null>(null);
  const [profileStage, setProfileStage] = useState<string>("active_reproductive");
  const [loading, setLoading] = useState(true);
  const [reportRange, setReportRange] = useState<ReportRange>({ days: 90 });
  const [reportLabel, setReportLabel] = useState("90 days");
  const [refreshing, setRefreshing] = useState(false);
  const [overlay, setOverlay] = useState<"sleep" | "steps" | "resp" | "bbt" | "skin" | "daylight">("sleep");
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [activity, setActivity] = useState<ActivityDay[]>([]);
  // Last sync found no wearable-only readings (src/lib/wearable-detect.ts).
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

  const load = useCallback(async () => {
    const [b, l, p, pr, act] = await Promise.all([
      api.getBiometrics(31),
      api.listLogs(60),
      api.protocols().catch(() => null),
      api.getProfile().catch(() => null),
      // Optional: an older backend without /activity must not break Insights.
      api.getActivity(31).catch(() => [] as ActivityDay[]),
    ]);
    setBios(b);
    setActivity(act);
    setLogs(l);
    setProtocols(p);
    if (pr?.life_stage) setProfileStage(pr.life_stage);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await load();
      } finally {
        setLoading(false);
      }
    })();
  }, [load]);

  // Pick up life-stage changes made on Profile without restarting the app.
  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load])
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  // Every life stage keeps the full interactive Insights tab (environment +
  // biometric charts); longevity only changes wording, never the screen.
  // Sprint G — domain & formatters live alongside the overlay selector so
  // BiometricChart receives the same source of truth for axis ticks and
  // tooltip rendering.
  // One bar per calendar day in the window -- NOT one bar per stored row.
  //
  // `bios.slice(-windowDays)` took the last N rows. Readings only exist for
  // days the device actually synced, so a user with 12 readings in the last
  // 30 days got a 12-bar chart: the missing days were not drawn as gaps, they
  // were removed, and the bars either side sat next to each other as though
  // they were consecutive. Dates disappeared and the spacing misrepresented
  // the trend. Building from the calendar keeps every day, in order, with a
  // gap where nothing was measured.
  const axis = dayAxis(windowDays);
  const byDate = new Map(bios.map((b) => [b.date, b]));
  const stepsByDate = new Map(activity.map((a) => [a.date, a.steps]));
  const chartData: ChartDatum[] = axis.map((date) => {
    const b = byDate.get(date);
    const raw = overlay === "steps"
      ? stepsByDate.get(date) ?? null
      : b
      ? overlay === "sleep"
        ? b.sleep_total
        : overlay === "resp"
          ? b.resp_rate
          : overlay === "daylight"
            ? b.daylight_minutes
            : overlay === "skin"
              ? b.skin_temp_delta
            : b.bbt // BBT charted in absolute °C so the axis ticks read naturally.
      : null;
    const v = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    return {
      date,
      value: v,
      display:
        v === null
          ? undefined
          : overlay === "steps"
            ? `${Math.round(v).toLocaleString()} steps`
          : overlay === "bbt"
            ? `${v.toFixed(2)} °C`
          : overlay === "skin"
            ? `${v > 0 ? "+" : ""}${v.toFixed(2)} °C vs baseline`
            : overlay === "sleep"
              ? `${v.toFixed(1)} h sleep`
              : overlay === "daylight"
                ? `${Math.round(v)} min in daylight`
                : `${v.toFixed(1)} breaths/min`,
    };
  });

  const chartDomainOpts =
    overlay === "steps"
      ? { floor: 0, ceiling: 10000 }
      : overlay === "bbt"
      ? { floor: 35.5, ceiling: 37.5 }
      : overlay === "skin"
      ? { floor: -1.5, ceiling: 1.5, includeZero: true, minMax: 0.5, integerStep: false }
      : overlay === "sleep"
        ? { floor: 0, ceiling: 12, integerStep: false }
        : overlay === "daylight"
          ? { floor: 0, ceiling: 60 }
          : { floor: 8, ceiling: 24, integerStep: false };

  // Option 3: a wearable-only chart with nothing in the window, for someone
  // the last sync found has no wearable, gets a short explanation instead of
  // an empty grid. Sleep and Steps can come from the phone, so they always
  // draw.
  const windowEmpty = chartData.every((d) => d.value === null);
  const needsWearable = WEARABLE_ONLY_OVERLAYS.has(overlay) && windowEmpty && noWearable;
  const hasChartSource = overlay === "steps" ? activity.length > 0 : bios.length > 0;

  const fmtTick = (v: number): string => {
    if (overlay === "steps") return v >= 1000 ? `${Number((v / 1000).toFixed(1))}k` : `${Math.round(v)}`;
    if (overlay === "bbt") return `${v.toFixed(1)}°`;
    if (overlay === "skin") return `${v > 0 ? "+" : ""}${v.toFixed(1)}°`;
    if (overlay === "daylight") return `${Math.round(v)}m`;
    if (overlay === "resp") return v % 1 === 0 ? `${v}` : v.toFixed(1);
    return v % 1 === 0 ? `${v}h` : `${v.toFixed(1)}h`;
  };

  const fmtValue = (v: number): string => {
    if (overlay === "steps") return `${Math.round(v).toLocaleString()} steps`;
    if (overlay === "bbt") return `${v.toFixed(2)} °C`;
    if (overlay === "skin") return `${v > 0 ? "+" : ""}${v.toFixed(2)} °C vs baseline`;
    if (overlay === "sleep") return `${v.toFixed(1)} h sleep`;
    if (overlay === "daylight") return `${Math.round(v)} min in daylight`;
    return `${v.toFixed(1)} breaths/min`;
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            tintColor={colors.primary}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              try {
                await load();
              } finally {
                setRefreshing(false);
              }
            }}
          />
        }
      >
        <Text style={styles.overline}>{t("insights.title")}</Text>
        <Text style={styles.h1}>The shape of your last {windowDays} days.</Text>

        {/* Window selector */}
        <View style={styles.windowRow}>
          {([7, 30] as const).map((d) => {
            const active = windowDays === d;
            return (
              <TouchableOpacity
                key={d}
                testID={`window-${d}`}
                onPress={() => setWindowDays(d)}
                style={[styles.windowChip, active && styles.windowChipActive]}
              >
                <Text style={[styles.windowText, active && styles.windowTextActive]}>
                  {d}-day
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Overlay selector -- scrolls sideways so no pill is ever clipped. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.overlayRow}
          style={styles.overlayScroll}
          testID="overlay-scroll"
        >
          {(
            [
              { k: "sleep", label: "Sleep", icon: "moon-outline" as const },
              { k: "steps", label: t("insights.steps"), icon: "footsteps-outline" as const },
              { k: "resp", label: "Sleep Respiratory Rate", icon: "fitness-outline" as const },
              { k: "bbt", label: "BBT shift", icon: "thermometer-outline" as const },
              { k: "skin", label: "Skin temp", icon: "thermometer-outline" as const },
              { k: "daylight", label: "Daylight", icon: "sunny-outline" as const },
            ]
          ).map((o) => {
            const active = overlay === o.k;
            return (
              <TouchableOpacity
                key={o.k}
                testID={`overlay-${o.k}`}
                onPress={() => setOverlay(o.k as typeof overlay)}
                style={[styles.overlayChip, active && styles.overlayChipActive]}
              >
                <Ionicons name={o.icon} size={13} color={active ? colors.bg : colors.textMuted} />
                <Text style={[styles.overlayText, active && styles.overlayTextActive]}>{o.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Sprint G — re-engineered chart with axis ticks + tooltip arrow. */}
        {needsWearable ? (
          <View style={styles.protoCard} testID="chart-needs-wearable">
            <View style={styles.protoHead}>
              <Ionicons name="watch-outline" size={14} color={colors.primary} />
              <Text style={styles.protoLabel}>{t("insights.needsWearableTitle")}</Text>
            </View>
            <Text style={styles.emptyText}>
              {t("insights.needsWearableBody", { store: Platform.OS === "android" ? "Health Connect" : "Apple Health" })}
            </Text>
          </View>
        ) : null}
        {hasChartSource && !needsWearable ? (
          <BiometricChart
            testID="biometrics-chart"
            data={chartData}
            unitLabel={overlay === "steps" ? "steps" : overlay === "bbt" || overlay === "skin" ? "°C" : overlay === "daylight" ? "min" : overlay === "resp" ? "br/min" : "h"}
            domainOptions={chartDomainOpts}
            barsFromZero={overlay === "skin"}
            formatTick={fmtTick}
            formatValue={fmtValue}
            caption={
              overlay === "steps"
                ? `${METRIC_EXPLAINER.steps.body}`
                : overlay === "sleep"
                ? `${METRIC_EXPLAINER.sleep.body}`
                : overlay === "resp"
                  ? `${METRIC_EXPLAINER.resp.body}`
                  : overlay === "daylight"
                    ? `${METRIC_EXPLAINER.daylight.body}`
                    : overlay === "skin"
                    ? `${METRIC_EXPLAINER.skin.body}`
                    : `${METRIC_EXPLAINER.bbt.body}`
            }
          />
        ) : null}
        {hasChartSource && !needsWearable ? (
          <ConsultChartButton
            testID={`consult-chart-${overlay}`}
            prompt={buildChartPrompt(CHART_TITLE[overlay], windowDays, chartData, METRIC_EXPLAINER[overlay].body)}
          />
        ) : null}

        {/* Phase 14d-Final Frontend Activation — Atmospheric baseline cards.
            Self-suppress when there are no env_samples for this user. */}
        <EnvironmentCards days={windowDays} />

        {/* No period start yet: no phase label or phase guidance, just a
            prompt to set her baseline. */}
        {protocols?.phase?.phase === "uninitialized" && !longevity
          && profileStage !== "menopause" && profileStage !== "post_menopause" ? (
          <View style={styles.protoCard} testID="insights-calibrate-baseline">
            <View style={styles.protoHead}>
              <Ionicons name="calendar-outline" size={14} color={colors.primary} />
              <Text style={styles.protoLabel}>Calibrate your baseline</Text>
            </View>
            <Text style={styles.protoText}>
              Log the first day of your last period and Solis will show phase-aligned guidance for training, nutrition and focus.
            </Text>
            <TouchableOpacity
              testID="insights-calibrate-cta"
              onPress={() => router.push("/(tabs)/profile")}
              accessibilityRole="button"
              style={styles.calibrateBtn}
            >
              <Text style={styles.calibrateText}>Set my period start date</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Phase-aligned protocols — Sprint H: render the section only when
            backend produced at least one non-empty protocol string. */}
        {protocols
          && (protocols.protocols.training?.trim()
            || protocols.protocols.nutrition?.trim()
            || protocols.protocols.cognitive?.trim()) ? (
          <>
            {(() => {
              // Phase 2C — Menopause / longevity header rename. When the user
              // is in menopause / post-menopause / longevity mode, the "Phase
              // Alignment · Ovulatory" header is nonsensical; swap in the
              // supportive lifestyle marker.
              const isLongevityTrack = longevity || profileStage === "menopause" || profileStage === "post_menopause";
              return (
                <Text style={styles.section}>
                  {isLongevityTrack ? "LONGEVITY MATRIX" : `Phase Alignment · ${protocols.phase.label}`}
                </Text>
              );
            })()}
            {/* Phase 2C — Advisable Insights guardrail. The three panels
                are advisable guidance, not rigid mandates. */}
            <Text style={{ color: colors.textMuted, fontSize: 11, letterSpacing: 1.2, marginBottom: 8, marginTop: -4 }}>{t("insights.advisable")}</Text>
            {protocols.protocols.training?.trim() ? (
              <View style={styles.protoCard} testID="proto-training">
                <View style={styles.protoHead}>
                  <Ionicons name="barbell-outline" size={14} color={colors.primary} />
                  <Text style={styles.protoLabel}>{t("insights.training")}</Text>
                </View>
                <Text style={styles.protoText}>{protocols.protocols.training}</Text>
              </View>
            ) : null}
            {protocols.protocols.nutrition?.trim() ? (
              <View style={styles.protoCard} testID="proto-nutrition">
                <View style={styles.protoHead}>
                  <Ionicons name="leaf-outline" size={14} color={colors.silver} />
                  <Text style={styles.protoLabel}>{t("insights.nutrition")}</Text>
                </View>
                <Text style={styles.protoText}>{protocols.protocols.nutrition}</Text>
              </View>
            ) : null}
            {protocols.protocols.cognitive?.trim() ? (
              <View style={styles.protoCard} testID="proto-cognitive">
                <View style={styles.protoHead}>
                  <Ionicons name="bulb-outline" size={14} color={colors.terracotta} />
                  <Text style={styles.protoLabel}>{t("insights.cognitiveWork")}</Text>
                </View>
                <Text style={styles.protoText}>{protocols.protocols.cognitive}</Text>
              </View>
            ) : null}
          </>
        ) : null}

        {/* Sprint 1 Punch-list — Produce Summary for Health Professional.
            Duplicate of the Profile-screen export CTA so users discover it
            from Insights as well (where they're already reviewing trends). */}
        <ReportRangePicker onChange={(r, label) => { setReportRange(r); setReportLabel(label); }} />
        <TouchableOpacity
          testID="insights-export-pdf"
          onPress={() => {
            void exportHistoryPdf({
              range: reportRange,
              onError: (msg) => Alert.alert(t("insights.exportFailed"), msg),
            });
          }}
          style={styles.insightsExportBtn}
          activeOpacity={0.85}
        >
          <Ionicons name="document-text-outline" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.insightsExportTitle}>{t("insights.produceSummary")}</Text>
            <Text style={styles.insightsExportDesc} testID="insights-export-range-label">{`Compile ${reportLabel} · PDF for your health professional`}</Text>
          </View>
          <Ionicons name="download-outline" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        {/* Cycle log timeline */}
        <Text style={styles.section}>{t("insights.recentLogs")}</Text>
        {logs.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>{t("insights.noLogs")}</Text>
          </View>
        ) : (
          logs.slice(0, 10).map((l) => (
            <View key={l.id} style={styles.logRow} testID={`log-row-${l.date}`}>
              <View style={[styles.flowDot, { backgroundColor: FLOW_COLOR[l.flow], borderColor: l.flow === "none" ? colors.border : "transparent" }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.logDate}>{l.date}</Text>
                <Text style={styles.logMeta}>
                  Flow {l.flow} · Mood {l.mood}/5 · Energy {l.energy}/5 · Pain {l.pain}/5
                  {l.auto_filled ? " · auto-filled" : ""}
                </Text>
              </View>
            </View>
          ))
        )}

        <View style={{ height: 120 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { padding: 20 },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600" },
  h1: { color: colors.textPrimary, fontSize: 28, fontWeight: "300", marginTop: 8, marginBottom: 20, letterSpacing: -0.5 },
  overlayRow: { flexDirection: "row", gap: 8, marginBottom: 14, paddingRight: 16 },
  overlayScroll: { flexGrow: 0 },
  overlayChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  overlayChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  overlayText: { color: colors.textMuted, fontSize: 12 },
  overlayTextActive: { color: colors.bg, fontWeight: "600" },
  // Sprint 1 Punch-list — Insights screen PDF export CTA.
  insightsExportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
    marginBottom: 8,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.10)",
  },
  insightsExportTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: 0.2 },
  insightsExportDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 3 },
  chartCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    paddingTop: 24,
  },
  chartBars: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: 130 },
  barCol: { alignItems: "center", width: 16 },
  bar: { width: 8, backgroundColor: colors.primary, borderRadius: 4, opacity: 0.85 },
  barLabel: { color: colors.textFaint, fontSize: 9, marginTop: 6 },
  chartHint: { color: colors.textMuted, fontSize: 11, marginTop: 10 },
  section: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 2.4,
    fontWeight: "600",
    marginTop: 26,
    marginBottom: 10,
    textTransform: "uppercase",
  },
  empty: { padding: 18, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  emptyText: { color: colors.textMuted, fontSize: 13 },
  logRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 8,
  },
  flowDot: { width: 14, height: 14, borderRadius: 999, borderWidth: 1, marginRight: 6 },
  logDate: { color: colors.textPrimary, fontSize: 13, fontWeight: "500" },
  logMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  protoCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 10,
  },
  protoHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  protoLabel: {
    color: colors.textPrimary,
    fontSize: 12,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    fontWeight: "600",
    marginLeft: 8,
  },
  protoText: { color: colors.textPrimary, fontSize: 13, lineHeight: 20, fontWeight: "400" },
  calibrateBtn: {
    marginTop: 12, minHeight: 44, borderRadius: 999, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 16,
  },
  calibrateText: { color: colors.bg, fontSize: 14, fontWeight: "600" },
  windowRow: { flexDirection: "row", gap: 6, marginBottom: 12 },
  windowChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  windowChipActive: { backgroundColor: colors.primaryDeep, borderColor: colors.primaryDeep },
  windowText: { color: colors.textMuted, fontSize: 11, letterSpacing: 1, fontWeight: "600" },
  windowTextActive: { color: colors.surface, fontWeight: "700" },
  // Phase 14d-Final Sprint A — Longevity Vitality Dashboard
  lede: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 20 },
});
