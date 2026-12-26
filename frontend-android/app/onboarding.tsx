/**
 * onboarding.tsx — Phase 14d-Final Onboarding Refresh
 *
 * 4-Screen Progressive-Disclosure Flow.
 *
 *   Screen 1 — Gateway Fork:        Dynamic Cycles / Perimenopause / Post-Menopausal
 *                                   Longevity / No Active Cycle (Continuous Baseline)
 *   Screen 2 — Baseline Setup:      last cycle start date (skipped on no_active_cycle),
 *                                   typical cycle duration, flow intensity
 *   Screen 3 — Daily Vitality:      multi-select of system focus areas
 *   Screen 4 — Routine Tracks:      multi-select + sanctuary acceptance
 *
 * Skin tone (Fitzpatrick) selection moved entirely into the Profile tab as
 * an optional feature — it's not required for the tracker to function.
 *
 * State is mirrored locally to AsyncStorage so the user is never re-prompted on reload.
 */
import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
  TextInput,
  Modal,
  Pressable,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";

import { useT } from "@/src/lib/i18n";
import { colors } from "@/src/theme";
import {
  api,
  FlowIntensity,
  LifePhaseGateway,
  VitalityFocus,
  LifeStage,
  getUserId,
} from "@/src/lib/api";
import { setLongevityMode } from "@/src/hooks/use-longevity-mode";
import { saveKeychainBaseline, saveOnboardingCache } from "@/src/lib/onboarding-cache";
import { BASELINE_NOTE } from "@/src/components/CycleLengthUnknownSheet";

// ----- Screen 1: Gateway Fork ----------------------------------------------
const GATEWAYS: { key: LifePhaseGateway; titleKey: string; descKey: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  {
    key: "cycle",
    titleKey: "lifecard.active_reproductive",
    descKey: "onb.descActive",
    icon: "infinite-outline",
  },
  {
    key: "perimenopause",
    titleKey: "lifecard.perimenopause",
    descKey: "onb.descThreshold",
    icon: "partly-sunny-outline",
  },
  {
    key: "post_menopause",
    titleKey: "onb.postMenopausal",
    descKey: "onb.descCellular",
    icon: "leaf-outline",
  },
  {
    key: "no_active_cycle",
    titleKey: "lifecard.no_periods",
    descKey: "onb.descAtmospheric",
    icon: "pulse-outline",
  },
];

// ----- Screen 2: Baseline Setup --------------------------------------------
const FLOW_INTENSITIES: { key: FlowIntensity; labelKey: string; descKey: string }[] = [
  { key: "light", labelKey: "flow.light", descKey: "flow.lightDesc" },
  { key: "medium", labelKey: "flow.medium", descKey: "flow.mediumDesc" },
  { key: "heavy", labelKey: "flow.heavy", descKey: "flow.heavyDesc" },
];

function _ageYears(d: Date): number {
  const today = new Date();
  let years = today.getFullYear() - d.getFullYear();
  const m = today.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < d.getDate())) years--;
  return years;
}

/** "Don't know" quick toggle under a baseline field. */
function DontKnowButton({ active, onPress, testID }: { active: boolean; onPress: () => void; testID: string }) {
  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      style={styles.unknownBtn}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active }}
      accessibilityLabel="Don't know"
    >
      <View style={[styles.checkBox, active && styles.checkBoxOn]}>
        {active ? <Ionicons name="checkmark" size={12} color={colors.bg} /> : null}
      </View>
      <Text style={styles.unknownBtnText}>{"Don't know"}</Text>
    </TouchableOpacity>
  );
}

function _formatDob(d: Date): string {
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

// ----- Screen 2: Daily Vitality Focus --------------------------------------
const VITALITY: { key: VitalityFocus; labelKey: string; descKey: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "sleep_fragmentation",  labelKey: "focus.sleep",          descKey: "focus.sleepDesc",       icon: "moon-outline" },
  { key: "sinus_allergy",        labelKey: "focus.sinus",          descKey: "focus.sinusDesc",        icon: "flower-outline" },
  { key: "energy_alignment",     labelKey: "focus.energy",         descKey: "focus.energyDesc",     icon: "battery-charging-outline" },
  { key: "barometric_shifts",    labelKey: "focus.pressure",       descKey: "focus.pressureDesc",         icon: "speedometer-outline" },
  { key: "joint_comfort",        labelKey: "focus.joints",         descKey: "focus.jointsDesc",     icon: "body-outline" },
  { key: "cognitive_clarity",    labelKey: "focus.clarity",        descKey: "focus.clarityDesc",              icon: "sparkles-outline" },
  { key: "balance_stability",    labelKey: "focus.balance",        descKey: "focus.balanceDesc",           icon: "compass-outline" },
  { key: "structural_discomfort",labelKey: "focus.structure",      descKey: "focus.structureDesc",            icon: "layers-outline" },
];

