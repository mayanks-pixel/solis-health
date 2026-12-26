/**
 * Sprint G — BiometricChart
 *
 * Re-engineered bar chart for the Insights tab.  Improvements over the
 * inline `View`-stacked bars:
 *
 *   * Real Y-axis with "nice" tick values + horizontal gridlines.
 *   * Bars sized against the same domain as the labels so what you read
 *     on the left and what you see in the bars agree.
 *   * Floating tooltip with arrow pointer that anchors to the tapped
 *     bar, clamps inside the chart card edges, and shows a 3-day
 *     rolling-average tail so trend context is visible at a glance.
 *
 * The chart is rendered via react-native-svg for crisp gridlines + tooltip
 * arrow — both painful with plain `View` clipping.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Svg, { G, Line, Polygon, Rect } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius, softShadow } from "@/src/theme";
import {
  NiceDomain,
  niceDomain,
  rollingMean,
  tooltipPosition,
  valueToY,
} from "@/src/lib/chart-axis";

export interface ChartDatum {
  /** ISO date "YYYY-MM-DD" — also rendered as the X-axis label tail. */
  date: string;
  /** Numeric value plotted on the Y-axis. NaN/null is treated as missing. */
  value: number | null;
  /** Optional formatted-value override (e.g. "36.52°C"). */
  display?: string;
}

interface BiometricChartProps {
  data: ChartDatum[];
  unitLabel: string;
  /** Human-readable hint shown below the chart. */
  caption?: string;
  /** Domain options for the axis engine. */
  domainOptions?: {
    floor?: number;
    ceiling?: number;
    includeZero?: boolean;
    integerStep?: boolean;
    minMax?: number;
  };
  /** Optional formatter for axis tick labels. */
  formatTick?: (v: number) => string;
  /** Optional formatter for the tooltip value. Falls back to `datum.display` or `value`. */
  formatValue?: (v: number) => string;
  /** Bars grow up or down from the 0 line (signed values, e.g. skin temp vs baseline). */
  barsFromZero?: boolean;
  testID?: string;
}

// Minimum width of one day column. A 30-day window divided by the card width
// gives ~11px per day: the bars collapse to slivers, the date labels overlap
// and the tap targets are smaller than a fingertip. Below this width the plot
// scrolls horizontally instead of compressing.
const BAND_MIN = 34;

const TOOLTIP_WIDTH = 200;
const TOOLTIP_HEIGHT = 92;
const PLOT_HEIGHT = 150;
const AXIS_GUTTER = 36;
const TOP_PAD = 8;
const BOTTOM_PAD = 22;

