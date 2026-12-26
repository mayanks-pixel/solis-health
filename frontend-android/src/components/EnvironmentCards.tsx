/**
 * EnvironmentCards — Phase 14d-Final Frontend Activation.
 *
 * Renders four chart cards for the Insights tab:
 *   1. Sun & UV           — UV index trend. Named "Skin Tracker" until a
 *      user pointed out that the card plots UV, while "skin tracker" is
 *      the forearm-scan calibration -- a different feature entirely.
 *   2. Pollen Sensitivity — tree / grass / weed counts
 *   3. Smog / Air Quality — PM2.5 trend
 *   4. Barometric Pressure — hPa trend (headache predictor)
 *
 * Each card OBEYS the strict null-data interface contract: if no real data
 * is available for a given metric, the card simply does not render.  No
 * placeholder zeros, no "--" strings, no empty axes.
 *
 * These four used to draw through a private `Sparkline` (an SVG path with
 * no axis, no tap target and no tooltip) fed with RAW samples in arrival
 * order.  A user reported them as "non-informational lines running across
 * the screen" that did not match the charts above -- correctly, because
 * they were a different component entirely.  They now render through
 * `BiometricChart`, the same component as Sleep / Late LED / BBT, over a
 * continuous day axis: one bar per calendar day in the selected 7- or
 * 30-day window, with gaps for days that were never sampled.
 */
import React, { useEffect, useState } from "react";
import { useT } from "@/src/lib/i18n";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors } from "@/src/theme";
import { api } from "@/src/lib/api";
import BiometricChart, { ChartDatum } from "@/src/components/BiometricChart";
import PollenStackedChart from "@/src/components/PollenStackedChart";
import { ConsultChartButton, buildChartPrompt } from "@/src/components/ConsultChartButton";

import {
  EnvSample,
  countReadings,
  dailySeries,
  dayAxis,
  lastReading,
} from "@/src/lib/env-series";

function toChartData(
  axis: string[],
  series: (number | null)[],
  fmt: (v: number) => string,
): ChartDatum[] {
  return axis.map((date, i) => {
    const v = series[i];
    return {
      date,
      value: typeof v === "number" ? v : null,
      display: typeof v === "number" ? fmt(v) : undefined,
    };
  });
}

// The window selector only ever offers 7 or 30, so fetch the larger window
// ONCE and narrow it on the client. Re-fetching on every toggle meant each
// flip between 7-day and 30-day fired another request, and a user moving
// back and forth left several in flight against a backend that has been
// returning 520s. A crash report arrived from exactly that sequence, on a
// thread inside iOS networking -- so whatever else is wrong there, the app
// should not be generating the traffic in the first place.
const ENV_FETCH_DAYS = 30;

