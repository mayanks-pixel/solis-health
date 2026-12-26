import React, { useEffect, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
  Pressable,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { api, Flow } from "@/src/lib/api";
import Slider from "@/src/components/Slider";
import VoiceLogButton from "@/src/components/VoiceLogButton";
import { promptResonanceUpgrade, useResonanceAccess } from "@/src/lib/entitlements";

const FLOWS: { key: Flow; label: string; color: string }[] = [
  { key: "none", label: "None", color: "rgba(42,27,20,0.18)" },
  { key: "light", label: "Light", color: "rgba(194,106,90,0.35)" },
  { key: "medium", label: "Medium", color: "rgba(194,106,90,0.65)" },
  { key: "heavy", label: "Heavy", color: "#C26A5A" },
];

// Full symptom roster (Apple Health reproductive/symptom categories).
// Labels are the source of truth stored on each log entry; the
// label→HealthKit mapping + write values live in src/lib/health.ts
// (SOLIS_SYMPTOM_TO_HK). Basal Body Temperature, Menstruation, and Cervical
// Mucus Quality are listed here but sync to Apple Health through their
// dedicated inputs (temperature field / Flow selector) rather than a plain
// symptom write — see the note in health.ts.
const SYMPTOMS = [
  "Abdominal Cramps",
  "Acne",
  "Appetite Changes",
  "Basal Body Temperature",
  "Bladder Incontinence",
  "Bleeding After Pregnancy",
  "Bleeding During Pregnancy",
  "Bloating",
  "Breast Pain",
  "Cervical Mucus Quality",
  "Chills",
  "Constipation",
  "Diarrhoea",
  "Dry Skin",
  "Fatigue",
  "Hair Loss",
  "Headache",
  "Hot Flushes",
  "Infrequent Periods",
  "Irregular Cycles",
  "Lactation",
  "Lower Back Pain",
  "Memory Lapse",
  "Menstruation",
  "Mood Changes",
  "Nausea",
  "Night Sweats",
  "Ovulation Test Result",
  "Pelvic Pain",
  "Persistent Spotting",
  "Pregnancy",
  "Pregnancy Test Result",
  "Progesterone Test Result",
  "Prolonged Periods",
  "Sexual Activity",
  "Sleep Changes",
  "Spotting",
  "Vaginal Dryness",
];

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

export default function LogModal() {
  const t = useT();
  const router = useRouter();
  // Voice logging + label scanning are Resonance (£9.99) features.
  const resonance = useResonanceAccess();
  const [flow, setFlow] = useState<Flow>("none");
  const [mood, setMood] = useState(3);
  const [energy, setEnergy] = useState(3);
  // Sprint 10 — pain starts at 0 ("None") instead of 1, and the slider
  // / chip group below explicitly exposes a 0 option.
  const [pain, setPain] = useState(0);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  // Sprint 10 — Foundation Lifestyle quick toggles.
  const [hydrationCups, setHydrationCups] = useState(0);
  const [lateCaffeine, setLateCaffeine] = useState(false);
  const [restDay, setRestDay] = useState(false);
  // Mid-cycle pain side — history for the ovulation-side likelihood.
  const [mittelSide, setMittelSide] = useState<"left" | "right" | "both" | "none" | null>(null);
  // Sprint 9 — Awaiting Entry anchor capture.
  // When `cycle_uninitialized` is true we render a Yes/No toggle at the
  // top of the modal: t("log.periodQuestion")  Tapping "Yes"
  // additionally writes today's date as `last_period_start` so the
  // cycle engine leaves its Awaiting-Entry baseline and starts tracking.
  const [cycleUninitialized, setCycleUninitialized] = useState(false);
  // Menopause / continuous baseline / hysterectomy: no bleed to log.
  const [nonBleeding, setNonBleeding] = useState(false);
  const [periodStartedToday, setPeriodStartedToday] = useState<null | boolean>(null);

  // Sprint 10 — instant-anchor button in the modal header.  Tap once →
  // last_period_start is set to today server-side AND the engine reloads.
  const onInstantAnchorPress = async () => {
    try {
      // Full-object merge — historical backend bug would wipe any field
      // not present in the payload. Fetch the current profile and spread
      // it before overlaying `last_period_start`.
      const current = await api.getProfile().catch(() => null);
      await api.updateProfile({ ...(current || {}), last_period_start: todayISO() });
      setCycleUninitialized(false);
      setPeriodStartedToday(true);
      if (flow === "none") setFlow("light");
    } catch {
      /* swallowed — the save() below will still write the day's log */
    }
  };

  useEffect(() => {
    (async () => {
      try {
        // Sprint 9 — peek at the cycle summary so we know whether to
        // surface the "period start today?" anchor toggle.
        try {
          const summary = await api.cycleSummary();
          setCycleUninitialized(!!summary.cycle_uninitialized);
          setNonBleeding(!!summary.non_bleeding);
        } catch {
          /* offline / no profile yet — just leave the toggle hidden */
        }
        const existing = await api.getLog(todayISO());
        if (existing) {
          setFlow(existing.flow);
          setMood(existing.mood);
          setEnergy(existing.energy);
          setPain(existing.pain);
          setSymptoms(existing.symptoms || []);
          setNotes(existing.notes || "");
          // Sprint 10 — restore lifestyle quick toggles if previously logged.
          setHydrationCups(existing.hydration_cups ?? 0);
          setLateCaffeine(!!existing.late_caffeine);
          setRestDay(!!existing.rest_day);
          setMittelSide(existing.mittelschmerz_side ?? null);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const toggleSymptom = (s: string) => {
    setSymptoms((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const save = async () => {
    setSaving(true);
    try {
      // Sprint 9 — when the user explicitly confirms "Yes, my period
      // started today" from the Awaiting-Entry toggle, anchor the cycle
      // engine BEFORE the log write so the dashboard activates instantly.
      if (cycleUninitialized && periodStartedToday === true) {
        try {
          // Full-object merge — see onInstantAnchorPress above for context.
          const current = await api.getProfile().catch(() => null);
          await api.updateProfile({ ...(current || {}), last_period_start: todayISO() });
        } catch {
          /* non-fatal — the log write below still captures the flow */
        }
      }
      await api.upsertLog({
        date: todayISO(),
        flow: cycleUninitialized && periodStartedToday === true && flow === "none" ? "light" : flow,
        mood,
        energy,
        pain,
        symptoms,
        notes: notes.trim() || null,
        // Sprint 10 — Foundation Lifestyle quick toggles persist with the day.
        hydration_cups: hydrationCups,
        late_caffeine: lateCaffeine,
        rest_day: restDay,
        mittelschmerz_side: mittelSide,
      });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity testID="log-cancel" onPress={() => router.back()}>
            <Text style={styles.cancel}>{t("common.cancel")}</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{t("log.title")}</Text>
          <TouchableOpacity testID="log-save" onPress={save} disabled={saving}>
            <Text style={[styles.save, saving && { opacity: 0.5 }]}>{saving ? t("log.saving") : "Save"}</Text>
          </TouchableOpacity>
        </View>

        {/* Sprint 10 — Instant t("log.periodStarted") quick-action header
            button.  One tap writes today as last_period_start so the
            tracking engine activates without going through the Yes/No
            Awaiting-Entry card below. */}
        {nonBleeding ? null : (
        <TouchableOpacity
          testID="log-period-started-today"
          onPress={onInstantAnchorPress}
          style={styles.headerAnchorBtn}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t("log.periodStartedHint")}
        >
          <Ionicons name="ellipse" size={10} color="#C26A5A" />
          <Text style={styles.headerAnchorText}>{t("log.periodStarted")}</Text>
        </TouchableOpacity>
        )}

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Voice note → pills on this log (+ Apple Health) and hand-off to Solis. */}
          <VoiceLogButton
            locked={resonance !== true}
            onLocked={() => resonance === false && promptResonanceUpgrade("Voice Note Logging")}
            date={todayISO()}
            onLogged={(r) => {
              setSymptoms((prev) => Array.from(new Set([...prev, ...r.added_symptoms])));
              if (r.flow && ["none", "light", "medium", "heavy"].includes(r.flow)) setFlow(r.flow as Flow);
              if (typeof r.mood === "number") setMood(r.mood);
              if (typeof r.energy === "number") setEnergy(r.energy);
              if (typeof r.pain === "number") setPain(r.pain);
            }}
          />
          <TouchableOpacity
            testID="log-scan-label"
            onPress={() => {
              if (resonance === null) return; // plan still loading
              if (resonance) router.push("/scan");
              else promptResonanceUpgrade("The Label Scanner");
            }}
            style={[styles.headerAnchorBtn, { minHeight: 44 }]}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Ionicons name="scan-outline" size={14} color={colors.primaryDeep} />
            <Text style={styles.headerAnchorText}>Scan a supplement or medicine label</Text>
          </TouchableOpacity>
          {/* Sprint 9 — Awaiting-Entry anchor toggle. Only renders when
              cycle_uninitialized is true. Saving "Yes" auto-writes
              today's date as last_period_start to activate tracking. */}
          {cycleUninitialized && !nonBleeding ? (
            <View style={styles.anchorCard} testID="anchor-period-card">
              <Text style={styles.anchorTitle}>{t("log.periodQuestion")}</Text>
              <Text style={styles.anchorHelper}>{t("log.anchorHint")}</Text>
              <View style={styles.anchorRow}>
                <TouchableOpacity
                  testID="anchor-period-yes"
                  onPress={() => setPeriodStartedToday(true)}
                  style={[
                    styles.anchorBtn,
                    periodStartedToday === true && styles.anchorBtnActiveYes,
                  ]}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.anchorBtnText,
                      periodStartedToday === true && styles.anchorBtnTextActive,
                    ]}
                  >
                    Yes
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="anchor-period-no"
                  onPress={() => setPeriodStartedToday(false)}
                  style={[
                    styles.anchorBtn,
                    periodStartedToday === false && styles.anchorBtnActiveNo,
                  ]}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.anchorBtnText,
                      periodStartedToday === false && styles.anchorBtnTextActive,
                    ]}
                  >
                    No
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {nonBleeding ? null : (<>
          <Text style={styles.section}>{t("today.flow")}</Text>
          <View style={styles.flowRow}>
            {FLOWS.map((f) => {
              const active = flow === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  testID={`flow-${f.key}`}
                  onPress={() => setFlow(f.key)}
                  style={[
                    styles.flowChip,
                    active && {
                      borderColor: f.color,
                      backgroundColor: "rgba(194,106,90,0.08)",
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <View style={[styles.flowDot, { backgroundColor: f.color }]} />
                  <Text style={[styles.flowText, active && { color: colors.textPrimary, fontWeight: "600" }]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          </>)}

          <Text style={styles.section}>{t("log.howFeeling")}</Text>
          <View style={{ gap: 18 }}>
            <Slider testID="slider-mood" label={t("log.mood")} value={mood} onChange={setMood} accent={colors.silver} />
            <Slider testID="slider-energy" label={t("log.energy")} value={energy} onChange={setEnergy} accent={colors.primary} />
            <Slider testID="slider-pain" label={t("today.pain")} value={pain} onChange={setPain} accent={colors.terracotta} min={0} hint="0 = None" />
          </View>

          <Text style={styles.section}>{t("log.symptomsOptional")}</Text>
          <View style={styles.sympRow}>
            {SYMPTOMS.map((s) => {
              const active = symptoms.includes(s);
              return (
                <TouchableOpacity
                  key={s}
                  testID={`symp-${s.toLowerCase().replace(/\s+/g, "-")}`}
                  onPress={() => toggleSymptom(s)}
                  style={[styles.sympChip, active && styles.sympChipActive]}
                >
                  <Text style={[styles.sympText, active && styles.sympTextActive]}>{s}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {nonBleeding ? null : (<>
          <Text style={styles.section}>Mid-cycle pain (mittelschmerz) side</Text>
          <View style={styles.sideRow} testID="log-mittelschmerz">
            {(["left", "right", "both", "none"] as const).map((s) => {
              const on = mittelSide === s;
              return (
                <Pressable
                  key={s}
                  testID={`log-mittelschmerz-${s}`}
                  onPress={() => setMittelSide(on ? null : s)}
                  style={[styles.sideChip, on && styles.sideChipOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[styles.sideChipText, on && styles.sideChipTextOn]}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          </>)}

          <Text style={styles.section}>{t("log.foundationLifestyle")}</Text>
          <Text style={styles.lifestyleHelper}>{t("log.togglesHint")}</Text>

          {/* Hydration cups — 0..12 with a soft cup glyph row. */}
          <View style={styles.lifestyleCard} testID="lifestyle-hydration">
            <View style={styles.lifestyleHead}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Ionicons name="water-outline" size={16} color={colors.primary} />
                <Text style={styles.lifestyleLabel}>{t("log.hydration")}</Text>
              </View>
              <Text style={styles.lifestyleCount}>{hydrationCups} {hydrationCups === 1 ? "cup" : "cups"}</Text>
            </View>
            <View style={styles.hydrationRow}>
              {Array.from({ length: 8 }).map((_, i) => {
                const idx = i + 1;
                const filled = idx <= hydrationCups;
                return (
                  <TouchableOpacity
                    key={i}
                    testID={`hydration-cup-${idx}`}
                    onPress={() => setHydrationCups(filled && idx === hydrationCups ? idx - 1 : idx)}
                    activeOpacity={0.7}
                    style={[styles.cupDot, filled && styles.cupDotFilled]}
                  />
                );
              })}
            </View>
          </View>

          {/* Late caffeine toggle. */}
          <TouchableOpacity
            testID="lifestyle-late-caffeine"
            onPress={() => setLateCaffeine((v) => !v)}
            style={[styles.lifestyleToggle, lateCaffeine && styles.lifestyleToggleActive]}
            activeOpacity={0.85}
            accessibilityRole="switch"
            accessibilityState={{ checked: lateCaffeine }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="cafe-outline" size={16} color={lateCaffeine ? colors.primary : colors.textMuted} />
              <Text style={styles.lifestyleLabel}>{t("log.lateCaffeine")}</Text>
            </View>
            <View style={[styles.switchTrack, lateCaffeine && styles.switchTrackOn]}>
              <View style={[styles.switchThumb, lateCaffeine && styles.switchThumbOn]} />
            </View>
          </TouchableOpacity>

          {/* Rest vs activity day. */}
          <TouchableOpacity
            testID="lifestyle-rest-day"
            onPress={() => setRestDay((v) => !v)}
            style={[styles.lifestyleToggle, restDay && styles.lifestyleToggleActive]}
            activeOpacity={0.85}
            accessibilityRole="switch"
            accessibilityState={{ checked: restDay }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="leaf-outline" size={16} color={restDay ? colors.primary : colors.textMuted} />
              <Text style={styles.lifestyleLabel}>Rest day {restDay ? "" : "(active by default)"}</Text>
            </View>
            <View style={[styles.switchTrack, restDay && styles.switchTrackOn]}>
              <View style={[styles.switchThumb, restDay && styles.switchThumbOn]} />
            </View>
          </TouchableOpacity>

          <Text style={styles.section}>{t("log.notes")}</Text>
          <TextInput
            testID="log-notes"
            multiline
            value={notes}
            onChangeText={setNotes}
            placeholder={t("log.notesPlaceholder")}
            placeholderTextColor={colors.textFaint}
            style={styles.notes}
          />
          <View style={{ height: 80 }} />
        </ScrollView>

        <TouchableOpacity
          testID="log-save-cta"
          onPress={save}
          disabled={saving}
          style={[styles.cta, saving && { opacity: 0.6 }]}
        >
          <Ionicons name="checkmark" size={18} color={colors.bg} />
          <Text style={styles.ctaText}>{saving ? t("log.saving") : t("log.save")}</Text>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sideRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  sideChip: {
    minHeight: 44, paddingHorizontal: 16, justifyContent: "center",
    borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sideChipOn: { borderColor: colors.primary, backgroundColor: colors.surfaceWarm },
  sideChipText: { fontSize: 13, color: colors.textMuted, fontWeight: "600" },
  sideChipTextOn: { color: colors.primaryDeep },
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cancel: { color: colors.textMuted, fontSize: 14 },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: "500" },
  save: { color: colors.primary, fontSize: 14, fontWeight: "600" },
  scroll: { padding: 20 },
  section: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 2.4,
    fontWeight: "600",
    marginTop: 22,
    marginBottom: 12,
    textTransform: "uppercase",
  },
  flowRow: { flexDirection: "row", gap: 8 },
  flowChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: "center",
  },
  flowDot: { width: 10, height: 10, borderRadius: 999, marginRight: 4 },
  flowText: { color: colors.textMuted, fontSize: 12 },
  sympRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sympChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sympChipActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.10)" },
  sympText: { color: colors.textMuted, fontSize: 12 },
  sympTextActive: { color: colors.primary, fontWeight: "600" },
  notes: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.textPrimary,
    padding: 14,
    minHeight: 90,
    fontSize: 14,
    textAlignVertical: "top",
  },
  cta: {
    position: "absolute",
    bottom: 18,
    left: 20,
    right: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 16,
    borderRadius: 999,
  },
  ctaText: { color: colors.bg, fontSize: 15, fontWeight: "600", letterSpacing: 0.3 },
  // Sprint 9 — Awaiting-Entry anchor toggle card.
  anchorCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 4,
  },
  anchorTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 4,
  },
  anchorHelper: {
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 14,
  },
  anchorRow: { flexDirection: "row", gap: 10 },
  anchorBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    alignItems: "center",
  },
  anchorBtnActiveYes: {
    backgroundColor: "#C26A5A",
    borderColor: "#C26A5A",
  },
  anchorBtnActiveNo: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary,
  },
  anchorBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: 0.3 },
  anchorBtnTextActive: { color: colors.surface },
  // Sprint 10 — header instant-anchor button + Foundation Lifestyle quick toggles.
  headerAnchorBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: -4,
    marginBottom: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "rgba(194,106,90,0.10)",
    borderWidth: 1,
    borderColor: "rgba(194,106,90,0.35)",
  },
  headerAnchorText: {
    color: "#C26A5A",
    fontSize: 12.5,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  lifestyleHelper: { color: colors.textMuted, fontSize: 12.5, lineHeight: 18, marginTop: -4, marginBottom: 10 },
  lifestyleCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    padding: 14,
    marginBottom: 10,
  },
  lifestyleHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  lifestyleLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "500" },
  lifestyleCount: { color: colors.primary, fontSize: 12, fontWeight: "600", letterSpacing: 0.3 },
  hydrationRow: { flexDirection: "row", gap: 8 },
  cupDot: {
    flex: 1,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "transparent",
  },
  cupDotFilled: { backgroundColor: colors.primary, borderColor: colors.primary },
  lifestyleToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  lifestyleToggleActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.06)" },
  switchTrack: {
    width: 38,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(42,27,20,0.15)",
    padding: 2,
    justifyContent: "center",
  },
  switchTrackOn: { backgroundColor: colors.primary },
  switchThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.surface,
    alignSelf: "flex-start",
  },
  switchThumbOn: { alignSelf: "flex-end" },
});