const FLOW_INTENSITIES_REMOVED_FITZPATRICKS = true; void FLOW_INTENSITIES_REMOVED_FITZPATRICKS;
// Note: skin tone (Fitzpatrick) selection moved entirely to the Profile tab.

export default function Onboarding() {
  const t = useT();
  const router = useRouter();
  // Sprint Onboarding-Refresh — 4-step flow (gateway / baseline / vitality / routine).
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [gateway, setGateway] = useState<LifePhaseGateway>("unset");
  const [cycleLengthInput, setCycleLengthInput] = useState<string>("28");
  const [flowIntensity, setFlowIntensity] = useState<FlowIntensity>("unset");
  // Sprint 3 — Unified Onboarding Calendars.
  // Both DOB and Last Cycle Date use the same Date object + native
  // DateTimePicker pattern.  Both are OPTIONAL — the Skip button on the
  // baseline screen lets the user bypass the entire form and finish
  // onboarding immediately.  Missing values can be filled in later from
  // the Profile screen.
  const [dob, setDob] = useState<Date | null>(null);
  const [dobPickerOpen, setDobPickerOpen] = useState(false);
  const [lastCycleDate, setLastCycleDate] = useState<Date | null>(null);
  const [lastCyclePickerOpen, setLastCyclePickerOpen] = useState(false);
  // Sprint 9 — staged date state for the modal wheels. Required so the
  // iOS "Confirm" button commits the currently-visible date even when
  // the user never scrolled the wheel (i.e. they accepted the default).
  const [stagedDob, setStagedDob] = useState<Date>(
    new Date(new Date().getFullYear() - 30, 0, 1),
  );
  const [stagedLastCycle, setStagedLastCycle] = useState<Date>(new Date());
  const [vitality, setVitality] = useState<VitalityFocus[]>([]);
  const [sanctuary, setSanctuary] = useState(false);
  const [saving, setSaving] = useState(false);
  // Sprint 10 — explicit identity inputs at the top of the baseline step.
  const [firstName, setFirstName] = useState<string>("");
  const [lastName, setLastName] = useState<string>("");
  // "Don't know" quick answers on the baseline step (same outcome as the
  // Profile tab: no date anchor / a 28-day baseline flagged as unknown).
  const [lastCycleUnknown, setLastCycleUnknown] = useState(false);
  const [cycleLengthUnknown, setCycleLengthUnknown] = useState(false);

  const longevity = gateway === "post_menopause" || gateway === "no_active_cycle";
  const skipBaselineDate = gateway === "no_active_cycle" || gateway === "post_menopause";

  // Map the gateway fork to the legacy `life_stage` field so the rest of the
  // engine (cycle predictions, briefings, vault filters) keeps working.
  const lifeStage = useMemo<LifeStage>(() => {
    switch (gateway) {
      case "cycle":             return "active_reproductive";
      case "perimenopause":     return "perimenopause";
      case "post_menopause":    return "menopause";
      case "no_active_cycle":   return "no_periods";    // continuous baseline, no cycle UI
      default:                  return "active_reproductive";
    }
  }, [gateway]);

  // Sprint 3 — Baseline step is now fully optional.
  // Continue is enabled at all times once cycle length is sane (which it is
  // by default at 28). DOB and last-cycle date can be filled in later from
  // the Profile screen. The Skip button on this step bypasses validation
  // entirely.
  const cycleLengthNum = parseInt(cycleLengthInput, 10);
  const cycleLengthValid =
    Number.isFinite(cycleLengthNum) && cycleLengthNum >= 21 && cycleLengthNum <= 60;
  // Soft validation only — these are surfaced as hints to the user, NOT
  // gating the Continue button.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _lastCycleDateValid = lastCycleDate !== null;
  const dobAgeValid = dob !== null && _ageYears(dob) >= 13 && _ageYears(dob) <= 100;
  // `dobValid` is retained as a hint flag for the legacy validation
  // display, but is NO LONGER a precondition for `canContinue`.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _dobValid = dobAgeValid;

  // Phase 2C — Onboarding lockout fixes:
  //   * Track selector (Step 2 vitality focus): if user tries to advance
  //     without picking anything, fall back to a "balanced" default and
  //     let them through — never deadlock the nav thread.
  //   * Step 4 (routine tracks + sanctuary) silent-tracking bypass:
  //     when silentTracking is checked, the routine-tracks requirement
  //     is intentionally waived. The user just needs the sanctuary
  //     contract accepted to advance.
  const canContinue =
    (step === 0 && gateway !== "unset") ||
    (step === 1 && (cycleLengthUnknown || cycleLengthValid)) ||
    // Step 2 no longer HARD-blocks on empty vitality — the `next` handler
    // silently seeds a balanced default when the user skips selection.
    (step === 2) ||
    (step === 3 && sanctuary);

  const next = () => {
    // Phase 2C — Balanced-default fallback for Step 2 track selector.
    // If the user hasn't chosen a vitality focus, seed the profile with
    // the "balanced" baseline set so nothing about her sanctuary comes
    // out empty. She can revise these anytime in the Profile tab.
    setStep((s) => {
      if (s === 2 && vitality.length === 0) {
        // Phase 2C — Balanced default: leave the array empty so the
        // backend's default VitalityFocus list ([]) applies cleanly.
        // (Do NOT seed a synthetic string here — the backend Literal
        // enum rejects unknown values with a 422.)
        setVitality([]);
      }
      return Math.min(3, (s + 1) as 0 | 1 | 2 | 3);
    });
  };
  const back = () => setStep((s) => Math.max(0, (s - 1) as 0 | 1 | 2 | 3));

  const toggleVitality = (k: VitalityFocus) =>
    setVitality((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  // Local-date formatter — avoids the UTC drift from `toISOString().slice(0,10)`
  // which would flip the calendar day for users in negative UTC offsets past
  // midnight local time. Emits `YYYY-MM-DD` in the device's local timezone.
  const toLocalDateString = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  const finish = async () => {
    setSaving(true);
    try {
      // Fetch the current profile so we can spread it and overlay just
      // the onboarding-set fields — a user re-running onboarding (e.g.
      // "Reset Sanctuary") won't lose unrelated fields they set later
      // in Profile (skin_tone, supplements, medical additions, etc.).
      const current = await api.getProfile().catch(() => null);
      const saved = await api.updateProfile({
        ...(current || {}),
        life_stage: lifeStage,
        gateway_track: gateway,
        longevity_mode: longevity,
        vitality_focus: vitality,
        // Audio anchor times are no longer chosen during onboarding.
        routine_tracks: [],
        // Skin tone deliberately omitted — collected later in Profile if the user wants it.
        sanctuary_terms_accepted: sanctuary,
        cycle_avg_length: !cycleLengthUnknown && cycleLengthValid ? cycleLengthNum : 28,
        cycle_length_unknown: cycleLengthUnknown,
        last_period_start: lastCycleDate ? toLocalDateString(lastCycleDate) : null,
        flow_intensity: skipBaselineDate ? "unset" : flowIntensity,
        date_of_birth: dob ? toLocalDateString(dob) : null,
        // Sprint 10 — explicit identity inputs + silent-tracking opt-out.
        first_name: firstName.trim() || null,
        last_name: lastName.trim() || null,
        silent_tracking: true,
        // When the user is on a continuous-baseline / post-menopausal track,
        // route them straight into atmospheric mode so the cyclic UI hides.
        transitional_mode: gateway === "no_active_cycle",
      });
      // Keychain copy so an update or reinstall never asks for this again.
      void saveKeychainBaseline(await getUserId(), saved as unknown as Record<string, unknown>);
      await setLongevityMode(longevity);
      await saveOnboardingCache({
        completed: true,
        gateway_track: gateway,
        longevity_mode: longevity,
        vitality_focus: vitality,
        routine_tracks: [],
        fitzpatrick: "unset",
        sanctuary_terms_accepted: sanctuary,
        saved_at: new Date().toISOString(),
      });
      router.replace("/(tabs)");
    } catch {
      Alert.alert("Couldn't save your sanctuary", "Please check your connection and tap Enter Sanctuary again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View style={styles.progressRow}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.progressDot, i <= step && styles.progressDotActive]} />
          ))}
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {step === 0 && (
            <View testID="onboard-step-gateway">
              <Text style={styles.overline}>{t("onb.step1")}</Text>
              <Text style={styles.h1}>{t("onb.greeting")}</Text>
              <Text style={styles.lede}>{t("onb.oneChoice")}</Text>
              <View style={{ marginTop: 22 }}>
                {GATEWAYS.map((g) => {
                  const active = gateway === g.key;
                  return (
                    <TouchableOpacity
                      key={g.key}
                      testID={`onboard-gateway-${g.key}`}
                      activeOpacity={0.85}
                      onPress={() => setGateway(g.key)}
                      style={[styles.gatewayCard, active && styles.gatewayCardActive]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${t(g.titleKey)}. ${t(g.descKey)}`}
                      accessibilityHint="Selects this gateway track for your sanctuary"
                    >
                      <View style={[styles.gatewayIcon, active && styles.gatewayIconActive]}>
                        <Ionicons name={g.icon} size={22} color={active ? colors.primary : colors.textMuted} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.gatewayTitle}>{t(g.titleKey)}</Text>
                        <Text style={styles.gatewayDesc}>{t(g.descKey)}</Text>
                      </View>
                      <View style={[styles.radio, active && styles.radioActive]}>
                        {active ? <View style={styles.radioInner} /> : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {gateway === "post_menopause" && (
                <View style={styles.longevityNote} testID="longevity-note">
                  <Ionicons name="shield-checkmark-outline" size={14} color={colors.primary} />
                  <Text style={styles.longevityNoteText}>{t("onb.longevityActive")}</Text>
                </View>
              )}
            </View>
          )}

          {step === 1 && (
            <View testID="onboard-step-baseline">
              <Text style={styles.overline}>{t("onb.step2")}</Text>
              <Text style={styles.h1}>{t("onb.essentials")}</Text>
              <Text style={styles.lede}>{t("onb.quickRead")}</Text>

              {/* Sprint 10 — Identity inputs at the absolute top of the
                  baseline step.  First and Last Name keep the rest of the
                  app personable; both are optional but recommended. */}
              <View style={{ marginTop: 22 }}>
                <Text style={styles.fieldLabel}>{t("profile.firstName")}</Text>
                <TextInput
                  testID="onboard-first-name"
                  value={firstName}
                  onChangeText={setFirstName}
                  placeholder="e.g. Maya"
                  placeholderTextColor={colors.textFaint}
                  style={styles.fieldInput}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={40}
                />
              </View>
              <View style={{ marginTop: 14 }}>
                <Text style={styles.fieldLabel}>{t("profile.lastName")}</Text>
                <TextInput
                  testID="onboard-last-name"
                  value={lastName}
                  onChangeText={setLastName}
                  placeholder="e.g. Cohen"
                  placeholderTextColor={colors.textFaint}
                  style={styles.fieldInput}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={40}
                />
                <Text style={styles.fieldHint}>{t("onb.usedQuietly")}</Text>
              </View>

              {/* DOB — fully optional in Sprint 3.  Users can fill this in
                  later from the Profile screen.  When provided we still
                  validate the age range as a soft hint. */}
              <View style={{ marginTop: 22 }}>
                <Text style={styles.fieldLabel}>{t("onb.dobOptional")}</Text>
                <TouchableOpacity
                  testID="onboard-dob-picker"
                  activeOpacity={0.85}
                  onPress={() => setDobPickerOpen(true)}
                  style={[styles.fieldInput, styles.dobButton]}
                  accessibilityRole="button"
                  accessibilityLabel={t("onb.a11yDob")}
                >
                  <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
                  <Text style={[styles.dobValueText, !dob && { color: colors.textFaint }]}>
                    {dob ? _formatDob(dob) : "Tap to choose a date"}
                  </Text>
                </TouchableOpacity>
                <Text style={styles.fieldHint}>{t("onb.calibrateLongevity")}</Text>
              </View>

              {!skipBaselineDate ? (
                <View style={{ marginTop: 22 }}>
                  <Text style={styles.fieldLabel}>{t("onb.lastCycleOptional")}</Text>
                  <TouchableOpacity
                    testID="onboard-baseline-last-period-picker"
                    activeOpacity={0.85}
                    onPress={() => setLastCyclePickerOpen(true)}
                    style={[styles.fieldInput, styles.dobButton]}
                    accessibilityRole="button"
                    accessibilityLabel={t("onb.a11yCycle")}
                  >
                    <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
                    <Text style={[styles.dobValueText, !lastCycleDate && { color: colors.textFaint }]}>
                      {lastCycleDate ? _formatDob(lastCycleDate) : lastCycleUnknown ? "Don't know" : "Tap to choose a date"}
                    </Text>
                  </TouchableOpacity>
                  <DontKnowButton
                    testID="onboard-last-cycle-unknown"
                    active={lastCycleUnknown}
                    onPress={() => {
                      const next = !lastCycleUnknown;
                      setLastCycleUnknown(next);
                      if (next) setLastCycleDate(null);
                    }}
                  />
                  <Text style={styles.fieldHint}>
                    {lastCycleUnknown
                      ? "Solis will wait for your first logged period before predicting phases."
                      : t("onb.predictPhase")}
                  </Text>
                </View>
              ) : (
                <View style={[styles.longevityNote, { marginTop: 22 }]} testID="baseline-skip-note">
                  <Ionicons name="information-circle-outline" size={14} color={colors.primary} />
                  <Text style={styles.longevityNoteText}>{t("onb.noCycleDate")}</Text>
                </View>
              )}

              <View style={{ marginTop: 22 }}>
                <Text style={styles.fieldLabel}>{t("onb.cycleDuration")}</Text>
                <TextInput
                  testID="onboard-baseline-cycle-length"
                  value={cycleLengthUnknown ? "" : cycleLengthInput}
                  onChangeText={(v) => {
                    setCycleLengthUnknown(false);
                    setCycleLengthInput(v);
                  }}
                  placeholder={cycleLengthUnknown ? "Don't know" : "28"}
                  placeholderTextColor={colors.textFaint}
                  style={styles.fieldInput}
                  keyboardType="number-pad"
                  maxLength={2}
                />
                <DontKnowButton
                  testID="onboard-cycle-length-unknown"
                  active={cycleLengthUnknown}
                  onPress={() => setCycleLengthUnknown((v) => !v)}
                />
                <Text style={styles.fieldHint}>{cycleLengthUnknown ? BASELINE_NOTE : t("onb.cycleHint")}</Text>
              </View>

              {!skipBaselineDate ? (
                <View style={{ marginTop: 22 }}>
                  <Text style={styles.fieldLabel}>{t("onb.flowQuestion")}</Text>
                  <View style={styles.flowRow}>
                    {FLOW_INTENSITIES.map((f) => {
                      const active = flowIntensity === f.key;
                      return (
                        <TouchableOpacity
                          key={f.key}
                          testID={`onboard-baseline-flow-${f.key}`}
                          activeOpacity={0.85}
                          onPress={() => setFlowIntensity(f.key)}
                          style={[styles.flowTile, active && styles.flowTileActive]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={`${t("onb.flowQuestion")} ${t(f.labelKey)}, ${t(f.descKey)}`}
                        >
                          <Text style={[styles.flowLabel, active && { color: colors.primaryDeep }]}>
                            {t(f.labelKey)}
                          </Text>
                          <Text style={styles.flowDesc}>{t(f.descKey)}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          )}

          {step === 2 && (
            <View testID="onboard-step-vitality">
              <Text style={styles.overline}>{t("onb.step3")}</Text>
              <Text style={styles.h1}>{t("onb.attention")}</Text>
              <Text style={styles.lede}>{t("onb.pickMany")}</Text>
              <View style={styles.gridRow}>
                {VITALITY.map((v) => {
                  const active = vitality.includes(v.key);
                  return (
                    <TouchableOpacity
                      key={v.key}
                      testID={`onboard-vitality-${v.key}`}
                      activeOpacity={0.85}
                      onPress={() => toggleVitality(v.key)}
                      style={[styles.gridTile, active && styles.gridTileActive]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: active }}
                      accessibilityLabel={`${t(v.labelKey)}. ${t(v.descKey)}`}
                      accessibilityHint="Toggles this vitality focus"
                    >
                      <View style={[styles.checkBox, active && styles.checkBoxOn]}>
                        {active ? <Ionicons name="checkmark" size={12} color={colors.bg} /> : null}
                      </View>
                      <Ionicons name={v.icon} size={20} color={active ? colors.primary : colors.textMuted} />
                      <Text style={[styles.gridTitle, active && { color: colors.primaryDeep }]}>{t(v.labelKey)}</Text>
                      <Text style={styles.gridDesc}>{t(v.descKey)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.helpLine}>
                {vitality.length === 0 ? "Choose at least one." : `${vitality.length} selected`}
              </Text>
            </View>
          )}

          {step === 3 && (
            <View testID="onboard-step-routine">
              <View style={styles.sanctuaryCard} testID="onboard-sanctuary-gateway">
                <Text style={styles.sanctuaryOverline}>{t("onb.phoneSanctuary")}</Text>
                <Text style={styles.sanctuaryBody}>{t("onb.sanctuaryNote")}</Text>
                <TouchableOpacity
                  testID="onboard-sanctuary-toggle"
                  onPress={() => setSanctuary((v) => !v)}
                  style={styles.sanctuaryCheck}
                  activeOpacity={0.8}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: sanctuary }}
                  accessibilityLabel={t("onb.a11yAccept")}
                >
                  <View style={[styles.checkBox, sanctuary && styles.checkBoxOn]}>
                    {sanctuary ? <Ionicons name="checkmark" size={14} color={colors.bg} /> : null}
                  </View>
                  <Text style={styles.sanctuaryCheckText}>{t("onb.acceptLabel")}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {step > 0 ? (
            <TouchableOpacity
              testID="onboard-back"
              onPress={back}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel={t("onb.a11yBack")}
            >
              <Ionicons name="chevron-back" size={18} color={colors.textMuted} />
              <Text style={styles.backText}>{t("onb.back")}</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 80 }} />
          )}
          {/* Sprint 3 — Skip button on the baseline step (step 1).
              Lets the user bypass DOB / last-cycle / flow entirely and
              finish onboarding. Missing values can be filled in later
              from the Profile screen. Per spec: NEVER visually disabled
              — double-tap protection is handled inside finish() via the
              `saving` ref, but the button always remains active. */}
          {step === 1 ? (
            <TouchableOpacity
              testID="onboard-skip-baseline"
              onPress={() => {
                Alert.alert(
                  "Building your baseline",
                  "Solis will quantify your inputs over the next 2 to 3 months to establish an accurate personal baseline before making cycle predictions.",
                );
                // Skip the date, never the Sanctuary terms (step 3).
                setStep(3);
              }}
              style={styles.skipBtn}
              accessibilityRole="button"
              accessibilityLabel={t("onb.a11ySkip")}
            >
              <Text style={styles.skipBtnText}>{t("onb.skipForNow")}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            testID={step === 3 ? "onboard-finish" : "onboard-next"}
            onPress={step === 3 ? finish : next}
            disabled={saving || !canContinue}
            style={[styles.cta, (saving || !canContinue) && { opacity: 0.45 }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: saving || !canContinue }}
            accessibilityLabel={step === 3 ? "Enter sanctuary and finish onboarding" : "Continue to next step"}
          >
            <Text style={styles.ctaText}>
              {step === 3 ? (saving ? "Saving…" : "Enter Sanctuary") : "Continue"}
            </Text>
            <Ionicons name="arrow-forward" size={18} color={colors.bg} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* DOB picker modal — opens the platform-native spinner/calendar */}
      {dobPickerOpen ? (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={() => setDobPickerOpen(false)}
        >
          <Pressable
            style={styles.dobOverlay}
            onPress={() => setDobPickerOpen(false)}
            testID="onboard-dob-modal-backdrop"
          >
            <Pressable style={styles.dobSheet} onPress={(e) => e.stopPropagation?.()}>
              <Text style={styles.dobSheetTitle}>{t("onb.dob")}</Text>
              <DateTimePicker
                value={stagedDob}
                mode="date"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                // Sprint 6 — iOS wheel-picker dark-text patch.
                textColor={Platform.OS === "ios" ? "#1F1E1B" : undefined}
                themeVariant={Platform.OS === "ios" ? "light" : undefined}
                maximumDate={new Date()}
                minimumDate={new Date(1900, 0, 1)}
                onChange={(_e, selected) => {
                  // Sprint 9 — stage the wheel value; commit on Confirm
                  // (iOS) or onChange close (Android).
                  if (selected) setStagedDob(selected);
                  if (Platform.OS !== "ios" && selected) {
                    setDob(selected);
                    setDobPickerOpen(false);
                  }
                }}
              />
              {Platform.OS === "ios" ? (
                <TouchableOpacity
                  testID="onboard-dob-confirm"
                  onPress={() => {
                    setDob(stagedDob);
                    setDobPickerOpen(false);
                  }}
                  style={styles.dobConfirm}
                >
                  <Text style={styles.dobConfirmText}>{t("onb.confirm")}</Text>
                </TouchableOpacity>
              ) : null}
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
      {/* Sprint 3 — Last Cycle Date picker modal. Mirrors the DOB modal
          exactly so both calendars behave identically. */}
      {lastCyclePickerOpen ? (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={() => setLastCyclePickerOpen(false)}
        >
          <Pressable
            style={styles.dobOverlay}
            onPress={() => setLastCyclePickerOpen(false)}
            testID="onboard-last-period-modal-backdrop"
          >
            <Pressable style={styles.dobSheet} onPress={(e) => e.stopPropagation?.()}>
              <Text style={styles.dobSheetTitle}>{t("onb.lastCycle")}</Text>
              <DateTimePicker
                value={stagedLastCycle}
                mode="date"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                // Sprint 6 — iOS wheel-picker dark-text patch.
                textColor={Platform.OS === "ios" ? "#1F1E1B" : undefined}
                themeVariant={Platform.OS === "ios" ? "light" : undefined}
                maximumDate={new Date()}
                minimumDate={new Date(new Date().getFullYear() - 2, 0, 1)}
                onChange={(_e, selected) => {
                  if (selected) setStagedLastCycle(selected);
                  if (Platform.OS !== "ios" && selected) {
                    setLastCycleUnknown(false);
                    setLastCycleDate(selected);
                    setLastCyclePickerOpen(false);
                  }
                }}
              />
              {Platform.OS === "ios" ? (
                <TouchableOpacity
                  testID="onboard-last-period-confirm"
                  onPress={() => {
                    setLastCycleUnknown(false);
                    setLastCycleDate(stagedLastCycle);
                    setLastCyclePickerOpen(false);
                  }}
                  style={styles.dobConfirm}
                >
                  <Text style={styles.dobConfirmText}>{t("onb.confirm")}</Text>
                </TouchableOpacity>
              ) : null}
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  unknownBtn: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, alignSelf: "flex-start" },
  unknownBtnText: { color: colors.primary, fontSize: 14, fontWeight: "600" },
  safe: { flex: 1, backgroundColor: colors.bg },
  progressRow: { flexDirection: "row", paddingHorizontal: 24, paddingTop: 12, gap: 6 },
  progressDot: { flex: 1, height: 3, borderRadius: 999, backgroundColor: "rgba(42,27,20,0.08)" },
  progressDotActive: { backgroundColor: colors.primary },
  content: { padding: 24, paddingBottom: 40 },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600", marginBottom: 16 },
  h1: { color: colors.textPrimary, fontSize: 30, fontWeight: "300", lineHeight: 36, letterSpacing: -0.5, marginBottom: 12 },
  lede: { color: colors.textMuted, fontSize: 15, lineHeight: 22 },
  sectionLabel: {
    color: colors.primary, fontSize: 12, letterSpacing: 2, textTransform: "uppercase",
    marginTop: 28, marginBottom: 12, fontWeight: "600",
  },
  // Gateway cards (Step 1)
  gatewayCard: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: colors.surface, borderRadius: 18,
    borderWidth: 1, borderColor: colors.border,
    padding: 18, marginBottom: 12, minHeight: 88,
  },
  gatewayCardActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.10)" },
  gatewayIcon: {
    width: 44, height: 44, borderRadius: 999,
    backgroundColor: colors.bg, alignItems: "center", justifyContent: "center",
    marginRight: 14, borderWidth: 1, borderColor: colors.border,
  },
  gatewayIconActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.12)" },
  gatewayTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: "500", letterSpacing: 0.2 },
  gatewayDesc: { color: colors.textMuted, fontSize: 13, marginTop: 4, lineHeight: 18, fontStyle: "italic" },
  radio: {
    width: 22, height: 22, borderRadius: 999, borderWidth: 1.5,
    borderColor: "rgba(42,27,20,0.25)", alignItems: "center", justifyContent: "center",
  },
  radioActive: { borderColor: colors.primary },
  radioInner: { width: 10, height: 10, borderRadius: 999, backgroundColor: colors.primary },
  longevityNote: {
    flexDirection: "row", alignItems: "flex-start", gap: 8,
    marginTop: 8, padding: 12, borderRadius: 12,
    borderWidth: 1, borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.08)",
  },
  longevityNoteText: { flex: 1, color: colors.primaryDeep, fontSize: 12.5, lineHeight: 18 },
  // Vitality grid (Step 2)
  gridRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 18 },
  gridTile: {
    width: "48%", padding: 14, borderRadius: 14,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    minHeight: 110, gap: 6,
  },
  gridTileActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.08)" },
  gridTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", marginTop: 4 },
  gridDesc: { color: colors.textMuted, fontSize: 11, lineHeight: 15 },
  helpLine: { color: colors.textFaint, fontSize: 11, marginTop: 14, textAlign: "center" },
  // Baseline setup (Step 2)
  fieldLabel: {
    color: colors.textPrimary, fontSize: 13.5, fontWeight: "500", letterSpacing: 0.2,
    marginBottom: 8,
  },
  fieldInput: {
    backgroundColor: colors.surface, borderRadius: 12,
    borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, color: colors.textPrimary, letterSpacing: 0.4,
  },
  fieldHint: {
    color: colors.textFaint, fontSize: 11, lineHeight: 16,
    marginTop: 6, fontStyle: "italic",
  },
  flowRow: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  flowTile: {
    flex: 1, minWidth: "30%", paddingVertical: 16, paddingHorizontal: 10,
    borderRadius: 14, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, alignItems: "center", gap: 4,
  },
  flowTileActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.10)" },
  flowLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  flowDesc: { color: colors.textMuted, fontSize: 11, textAlign: "center", lineHeight: 15 },
  // DOB picker
  dobButton: { flexDirection: "row", alignItems: "center", gap: 10 },
  dobValueText: { color: colors.textPrimary, fontSize: 15, letterSpacing: 0.2, flex: 1 },
  dobOverlay: {
    flex: 1,
    backgroundColor: "rgba(20,12,8,0.45)",
    justifyContent: "flex-end",
  },
  dobSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    alignItems: "center",
  },
  dobSheetTitle: {
    color: colors.primaryDeep,
    fontSize: 11,
    letterSpacing: 1.8,
    fontWeight: "700",
    marginBottom: 8,
  },
  dobConfirm: {
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  dobConfirmText: {
    color: colors.surface,
    fontWeight: "700",
    letterSpacing: 0.6,
    fontSize: 13,
  },
  // Routine tracks (Step 3)
  trackCard: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: colors.surface, borderRadius: 16,
    borderWidth: 1, borderColor: colors.border,
    padding: 16, marginBottom: 10, gap: 12, minHeight: 76,
  },
  trackCardActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.08)" },
  trackIcon: {
    width: 36, height: 36, borderRadius: 999,
    backgroundColor: colors.bg, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: colors.border,
  },
  trackTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: "500" },
  trackDesc: { color: colors.textMuted, fontSize: 12.5, marginTop: 3, lineHeight: 17 },
  // Sprint 10 — silent-tracking opt-out card on Step 4.
  silentTrackingCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    marginTop: 16,
  },
  silentTrackingCardActive: {
    borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.08)",
  },
  silentTrackingTitle: { color: colors.textPrimary, fontSize: 14.5, fontWeight: "600" },
  silentTrackingDesc: { color: colors.textMuted, fontSize: 12.5, marginTop: 4, lineHeight: 17 },
  // Fitzpatrick styles retained for legacy reference; Profile tab now owns
  // the skin-tone selection grid.
  fitzRow: { display: "none" },
  // Sanctuary
  sanctuaryCard: {
    marginTop: 18, padding: 18, borderRadius: 18,
    borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceWarm,
  },
  sanctuaryOverline: {
    color: colors.primaryDeep, fontSize: 10, fontWeight: "700",
    letterSpacing: 2.5, textTransform: "uppercase", marginBottom: 10,
  },
  sanctuaryBody: { color: colors.textPrimary, fontSize: 14, lineHeight: 21, marginBottom: 14 },
  sanctuaryCheck: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  checkBox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 1.5,
    borderColor: colors.primary, alignItems: "center", justifyContent: "center", marginTop: 2,
  },
  checkBoxOn: { backgroundColor: colors.primary },
  sanctuaryCheckText: { flex: 1, color: colors.textMuted, fontSize: 12.5, lineHeight: 17 },
  // Footer
  footer: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12,
    borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg,
  },
  backBtn: { flexDirection: "row", alignItems: "center", padding: 8, width: 80, minHeight: 48 },
  // Sprint 3 — Skip button on the onboarding baseline step.
  skipBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "transparent",
    marginRight: 8,
    minHeight: 44,
    justifyContent: "center",
  },
  skipBtnText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "500",
    letterSpacing: 0.3,
  },
  backText: { color: colors.textMuted, fontSize: 14, marginLeft: 4 },
  cta: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: colors.primary, paddingHorizontal: 22, paddingVertical: 14,
    borderRadius: 999, gap: 8, minHeight: 48,
  },
  ctaText: { color: colors.bg, fontSize: 15, fontWeight: "600", letterSpacing: 0.3 },
});