export default function BiometricChart({
  data,
  unitLabel,
  caption,
  domainOptions,
  formatTick,
  formatValue,
  barsFromZero = false,
  testID,
}: BiometricChartProps) {
  const [width, setWidth] = useState(0);
  const [tappedIndex, setTappedIndex] = useState<number | null>(null);

  const numericValues = useMemo(
    () =>
      data
        .map((d) => d.value)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v)),
    [data],
  );

  const domain: NiceDomain = useMemo(
    () =>
      niceDomain(numericValues, {
        floor: domainOptions?.floor,
        ceiling: domainOptions?.ceiling,
        includeZero: domainOptions?.includeZero,
        integerStep: domainOptions?.integerStep,
        minMax: domainOptions?.minMax,
      }),
    [numericValues, domainOptions?.floor, domainOptions?.ceiling, domainOptions?.includeZero, domainOptions?.integerStep, domainOptions?.minMax],
  );

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const [scrollX, setScrollX] = useState(0);
  // Width of the scroll window itself (the card's padding/border excluded).
  const [viewW, setViewW] = useState(0);
  // Bars are sized from the scroll window itself; the card's padding and
  // border made the old width 10px wider than what is visible.
  const plotWidth = viewW || Math.max(0, width - AXIS_GUTTER - 10);
  const count = data.length;
  // One band per day, never narrower than BAND_MIN. With a short window the
  // bands stretch to fill the card and nothing scrolls; with a long one the
  // content grows past the card and the plot scrolls instead.
  const bandWidth = count > 0 ? Math.max(BAND_MIN, plotWidth / count) : 0;
  const contentWidth = count > 0 ? Math.max(plotWidth, count * bandWidth) : plotWidth;
  const scrollable = contentWidth > plotWidth + 0.5;
  const barWidth = Math.max(4, Math.min(18, bandWidth * 0.55));

  // Switching the window (7 <-> 30) replaces `data` with a shorter or longer
  // array. A selection made in the long window then pointed past the end of
  // the short one, and the tooltip arrow read `data[tappedIndex].value` on a
  // row that no longer existed. Drop the selection whenever the series
  // changes length.
  useEffect(() => {
    setTappedIndex((prev) => (prev != null && prev >= count ? null : prev));
  }, [count]);
  const safeIndex = tappedIndex != null && tappedIndex < count ? tappedIndex : null;

  // Keep the most recent day in view: a 30-day window opens on today rather
  // than on the oldest bar the user has to scroll to reach.
  const scrollRef = useRef<ScrollView | null>(null);
  useEffect(() => {
    if (!scrollable) return;
    const id = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 0);
    return () => clearTimeout(id);
  }, [scrollable, contentWidth]);

  const tappedDatum = safeIndex != null ? data[safeIndex] : null;
  const tipPos = useMemo(() => {
    if (safeIndex == null) return null;
    return tooltipPosition(safeIndex, count, contentWidth, TOOLTIP_WIDTH, 8, {
      start: scrollable ? scrollX : 0,
      width: viewW || plotWidth,
    });
  }, [safeIndex, count, contentWidth, scrollable, scrollX, plotWidth, viewW]);

  const rolling3 = useMemo(() => {
    if (safeIndex == null) return null;
    const tail = data.slice(Math.max(0, safeIndex - 2), safeIndex + 1)
      .map((d) => d.value);
    return rollingMean(tail.filter((v): v is number => typeof v === "number"), tail.length);
  }, [safeIndex, data]);

  const fmtTick = formatTick ?? ((v: number) => String(v));
  const fmtValue = formatValue ?? ((v: number) => `${v.toFixed(2)} ${unitLabel}`);

  // ---- Render ----
  //
  // Layout: a fixed Y-axis column on the left, and the plot itself inside a
  // horizontal ScrollView. The axis has to sit OUTSIDE the scroller so the
  // tick labels stay put while the days move under them; everything that is
  // measured in band-widths -- gridlines, bars, tap targets, date labels --
  // lives inside it and shares one content width, so the four layers cannot
  // drift apart. The ScrollView also clips: with 30 days the content is wider
  // than the card, and without it the bars would paint outside the border.
  const plotHeight = PLOT_HEIGHT + TOP_PAD + BOTTOM_PAD;

  return (
    <View style={styles.card} onLayout={onLayout} testID={testID}>
      <View style={styles.plotRow}>
        {/* Fixed Y axis */}
        <View style={[styles.axisCol, { height: plotHeight }]}>
          {width > 0
            ? domain.ticks.map((tick, i) => (
                <Text
                  key={`label-${i}`}
                  style={[styles.axisLabel, { top: TOP_PAD + valueToY(tick, domain, PLOT_HEIGHT) - 7 }]}
                  testID={`${testID ?? "biometric-chart"}-y-tick-${i}`}
                  numberOfLines={1}
                >
                  {fmtTick(tick)}
                </Text>
              ))
            : null}
        </View>

        <ScrollView
          ref={scrollRef}
          horizontal
          scrollEnabled={scrollable}
          showsHorizontalScrollIndicator={scrollable}
          testID={`${testID ?? "biometric-chart"}-scroll`}
          contentContainerStyle={{ width: contentWidth }}
          onScroll={(e) => setScrollX(e.nativeEvent.contentOffset.x)}
          onLayout={(e) => setViewW(e.nativeEvent.layout.width)}
          scrollEventThrottle={32}
          style={styles.plotScroll}
        >
          <View style={{ width: contentWidth }}>
            {/* Floating tooltip. Inside the scroller so it stays over its bar. */}
            {tappedDatum && tipPos ? (
              <View
                testID={`${testID ?? "biometric-chart"}-tooltip`}
                style={[
                  styles.tooltip,
                  { left: tipPos.leftPx, width: TOOLTIP_WIDTH, height: TOOLTIP_HEIGHT },
                ]}
              >
                <View style={styles.tooltipHead}>
                  <View style={styles.tooltipDot} />
                  <Text style={styles.tooltipDate}>{tappedDatum.date}</Text>
                  <Pressable
                    hitSlop={10}
                    onPress={() => setTappedIndex(null)}
                    style={styles.tooltipClose}
                    testID={`${testID ?? "biometric-chart"}-tooltip-close`}
                  >
                    <Ionicons name="close" size={12} color={colors.textMuted} />
                  </Pressable>
                </View>
                <Text style={styles.tooltipValue}>
                  {typeof tappedDatum.value === "number"
                    ? (tappedDatum.display ?? fmtValue(tappedDatum.value))
                    : "no reading"}
                </Text>
                {rolling3 != null ? (
                  <Text style={styles.tooltipTrend}>3-day avg · {fmtValue(rolling3)}</Text>
                ) : null}
                <View style={[styles.tooltipArrow, { left: tipPos.arrowLeft - 6 }]} />
              </View>
            ) : null}

            {width > 0 ? (
              <>
                <Svg
                  width={contentWidth}
                  height={plotHeight}
                  testID={`${testID ?? "biometric-chart"}-svg`}
                >
                  {/* Gridlines */}
                  {domain.ticks.map((tick, i) => {
                    const y = TOP_PAD + valueToY(tick, domain, PLOT_HEIGHT);
                    const isBase = i === 0;
                    return (
                      <G key={`tick-${i}`}>
                        <Line
                          x1={0}
                          x2={contentWidth}
                          y1={y}
                          y2={y}
                          stroke={isBase ? colors.borderStrong : colors.border}
                          strokeWidth={isBase ? 1 : 0.5}
                          strokeDasharray={isBase ? undefined : "2 4"}
                        />
                      </G>
                    );
                  })}

                  {/* Bars */}
                  <G>
                    {data.map((d, i) => {
                      if (typeof d.value !== "number" || !Number.isFinite(d.value)) return null;
                      const yVal = TOP_PAD + valueToY(d.value, domain, PLOT_HEIGHT);
                      const zero = Math.min(domain.max, Math.max(domain.min, 0));
                      const yBase = barsFromZero ? TOP_PAD + valueToY(zero, domain, PLOT_HEIGHT) : TOP_PAD + PLOT_HEIGHT;
                      const yTop = Math.min(yVal, yBase);
                      const cx = (i + 0.5) * bandWidth;
                      const h = Math.max(2, Math.abs(yBase - yVal));
                      const isTapped = i === safeIndex;
                      return (
                        <Rect
                          key={d.date}
                          x={cx - barWidth / 2}
                          y={yTop}
                          width={barWidth}
                          height={h}
                          rx={3}
                          fill={isTapped ? colors.amber : colors.primary}
                          opacity={isTapped ? 1 : 0.82}
                        />
                      );
                    })}
                  </G>

                  {/* Tooltip tail, drawn in the SVG so it meets the gridline cleanly */}
                  {tipPos && safeIndex != null ? (
                    <Polygon
                      points={`${tipPos.leftPx + tipPos.arrowLeft - 6},${TOP_PAD + 2} ${tipPos.leftPx + tipPos.arrowLeft + 6},${TOP_PAD + 2} ${(safeIndex + 0.5) * bandWidth},${TOP_PAD + valueToY(data[safeIndex].value ?? 0, domain, PLOT_HEIGHT) - 6}`}
                      fill="rgba(212,175,55,0.18)"
                      stroke="rgba(212,175,55,0.4)"
                      strokeWidth={0.5}
                    />
                  ) : null}
                </Svg>

                {/* Tap targets over the plot.

                    The bars are <Rect>s inside <Svg> and carry no press handler,
                    so the only thing that ever responded to a tap was the date
                    label below the plot. This layer puts one transparent column
                    over each band. Column-wide rather than bar-shaped on purpose:
                    a bar near the bottom of the domain is 2px tall and would be
                    impossible to hit. Bands with no reading are tappable too --
                    the tooltip says "no reading" rather than ignoring you. */}
                <View
                  style={[styles.tapLayer, { height: TOP_PAD + PLOT_HEIGHT }]}
                  pointerEvents="box-none"
                >
                  {data.map((d, i) => (
                    <Pressable
                      key={`hit-${d.date}`}
                      testID={`${testID ?? "biometric-chart"}-bar-hit-${d.date}`}
                      onPress={() => setTappedIndex(safeIndex === i ? null : i)}
                      accessibilityRole="button"
                      accessibilityLabel={`${d.date}, ${
                        typeof d.value === "number" ? (d.display ?? fmtValue(d.value)) : "no reading"
                      }`}
                      style={{ width: bandWidth, height: "100%" }}
                    />
                  ))}
                </View>
              </>
            ) : (
              <View style={{ height: plotHeight }} />
            )}

            {/* X-axis labels */}
            <View style={styles.xRow}>
              {data.map((d, i) => (
                <Pressable
                  key={`x-${d.date}`}
                  testID={`${testID ?? "biometric-chart"}-bar-${d.date}`}
                  onPress={() => setTappedIndex(safeIndex === i ? null : i)}
                  style={({ pressed }) => [
                    styles.xCell,
                    { width: bandWidth },
                    pressed && { opacity: 0.6 },
                  ]}
                >
                  <Text
                    style={[styles.xLabel, safeIndex === i && styles.xLabelActive]}
                    numberOfLines={1}
                  >
                    {d.date.slice(-2)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>

      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 16,
    paddingHorizontal: 4,
    overflow: "visible",
  },
  // Axis column + scrolling plot sit side by side.
  plotRow: { flexDirection: "row", alignItems: "flex-start" },
  // Fixed: the tick labels must not move when the days scroll.
  axisCol: { width: AXIS_GUTTER, position: "relative" },
  // Clips the plot to the card. Without this a 30-day content width paints
  // straight through the card border.
  plotScroll: { flex: 1, overflow: "hidden" },
  tapLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    flexDirection: "row",
  },
  axisLabel: {
    position: "absolute",
    right: 6,
    left: 0,
    textAlign: "right",
    color: colors.textFaint,
    fontSize: 9,
    letterSpacing: 0.2,
  },
  xRow: {
    flexDirection: "row",
    marginTop: -BOTTOM_PAD + 2,
    marginBottom: 4,
  },
  xCell: {
    alignItems: "center",
    paddingVertical: 4,
  },
  xLabel: {
    color: colors.textFaint,
    fontSize: 9,
  },
  xLabelActive: {
    color: colors.primaryDeep,
    fontWeight: "700",
  },
  caption: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 8,
    paddingHorizontal: 8,
    lineHeight: 16,
  },
  tooltip: {
    position: "absolute",
    top: -2,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 12,
    zIndex: 50,
    ...softShadow({ color: "#000", opacity: 0.10, radius: 12, offsetY: 3, elevation: 6 }),
  },
  tooltipHead: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  tooltipDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.amber,
    marginRight: 8,
  },
  tooltipDate: {
    color: colors.primaryDeep,
    fontSize: 10,
    letterSpacing: 1.6,
    fontWeight: "700",
    flex: 1,
    textTransform: "uppercase",
  },
  tooltipClose: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  tooltipValue: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "500",
    letterSpacing: -0.2,
  },
  tooltipTrend: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 4,
  },
  tooltipArrow: {
    position: "absolute",
    bottom: -7,
    width: 12,
    height: 12,
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderStrong,
    transform: [{ rotate: "45deg" }],
  },
});