export function EnvironmentCards({ days = 7 }: { days?: number }) {
  const t = useT();
  const [samples, setSamples] = useState<EnvSample[] | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await api.environmentHistory(ENV_FETCH_DAYS);
        if (mounted) setSamples(res.samples || []);
      } catch {
        if (mounted) setSamples([]);
      }
    })();
    return () => {
      mounted = false;
    };
    // Deliberately NOT keyed on `days` -- see ENV_FETCH_DAYS above.
  }, []);

  // Strict null-data contract — render nothing while loading. When we have
  // fewer than 2 samples we surface a soft "collecting…" placeholder so
  // the section doesn't visually disappear before the second sample lands
  // (roughly one geolocation ping after install).
  if (samples === null) return null;
  if (samples.length < 2) {
    return (
      <View style={{ marginTop: 14 }}>
        <Text style={styles.sectionTitle}>{t("env.baseline")}</Text>
        <View style={styles.placeholderCard} testID="env-collecting-placeholder">
          <View style={styles.cardHead}>
            <Ionicons name="hourglass-outline" size={16} color={colors.textMuted} />
            <Text style={styles.cardTitle}>{t("env.collecting")}</Text>
          </View>
          <Text style={styles.cardDesc}>{t("env.secondSample")}</Text>
        </View>
      </View>
    );
  }

  const axis = dayAxis(days);
  const uv = dailySeries(samples, axis, "uv", "peak");
  const pm25 = dailySeries(samples, axis, "pm2_5", "mean");
  const pres = dailySeries(samples, axis, "pressure_hpa", "mean");
  const tree = dailySeries(samples, axis, "pollen_tree", "peak");
  const grass = dailySeries(samples, axis, "pollen_grass", "peak");
  const weed = dailySeries(samples, axis, "pollen_weed", "peak");

  const cards: React.ReactElement[] = [];

  // 1) Skin / UV exposure ----------------------------------------------------
  if (countReadings(uv) >= 1) {
    const last = lastReading(uv) ?? 0;
    const peak = Math.max(...uv.filter((v): v is number => typeof v === "number"));
    const fmtUv = (v: number) => `${v.toFixed(1)} UV`;
    cards.push(
      <View key="skin" style={styles.metricBlock} testID="env-card-skin">
        <View style={styles.cardHead}>
          <Ionicons name="sunny-outline" size={16} color={colors.primary} />
          <Text style={styles.cardTitle}>{t("env.sunUv")}</Text>
          <Text style={styles.cardNow}>{last.toFixed(1)} UV</Text>
        </View>
        <BiometricChart
          testID="env-chart-uv"
          data={toChartData(axis, uv, fmtUv)}
          unitLabel="UV"
          // UV is reported to 0.1, so the axis always spans at least 0-1.
          domainOptions={{ floor: 0, includeZero: true, minMax: 1 }}
          // Up to 2 decimals so a 0.25 tick reads 0.25, not a rounded 0.3.
          formatTick={(v) => String(Number(v.toFixed(2)))}
          formatValue={fmtUv}
          caption={`Peak ${peak.toFixed(1)} UV over ${days} days · sun-battery anchored`}
        />
        <ConsultChartButton
          testID="consult-chart-uv"
          prompt={buildChartPrompt("Sun & UV", days, toChartData(axis, uv, fmtUv), `Peak ${peak.toFixed(1)} UV over ${days} days.`)}
        />
      </View>
    );
  }

  // 2) Pollen sensitivity ----------------------------------------------------
  const treeNow = lastReading(tree) ?? 0;
  const grassNow = lastReading(grass) ?? 0;
  const weedNow = lastReading(weed) ?? 0;
  const pollenTotal = treeNow + grassNow + weedNow;
  // Show the pollen chart whenever ANY reading exists, including 0 (winter
  // lows). It used to require a non-zero latest total, so it vanished from
  // Atmospheric Baseline whenever pollen was low.
  if (countReadings(tree) + countReadings(grass) + countReadings(weed) >= 1) {
    const pollenPoints = axis.map((date, i) => {
      const t = tree[i], g = grass[i], w = weed[i];
      const any = [t, g, w].some((v) => typeof v === "number");
      return {
        date,
        display: any
          ? `tree ${Math.round(t ?? 0)} / grass ${Math.round(g ?? 0)} / weed ${Math.round(w ?? 0)}`
          : undefined,
      };
    });
    cards.push(
      <View key="pollen" style={styles.metricBlock} testID="env-card-pollen">
        <View style={styles.cardHead}>
          <Ionicons name="flower-outline" size={16} color="#7C9A6B" />
          <Text style={styles.cardTitle}>{t("env.pollen")}</Text>
          <Text style={styles.cardNow}>{pollenTotal}</Text>
        </View>
        <PollenStackedChart
          testID="env-chart-pollen"
          axis={axis}
          series={{ tree, grass, weed }}
        />
        <Text style={styles.cardDesc}>
          {`Daily peak pollen by type. Latest — tree ${treeNow} · grass ${grassNow} · weed ${weedNow}. Tap a bar for exact counts.`}
        </Text>
        <ConsultChartButton
          testID="consult-chart-pollen"
          prompt={buildChartPrompt("Pollen (tree, grass, weed)", days, pollenPoints, `Latest tree ${treeNow}, grass ${grassNow}, weed ${weedNow}.`)}
        />
      </View>
    );
  } else {
    cards.push(
      <View key="pollen" style={styles.metricBlock} testID="env-card-pollen-empty">
        <View style={styles.cardHead}>
          <Ionicons name="flower-outline" size={16} color="#7C9A6B" />
          <Text style={styles.cardTitle}>{t("env.pollen")}</Text>
        </View>
        <Text style={styles.cardDesc}>
          Tree, grass and weed pollen appear here once your location has reported its first readings.
        </Text>
      </View>
    );
  }

  // 3) Smog / Air Quality (PM2.5) -------------------------------------------
  if (countReadings(pm25) >= 1) {
    const last = lastReading(pm25) ?? 0;
    const band = last < 12 ? "Good" : last < 35 ? "Moderate" : last < 55 ? "Sensitive" : "Unhealthy";
    const bandColor = last < 12 ? "#7C9A6B" : last < 35 ? "#D4AF37" : "#C0734D";
    const fmtPm = (v: number) => `${v.toFixed(1)} µg/m³`;
    cards.push(
      <View key="smog" style={styles.metricBlock} testID="env-card-smog">
        <View style={styles.cardHead}>
          <Ionicons name="cloud-outline" size={16} color={bandColor} />
          <Text style={styles.cardTitle}>{t("env.airQuality")}</Text>
          <Text style={[styles.cardNow, { color: bandColor }]}>{last.toFixed(0)} µg/m³</Text>
        </View>
        <BiometricChart
          testID="env-chart-pm25"
          data={toChartData(axis, pm25, fmtPm)}
          unitLabel="µg/m³"
          domainOptions={{ floor: 0, includeZero: true }}
          formatTick={(v) => String(Math.round(v))}
          formatValue={fmtPm}
          caption={`PM2.5 daily mean · currently ${band}. Fine particulate that reaches the bloodstream.`}
        />
        <ConsultChartButton
          testID="consult-chart-pm25"
          prompt={buildChartPrompt("Air quality (PM2.5)", days, toChartData(axis, pm25, fmtPm), `Currently ${band}.`)}
        />
      </View>
    );
  }

  // 4) Barometric Pressure ---------------------------------------------------
  if (countReadings(pres) >= 1) {
    const real = pres.filter((v): v is number => typeof v === "number");
    const last = real[real.length - 1];
    const first = real[0];
    const delta = last - first;
    const dropping = delta < -3;
    const fmtPres = (v: number) => `${v.toFixed(0)} hPa`;
    cards.push(
      <View key="baro" style={styles.metricBlock} testID="env-card-baro">
        <View style={styles.cardHead}>
          <Ionicons
            name={dropping ? "trending-down-outline" : "speedometer-outline"}
            size={16}
            color={dropping ? "#C0734D" : colors.silver}
          />
          <Text style={styles.cardTitle}>{t("env.pressure")}</Text>
          <Text style={styles.cardNow}>{last.toFixed(0)} hPa</Text>
        </View>
        <BiometricChart
          testID="env-chart-pressure"
          data={toChartData(axis, pres, fmtPres)}
          unitLabel="hPa"
          formatTick={(v) => String(Math.round(v))}
          formatValue={fmtPres}
          caption={
            dropping
              ? `Dropping (${delta.toFixed(1)} hPa over ${days} days) · headache window`
              : `Δ ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} hPa over ${days} days. Falling pressure precedes migraine for many.`
          }
        />
        <ConsultChartButton
          testID="consult-chart-pressure"
          prompt={buildChartPrompt(
            "Barometric Pressure",
            days,
            toChartData(axis, pres, fmtPres),
            `Change over the window: ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} hPa${dropping ? " (dropping)" : ""}.`,
          )}
        />
      </View>
    );
  }

  if (cards.length === 0) return null;

  return (
    <View style={{ marginTop: 14 }}>
      <Text style={styles.sectionTitle}>{t("env.baseline")}</Text>
      {cards}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    color: colors.primary, fontSize: 11, letterSpacing: 2.4,
    fontWeight: "600", marginBottom: 10, textTransform: "uppercase",
  },
  // No card chrome here: BiometricChart draws its own surface + border, so
  // wrapping it in a second one would double every edge.
  metricBlock: { marginBottom: 16 },
  placeholderCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 12,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  cardTitle: {
    color: colors.textPrimary, fontSize: 13.5, fontWeight: "600",
    letterSpacing: 0.3, flex: 1,
  },
  cardNow: { color: colors.textPrimary, fontSize: 15, fontWeight: "600" },
  cardDesc: { color: colors.textMuted, fontSize: 12, marginTop: 4, lineHeight: 16 },
});
