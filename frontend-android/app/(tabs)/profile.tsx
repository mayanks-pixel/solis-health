import { useI18n } from "@/src/lib/i18n";
import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { api, Profile, LifeStage, Diet } from "@/src/lib/api";
import { ChipGroup } from "@/src/components/ChipGroup";
import { HealthcareProfessionalModal } from "@/src/components/HealthcareProfessionalModal";
import { SKIN_SWATCH, SkinTonePicker } from "@/src/components/SkinTonePicker";
import { BiometricBaselineStep } from "@/src/components/BiometricBaselineStep";
import { BaselineOriginCard as _BaselineOriginCard } from "@/src/components/BaselineOriginCard";  // eslint-disable-line @typescript-eslint/no-unused-vars
import { WearableOnboardingModal as _WearableOnboardingModal } from "@/src/components/WearableOnboardingModal";  // eslint-disable-line @typescript-eslint/no-unused-vars
import { ProfileDateField } from "@/src/components/ProfileDateField";
import { Dropdown } from "@/src/components/Dropdown";
import { CycleLengthUnknownSheet, BASELINE_NOTE } from "@/src/components/CycleLengthUnknownSheet";
import { exportHistoryPdf } from "@/src/lib/history-pdf";
import { openWearableSettings } from "@/src/lib/wearable-deeplink";
import { emitHealthDataChanged } from "@/src/lib/health-events";
import { requestHealthPermissions, pullDailyBiometrics, markSynced } from "@/src/lib/health";
import { recordWearableCheck } from "@/src/lib/wearable-detect";
import { clearOnboardingCache } from "@/src/lib/onboarding-cache";
import { LocationShareCard } from "@/src/components/LocationShareCard";
import { fetchMedicalContext } from "@/src/lib/medical-context";
import { setLongevityMode } from "@/src/hooks/use-longevity-mode";

import { reportHealthSync } from "@/src/lib/health-sync-alert";
// Phase 14d — climate-archetype fallback (used when GPS permissions are denied).
const CLIMATE_ARCHETYPES: { key: string; labelKey: string; descKey: string }[] = [
  { key: "unset", labelKey: "climate.unset", descKey: "climate.unsetDesc" },
  { key: "sunny_coast", labelKey: "climate.sunny_coast", descKey: "climate.sunny_coastDesc" },
  { key: "mountainous_space", labelKey: "climate.mountainous_space", descKey: "climate.mountainous_spaceDesc" },
  { key: "humid_subtropical", labelKey: "climate.humid_subtropical", descKey: "climate.humid_subtropicalDesc" },
  { key: "temperate_urban", labelKey: "climate.temperate_urban", descKey: "climate.temperate_urbanDesc" },
  { key: "high_latitude_north", labelKey: "climate.high_latitude_north", descKey: "climate.high_latitude_northDesc" },
  { key: "arid_desert", labelKey: "climate.arid_desert", descKey: "climate.arid_desertDesc" },
];

const LIFE_STAGES: { key: LifeStage; labelKey: string }[] = [
  { key: "menarche", labelKey: "lifestage.menarche" },
  { key: "active_reproductive", labelKey: "lifestage.active_reproductive" },
  { key: "perimenopause", labelKey: "lifestage.perimenopause" },
  { key: "menopause", labelKey: "lifestage.menopause" },
];

const DIETS: { key: Diet; labelKey: string }[] = [
  { key: "omnivore", labelKey: "diet.omnivore" },
  { key: "mediterranean", labelKey: "diet.mediterranean" },
  { key: "pescatarian", labelKey: "diet.pescatarian" },
  { key: "vegetarian", labelKey: "diet.vegetarian" },
  { key: "vegan", labelKey: "diet.vegan" },
  { key: "keto", labelKey: "diet.keto" },
];

export default function ProfileScreen() {
  const { setLocale, t } = useI18n();
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hpModalOpen, setHpModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const load = useCallback(async () => {
    const p = await api.getProfile();
    setProfile(p);
  }, []);

  // Phase 14b — open the Statistical History Log PDF.
  // On web: fetch the bytes with the X-User-Id header, build a blob, open
  // a new tab.  On native: hand the URL to the system browser via Linking.
  // The card below used to push to the Vault tab because this handler was
  // broken: it opened the URL in the system browser, which cannot send the
  // X-User-Id header, so the server answered 200 with an HTML "No logs found
  // yet" page. Both callers now share one implementation.
  const [exportingPdf, setExportingPdf] = useState(false);
  const onExportPdf = useCallback(async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportHistoryPdf();
    } finally {
      setExportingPdf(false);
    }
  }, [exportingPdf]);

  useEffect(() => {
    (async () => {
      try {
        await load();
      } finally {
        setLoading(false);
      }
    })();
  }, [load]);

  // Name, life stage and cycle length are read-only until "Edit Profile".
  const [editing, setEditing] = useState(false);
  const [unknownOpen, setUnknownOpen] = useState(false);
  // No Active Cycle / Menopause: cycle length + start date don't apply.
  const cycling = !!profile && !["no_periods", "menopause"].includes(profile.life_stage);
  // Controlled name drafts: saved on blur and on Done (onEndEditing never
  // fires on web, and Done unmounts a still-focused field).
  const [firstDraft, setFirstDraft] = useState("");
  const [lastDraft, setLastDraft] = useState("");
  const pendingNames = (): Partial<Profile> => {
    if (!profile) return {};
    const u: Partial<Profile> = {};
    const f = firstDraft.trim();
    const l = lastDraft.trim();
    if (f !== (profile.first_name || "")) u.first_name = f || null;
    if (l !== (profile.last_name || "")) u.last_name = l || null;
    return u;
  };
  const commitNames = () => {
    const u = pendingNames();
    if (Object.keys(u).length) void save(u);
  };
  const toggleEditing = () => {
    if (editing) commitNames();
    else {
      setFirstDraft(profile?.first_name ?? "");
      setLastDraft(profile?.last_name ?? "");
    }
    setEditing((e) => !e);
  };

  const save = async (updates: Partial<Profile>) => {
    if (!profile) return;
    // Snapshot pre-save state so we can roll back on a 422 / network blip.
    const before = profile;
    const merged = { ...profile, ...updates } as Profile;
    setProfile(merged);
    setSaving(true);
    try {
      const saved = await api.updateProfile(merged);
      setProfile(saved);
      // Condition chips on Today/Vault read this; refresh once the save landed.
      if ("pathology" in updates || "pharma" in updates) void fetchMedicalContext(true);
      // A life-stage change re-derives longevity mode server-side; push it to
      // every mounted tab so none keeps the old stage's layout.
      if ("life_stage" in updates) await setLongevityMode(Boolean(saved.longevity_mode));
    } catch (e) {
      // Sprint 6 — schema-drift hardening. If PUT /api/profile returns
      // 422 (e.g. a new field shipped with a typo or the LLM model
      // produced an out-of-enum value) the previous code wedged the
      // entire screen because `merged` stayed in local state and every
      // subsequent save kept re-posting the bad payload.
      // Now: roll back to the pre-save snapshot and surface a quiet
      // alert. The user can retry without reloading.
      setProfile(before);
      Alert.alert(
        "Couldn't save that change",
        e instanceof Error ? e.message : String(e),
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmReset = () => {
    Alert.alert(
      "Reset all data?",
      "This deletes your profile, logs, and biometric history on this device.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset",
          style: "destructive",
          onPress: async () => {
            await api.reset();
            await clearOnboardingCache();
            await setLongevityMode(false);
            router.replace("/onboarding");
          },
        },
      ]
    );
  };

  // Phase 14d-Final Sprint A — Reset Sanctuary (testing utility).
  // Clears local onboarding cache + longevity flag and re-routes to the
  // 3-screen rebuild without touching server-stored history. Useful for
  // QA cycles and re-triggering the gateway fork.
  const resetSanctuary = () => {
    Alert.alert(
      "Reset Sanctuary?",
      "Returns you to the 3-screen onboarding flow. Your logs, biometrics and conversations stay encrypted on this phone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset Sanctuary",
          style: "destructive",
          onPress: async () => {
            await clearOnboardingCache();
            await setLongevityMode(false);
            // Soft-flip the onboarded flag so /index.tsx routes back to onboarding.
            // Full-object merge — historical backend bug would wipe any field
            // not present in the payload; spread the current profile before
            // overlaying the two changed fields.
            try {
              const current = await api.getProfile().catch(() => null);
              await api.updateProfile({
                ...(current || {}),
                gateway_track: "unset",
                longevity_mode: false,
              });
            } catch { /* non-fatal */ }
            router.replace("/onboarding");
          },
        },
      ]
    );
  };

  if (loading || !profile) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 140 }}>
        <Text style={styles.overline}>{t("profile.title")}</Text>
        <Text style={styles.h1}>{profile.name?.trim() ? `Hello, ${profile.name}` : "Verify Your Personal Baseline"}</Text>
        <Text style={styles.lede}>{t("profile.lede")}</Text>

        <TouchableOpacity
          testID="profile-edit-toggle"
          onPress={toggleEditing}
          style={[styles.editBtn, editing && styles.editBtnOn]}
          accessibilityRole="button"
        >
          <Ionicons name={editing ? "checkmark" : "create-outline"} size={16} color={editing ? colors.surface : colors.primary} />
          <Text style={[styles.editBtnText, editing && { color: colors.surface }]}>
            {editing ? "Done" : "Edit Profile"}
          </Text>
        </TouchableOpacity>

        {!editing ? (
          <View testID="profile-static">
            <View style={styles.nameRow}>
              <StaticField testID="profile-static-first-name" label={t("profile.firstName")} value={profile.first_name || "—"} />
              <StaticField testID="profile-static-last-name" label={t("profile.lastName")} value={profile.last_name || "—"} />
            </View>
            <StaticField
              testID="profile-static-life-stage"
              label={t("profile.lifeStage")}
              value={t(`lifecard.${profile.life_stage}`)}
            />
            {cycling ? <StaticField
              testID="profile-static-cycle-length"
              label="Average cycle length"
              value={profile.cycle_length_unknown ? "Not sure yet · 28-day baseline" : `${profile.cycle_avg_length} days`}
              hint={profile.cycle_length_unknown ? BASELINE_NOTE : undefined}
            /> : null}
          </View>
        ) : (
        <>
        {/* Sprint 10 — Identity inputs at the absolute top of profile.
            Edits are pushed on blur (not on every keystroke) so the
            engine doesn't churn while the user is mid-typing.  The legacy
            `name` field is rebuilt server-side from first + last. */}
        <View style={styles.nameRow}>
          <View style={styles.nameField}>
            <Text style={styles.fieldLabel}>{t("profile.firstName")}</Text>
            <TextInput
              testID="profile-first-name"
              value={firstDraft}
              onChangeText={setFirstDraft}
              onBlur={commitNames}
              placeholder="e.g. Maya"
              placeholderTextColor={colors.textFaint}
              style={styles.fieldInput}
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={40}
            />
          </View>
          <View style={styles.nameField}>
            <Text style={styles.fieldLabel}>{t("profile.lastName")}</Text>
            <TextInput
              testID="profile-last-name"
              value={lastDraft}
              onChangeText={setLastDraft}
              onBlur={commitNames}
              placeholder="e.g. Cohen"
              placeholderTextColor={colors.textFaint}
              style={styles.fieldInput}
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={40}
            />
          </View>
        </View>

        {/* Phase 2C · Item — align with the Step-1 onboarding subtext copy
            so the profile edit view uses identical language + subtext. */}
        <Dropdown<LifeStage>
          testIDPrefix="profile-life-stage"
          label={t("profile.lifeStage")}
          value={profile.life_stage}
          onChange={(v) => save({ life_stage: v })}
          options={[
            { value: "menarche",            label: t("lifecard.menarche"),                             description: t("lifecard.menarcheDesc") },
            { value: "active_reproductive", label: t("lifecard.active_reproductive"),                        description: t("lifecard.active_reproductiveDesc") },
            { value: "perimenopause",       label: t("lifecard.perimenopause"),                         description: t("lifecard.perimenopauseDesc") },
            { value: "menopause",           label: t("lifecard.menopause"), description: t("lifecard.menopauseDesc") },
            { value: "no_periods",          label: t("lifecard.no_periods"), description: t("lifecard.no_periodsDesc") },
          ]}
        />
        {cycling ? (<>
        <CycleLengthField
          value={profile.cycle_avg_length}
          onSave={(days) => save({ cycle_avg_length: days, cycle_length_unknown: false })}
        />
        <TouchableOpacity
          testID="profile-cycle-unknown"
          onPress={() => setUnknownOpen(true)}
          style={styles.unknownBtn}
          accessibilityRole="button"
        >
          <Ionicons name="help-circle-outline" size={16} color={colors.primary} />
          <Text style={styles.unknownBtnText}>Don't know my cycle length</Text>
        </TouchableOpacity>
        </>) : null}
        </>
        )}
        <CycleLengthUnknownSheet
          visible={unknownOpen}
          hasLastPeriod={!!profile.last_period_start}
          onClose={() => setUnknownOpen(false)}
          onDone={(u) => {
            setUnknownOpen(false);
            void save(u);
          }}
        />

        <Text style={styles.section}>{t("profile.physicalAttributes")}</Text>
        <BiometricBaselineStep
          values={{
            height_cm: profile.height_cm ?? null,
            weight_kg: profile.weight_kg ?? null,
          }}
          onChange={(next) => save({ height_cm: next.height_cm, weight_kg: next.weight_kg })}
        />

        {/* Phase 2C · Batch 5 — Wrist circumference (Anti-BMI directive).
            Drives the skeletal frame calculation which fully replaces the
            BMI framework across Solis's analytical layers. */}
        <View style={styles.wristRow}>
          <View style={styles.wristLabelCol}>
            <Text style={styles.wristLabel}>{t("profile.wrist")}</Text>
            <Text style={styles.wristHint}>{t("profile.wristHint")}</Text>
          </View>
          <View style={styles.wristInputWrap}>
            <TextInput
              testID="profile-wrist-cm"
              value={profile.wrist_circumference_cm != null ? String(profile.wrist_circumference_cm) : ""}
              onChangeText={(txt) => {
                const cleaned = txt.replace(/[^0-9.]/g, "");
                const asNum = cleaned === "" ? null : parseFloat(cleaned);
                if (asNum === null || (!isNaN(asNum) && asNum >= 0 && asNum < 40)) {
                  save({ wrist_circumference_cm: asNum } as Partial<Profile>);
                }
              }}
              placeholder="—"
              placeholderTextColor={colors.textFaint}
              keyboardType="decimal-pad"
              style={styles.wristInput}
            />
            <Text style={styles.wristUnit}>cm</Text>
          </View>
        </View>
        {(() => {
          const wc = profile.wrist_circumference_cm;
          if (wc == null || wc <= 0) return null;
          const frame = wc < 14.0 ? "small" : wc <= 15.5 ? "medium" : "large";
          return (
            <Text testID="profile-frame-readout" style={styles.frameReadout}>
              Skeletal frame · <Text style={{ color: colors.primary, fontWeight: "700" }}>{frame} bone architecture</Text>
            </Text>
          );
        })()}

        {/* Sprint 3 — Portable DOB + Last Cycle Date.
            Users who skipped these during onboarding can fill them in here
            at any time. Cleared values send null to the backend so the
            cycle engine knows to fall back to atmospheric reasoning. */}
        <Text style={styles.section}>{t("profile.cycleBaseline")}</Text>
        <ProfileDateField
          testIDPrefix="profile-dob"
          label="Date of birth"
          helper="Used to calibrate your longevity baseline."
          value={profile.date_of_birth ?? null}
          onChange={(iso) => save({ date_of_birth: iso })}
        />
        {cycling ? <ProfileDateField
          testIDPrefix="profile-last-cycle"
          label="Last cycle start date"
          helper="Helps Solis predict your next phase. Update or clear at any time."
          value={profile.last_period_start ?? null}
          onChange={(iso) => save({ last_period_start: iso })}
          minDate={new Date(new Date().getFullYear() - 2, 0, 1)}
        /> : null}

        <Text style={styles.section}>{t("profile.pathology")}</Text>
        <ChipGroup
          title=""
          testIDPrefix="path"
          options={[
            { key: "pcos", label: t("pathology.pcos") },
            { key: "endometriosis", label: t("pathology.endometriosis") },
            { key: "adenomyosis", label: t("pathology.adenomyosis") },
            { key: "fibroids", label: t("pathology.fibroids") },
            { key: "thyroid_dysfunction", label: t("pathology.thyroid") },
            { key: "poi", label: t("pathology.poi") },
            { key: "pmdd", label: t("pathology.pmdd") },
            { key: "hypothalamic_amenorrhea", label: t("pathology.ha") },
          ]}
          values={{
            pcos: profile.pathology.pcos,
            endometriosis: profile.pathology.endometriosis,
            adenomyosis: profile.pathology.adenomyosis,
            fibroids: profile.pathology.fibroids,
            thyroid_dysfunction: profile.pathology.thyroid_dysfunction,
            poi: profile.pathology.poi,
            pmdd: profile.pathology.pmdd,
            hypothalamic_amenorrhea: profile.pathology.hypothalamic_amenorrhea,
          }}
          onToggle={(k) =>
            save({
              pathology: {
                ...profile.pathology,
                [k]: !profile.pathology[k as keyof typeof profile.pathology],
              },
            })
          }
        />

        <Text style={styles.section}>{t("profile.pharmaceuticals")}</Text>
        <ChipGroup
          title=""
          testIDPrefix="pharma"
          options={[
            { key: "anticoagulants", label: t("pharma.anticoagulants") },
            { key: "hormonal_contraceptives", label: t("pharma.hormonal_contraceptives") },
            { key: "thyroid_medication", label: t("pharma.thyroid_medication") },
          ]}
          values={{
            anticoagulants: profile.pharma.anticoagulants,
            hormonal_contraceptives: profile.pharma.hormonal_contraceptives,
            thyroid_medication: profile.pharma.thyroid_medication,
          }}
          onToggle={(k) => {
            if (k === "hrt") return;
            save({
              pharma: {
                ...profile.pharma,
                [k]: !profile.pharma[k as "anticoagulants" | "hormonal_contraceptives" | "thyroid_medication"],
              },
            });
          }}
        />

        {/* Sprint 1 Punch-list — Contraception subtype matrix.
            Independent of `pharma.hormonal_contraceptives` so the user can
            keep the umbrella toggle on while flipping modalities. */}
        <Text style={styles.section}>{t("profile.contraception")}</Text>
        <ChipGroup
          title=""
          testIDPrefix="contraception"
          options={[
            { key: "pill", label: t("contraception.pill") },
            { key: "injection", label: t("contraception.injection") },
            { key: "iud_coil", label: t("contraception.iud_coil") },
            { key: "implant", label: t("contraception.implant") },
          ]}
          values={{
            pill: profile.contraception?.pill ?? false,
            injection: profile.contraception?.injection ?? false,
            iud_coil: profile.contraception?.iud_coil ?? false,
            implant: profile.contraception?.implant ?? false,
          }}
          onToggle={(k) =>
            save({
              contraception: {
                ...(profile.contraception ?? { pill: false, injection: false, iud_coil: false, implant: false }),
                [k]: !(profile.contraception?.[k as "pill" | "injection" | "iud_coil" | "implant"] ?? false),
              },
            })
          }
        />

        {/* Sprint 1 Punch-list — Surgical interventions.
            `surgical.hrt_active` is THE canonical boolean the backend
            HRT hard-gate consults on every chat round-trip. */}
        <Text style={styles.section}>{t("profile.surgical")}</Text>
        <Text style={styles.overrideHint} testID="biological-overrides-hint">
          Biological overrides: HRT replaces natural cycle prediction with your HRT baseline; a hysterectomy hides bleeding and ovulation prompts. Insights charts stay fully available.
        </Text>
        <ChipGroup
          title=""
          testIDPrefix="surgical"
          options={[
            { key: "vasectomy", label: t("surgical.vasectomy") },
            { key: "hysterectomy", label: t("surgical.hysterectomy") },
            { key: "hrt_active", label: t("surgical.hrt_active") },
          ]}
          values={{
            vasectomy: profile.surgical?.vasectomy ?? false,
            hysterectomy: profile.surgical?.hysterectomy ?? false,
            hrt_active: profile.surgical?.hrt_active ?? false,
          }}
          onToggle={(k) =>
            save({
              surgical: {
                ...(profile.surgical ?? { vasectomy: false, hysterectomy: false, hrt_active: false }),
                [k]: !(profile.surgical?.[k as "vasectomy" | "hysterectomy" | "hrt_active"] ?? false),
              },
            })
          }
        />

        {/* Skin tone: the user picks their Fitzpatrick type from a list. This
            replaced a camera "forearm scan" that never classified anything on
            iOS (it pre-selected Type III). The type feeds the backend's
            daily_sun_battery_target_minutes() calculation. */}
        <Text style={styles.section}>{t("profile.skinTone")}</Text>
        {profile.fitzpatrick !== "unset" ? (
          <View style={styles.fitzCurrentRow}>
            <View style={styles.fitzCurrentLeft}>
              <View style={[styles.fitzCurrentSwatch, { backgroundColor: SKIN_SWATCH[profile.fitzpatrick] }]} />
              <View>
                <Text style={styles.fitzCurrentTitle}>{t("skinTone.typeLabel", { type: profile.fitzpatrick })}</Text>
                <Text style={styles.fitzCurrentDesc}>{t(`skinTone.desc${profile.fitzpatrick}`)}</Text>
              </View>
            </View>
            <TouchableOpacity
              testID="profile-change-skin-tone"
              onPress={() => setScannerOpen(true)}
              style={styles.fitzRescanBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="color-palette-outline" size={14} color={colors.primary} />
              <Text style={styles.fitzRescanText}>{t("profile.rescan")}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            testID="profile-open-skin-tone"
            onPress={() => setScannerOpen(true)}
            style={styles.fitzOpenBtn}
            activeOpacity={0.85}
          >
            <Ionicons name="color-palette-outline" size={18} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.fitzOpenTitle}>{t("profile.calibrateSkin")}</Text>
              <Text style={styles.fitzOpenDesc}>{t("skinTone.pickerHint")}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
        {scannerOpen ? (
          <View style={styles.scannerInline}>
            <SkinTonePicker
              initialFitz={profile.fitzpatrick}
              onCancel={() => setScannerOpen(false)}
              onConfirm={(fitz) => {
                save({ fitzpatrick: fitz });
                setScannerOpen(false);
              }}
            />
          </View>
        ) : null}

        {/* Sprint 6 — Rule of Three: Dietary Profile is now a collapsed
            multi-select dropdown (independent of the legacy single-select
            `diet` field, which we keep auto-synced from the first pick). */}
        <Dropdown<"standard" | "plant_based" | "soy_free" | "gluten_free" | "dairy_free" | "alkaline_living">
          testIDPrefix="profile-dietary"
          label="Dietary Profile"
          multi
          value={(profile.dietary_profile ?? []) as Array<"standard" | "plant_based" | "soy_free" | "gluten_free" | "dairy_free" | "alkaline_living">}
          onChange={(next) => {
            // Sprint 6 bug fix — only persist the new multi-select field.
            // The legacy `diet` literal is a strict Pydantic enum
            // (omnivore/vegetarian/vegan/pescatarian/keto/mediterranean)
            // which does NOT overlap with the Sprint 6 dietary_profile
            // vocabulary. Writing the new vocabulary into `diet` returns
            // 422 and was bricking the entire profile screen until reload.
            // We leave `profile.diet` untouched so existing reasoning
            // paths keep their value.
            save({ dietary_profile: next } as Partial<Profile>);
          }}
          options={[
            { value: "standard",        label: t("supppref.standard") },
            { value: "plant_based",     label: t("supppref.plant_based") },
            { value: "soy_free",        label: t("supppref.soy_free") },
            { value: "gluten_free",     label: t("supppref.gluten_free") },
            { value: "dairy_free",      label: t("supppref.dairy_free") },
            { value: "alkaline_living", label: t("supppref.alkaline_living") },
          ]}
        />

        {/* Phase 2C — Gastrointestinal Context now MULTI-SELECT.
            Overlapping realities (IBS + H.pylori + chronic bloating
            simultaneously) can all be checked. Celiac cross-wires to
            auto-check + lock "Gluten-Free" in the Dietary Profile. */}
        <Dropdown<"none" | "h_pylori_low_acid" | "sibo" | "celiac" | "ibs" | "chronic_bloating">
          testIDPrefix="profile-gi-context"
          label="Gastrointestinal Context"
          multi
          value={(profile.gastrointestinal_contexts ?? ([] as Array<"none" | "h_pylori_low_acid" | "sibo" | "celiac" | "ibs" | "chronic_bloating">)) as Array<"none" | "h_pylori_low_acid" | "sibo" | "celiac" | "ibs" | "chronic_bloating">}
          onChange={(next) => {
            // Persist the multi-select. Also mirror the first non-"none"
            // entry into the legacy single-select for back-compat.
            const primary = (next.find((v) => v !== "none") ?? "none") as
              | "none" | "h_pylori_low_acid" | "sibo" | "celiac" | "ibs" | "chronic_bloating";
            const patch: Partial<Profile> = {
              gastrointestinal_contexts: next,
              gastrointestinal_context: primary,
            } as Partial<Profile>;
            // Phase 2C — Celiac → Gluten-Free cross-wire lock.
            // If Celiac is present, ensure Gluten-Free is on the dietary
            // profile so downstream nutrition guidance is always safe.
            if (next.includes("celiac")) {
              const cur = (profile.dietary_profile ?? []) as Array<"standard" | "plant_based" | "soy_free" | "gluten_free" | "dairy_free" | "alkaline_living">;
              if (!cur.includes("gluten_free")) {
                (patch as { dietary_profile?: unknown }).dietary_profile = [...cur, "gluten_free"];
              }
            }
            save(patch);
          }}
          options={[
            { value: "none",              label: t("common.none") },
            { value: "h_pylori_low_acid", label: t("gut.h_pylori_low_acid") },
            { value: "sibo",              label: t("gut.sibo") },
            { value: "celiac",            label: t("gut.celiac") },
            { value: "ibs",               label: t("gut.ibs") },
            { value: "chronic_bloating",  label: t("gut.chronic_bloating") },
          ]}
        />

        {/* Sprint 6 — Rule of Three: NEW Dermatological Context dropdown. */}
        <Dropdown<"none" | "psoriasis" | "eczema_dermatitis" | "hormonal_acne" | "melasma">
          testIDPrefix="profile-derma-context"
          label="Dermatological Context"
          value={(profile.dermatological_context ?? "none") as "none" | "psoriasis" | "eczema_dermatitis" | "hormonal_acne" | "melasma"}
          onChange={(v) => save({ dermatological_context: v } as Partial<Profile>)}
          options={[
            { value: "none",              label: t("common.none") },
            { value: "psoriasis",         label: t("skin.psoriasis") },
            { value: "eczema_dermatitis", label: t("skin.eczema_dermatitis") },
            { value: "hormonal_acne",     label: t("skin.hormonal_acne") },
            { value: "melasma",           label: t("skin.melasma") },
          ]}
        />

        {/* Phase 2C — Legacy "Sensitivities & Exclusions" section removed.
            Dietary Profile above already covers gluten-free / dairy-free /
            nut-free contexts as first-class multi-select options. */}

        <Text style={styles.section}>{t("profile.supplements")}</Text>
        <ChipGroup
          title=""
          testIDPrefix="supp"
          options={[
            { key: "magnesium_glycinate", label: t("supp.magnesium_glycinate") },
            { key: "magnesium_malate", label: t("supp.magnesium_malate") },
            { key: "myo_inositol", label: t("supp.myo_inositol") },
            { key: "omega3_fish", label: t("supp.omega3_fish") },
            { key: "omega3_algae", label: t("supp.omega3_algae") },
            { key: "vitex", label: t("supp.vitex") },
            { key: "vitamin_d3", label: t("supp.vitamin_d3") },
            { key: "vitamin_b6", label: t("supp.vitamin_b6") },
          ]}
          values={{
            magnesium_glycinate: profile.supplements.magnesium_glycinate,
            magnesium_malate: profile.supplements.magnesium_malate,
            myo_inositol: profile.supplements.myo_inositol,
            omega3_fish: profile.supplements.omega3_fish,
            omega3_algae: profile.supplements.omega3_algae,
            vitex: profile.supplements.vitex,
            vitamin_d3: profile.supplements.vitamin_d3,
            vitamin_b6: profile.supplements.vitamin_b6,
          }}
          onToggle={(k) =>
            save({
              supplements: {
                ...profile.supplements,
                [k]: !profile.supplements[k as keyof typeof profile.supplements],
              },
            })
          }
        />

        <Text style={styles.section}>{t("profile.languageOverride")}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 10, lineHeight: 18 }}>
          🌐 Bypasses your device keyboard. Sets the Solis voice + UI to this language.
        </Text>
        <View style={styles.stageRow}>
          {[
            { k: "", label: t("common.system") },
            { k: "en-US", label: "English" },
            { k: "es-ES", label: "Español" },
            { k: "fr-FR", label: "Français" },
            { k: "pt-BR", label: "Português" },
            { k: "de-DE", label: "Deutsch" },
            { k: "it-IT", label: "Italiano" },
            { k: "hi-IN", label: "हिन्दी" },
            { k: "zh-CN", label: "中文" },
            { k: "tl-PH", label: "Tagalog" },
          ].map((l) => {
            const active = (profile.locale || "") === l.k;
            return (
              <TouchableOpacity
                key={l.k || "system"}
                testID={`locale-${l.k || "system"}`}
                onPress={() => {
                  // Switch the interface right now, then persist. Before this,
                  // the chip only wrote profile.locale -- which steered Solis's
                  // replies and voice while every label stayed English.
                  setLocale(l.k || null);
                  save({ locale: l.k || null });
                }}
                style={[styles.stageChip, active && styles.stageChipActive]}
              >
                <Text style={[styles.stageText, active && styles.stageTextActive]}>{l.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {saving ? <Text style={styles.savingText}>{t("common.saving")}</Text> : null}

        <View style={styles.aboutCard} testID="about-card">
          <Ionicons name="shield-half-outline" size={16} color={colors.primary} />
          <Text style={styles.aboutText}>{t("profile.dataNote")}</Text>
        </View>

        <LocationShareCard />

        {/* Phase 14d — Climate archetype fallback (used when GPS is denied) */}
        <Text style={styles.section}>{t("profile.localClimate")}</Text>
        <Text style={[styles.lede, { marginTop: -4, marginBottom: 10 }]}>{t("profile.climateHint")}</Text>
        <View style={styles.climateList} testID="climate-archetype-list">
          {CLIMATE_ARCHETYPES.map((c) => {
            const active = (profile?.climate_archetype ?? "unset") === c.key;
            return (
              <TouchableOpacity
                key={c.key}
                testID={`climate-${c.key}`}
                onPress={() => save({ climate_archetype: c.key as Profile["climate_archetype"] })}
                style={[styles.climateRow, active && styles.climateRowActive]}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t(c.labelKey)}
              >
                <View style={[styles.radioDot, active && styles.radioDotActive]}>
                  {active ? <View style={styles.radioDotInner} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.climateLabel}>{t(c.labelKey)}</Text>
                  <Text style={styles.climateDesc}>{t(c.descKey)}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Sprint 1 Punch-list — Connect Wearable card.
            Deep-links to the OS Health configuration surface. Real data
            read remains scoped to a separate native-build sprint. */}
        <Text style={styles.section}>{t("profile.wearableDevice")}</Text>
        <TouchableOpacity
          testID="profile-connect-wearable"
          onPress={() => {
            // Bug 1 fix — request permissions, read HealthKit / Health Connect,
            // push to the backend, record the sync, THEN open the OS Health app.
            // Mirrors settings.tsx > runHealthSync.
            void (async () => {
              try {
                const perm = await requestHealthPermissions();
                if (!perm.granted) {
                  openWearableSettings().catch(() => {});
                  Alert.alert(
                    "Solis can't reach your Health data yet",
                    perm.reason ||
                      "Please allow Solis access under your device's Health settings and try again.",
                  );
                  return;
                }
                const rows = await pullDailyBiometrics(14);
                // Was any of it from a wearable? (no extra native call)
                if (rows) await recordWearableCheck(rows).catch(() => undefined);
                if (!rows) {
                  openWearableSettings().catch(() => {});
                  Alert.alert(
                    "Native build required",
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
                  emitHealthDataChanged();
                  inserted = res.inserted;
                  updated = res.updated;
                }
                await markSynced(new Date());
                openWearableSettings().catch(() => {});
                reportHealthSync(t, { pulled: rows.length, inserted, updated });
              } catch (e) {
                Alert.alert(
                  "Sync failed",
                  e instanceof Error ? e.message : "Unknown error — try again in a moment.",
                );
              }
            })();
          }}
          style={styles.fitzOpenBtn}
          activeOpacity={0.85}
        >
          <Ionicons name="watch-outline" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.fitzOpenTitle}>
              {Platform.OS === "android" ? "Open Health Connect" : "Open Apple Health"}
            </Text>
            <Text style={styles.fitzOpenDesc}>{t("profile.wearableHint")}</Text>
          </View>
          <Ionicons name="open-outline" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        {/* Phase 2C · Batch 4 — HCP export + info cards MOVED from here
            to the Vault tab (see /(tabs)/vault.tsx footer). Profile view
            is now strictly focused on user settings + physical attributes.
            Bug fix: users reading old app copy still expected the PDF
            export here, so we surface a clear pointer card that deep-links
            to the Vault tab and its "Produce Summary for Health
            Professional" CTA. Prevents a dead end. */}
        <TouchableOpacity
          testID="profile-hcp-pointer"
          onPress={onExportPdf}
          disabled={exportingPdf}
          style={[styles.hcpPointerBtn, exportingPdf && { opacity: 0.6 }]}
          activeOpacity={0.85}
        >
          <Ionicons name="document-text-outline" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.hcpPointerTitle}>{t("profile.hcpPdf")}</Text>
            <Text style={styles.hcpPointerDesc}>{t(exportingPdf ? "profile.pdfBuilding" : "profile.pdfExport")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity
          testID="reset-sanctuary-btn"
          onPress={resetSanctuary}
          onLongPress={resetSanctuary}
          style={styles.sanctuaryResetBtn}
          activeOpacity={0.85}
        >
          <Ionicons name="refresh-circle-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.sanctuaryResetTitle}>{t("profile.resetSanctuary")}</Text>
            <Text style={styles.sanctuaryResetDesc}>{t("profile.resetHint")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </TouchableOpacity>


        <TouchableOpacity
          testID="reset-btn"
          onPress={confirmReset}
          style={styles.resetBtn}
        >
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
          <Text style={styles.resetText}>{t("profile.resetAll")}</Text>
        </TouchableOpacity>
      </ScrollView>

      <HealthcareProfessionalModal
        visible={hpModalOpen}
        onClose={() => setHpModalOpen(false)}
        onExportPdf={onExportPdf}
      />
    </SafeAreaView>
  );
}

/** Average cycle length in days (21–60, same as onboarding). Saves on blur; invalid input is
 * rejected with an inline message instead of being silently clamped. */
function StaticField({ label, value, hint, testID }: { label: string; value: string; hint?: string; testID: string }) {
  return (
    <View style={styles.staticCard} testID={testID}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.staticValue}>{value}</Text>
      {hint ? <Text style={styles.staticHint}>{hint}</Text> : null}
    </View>
  );
}

function CycleLengthField({ value, onSave }: { value?: number; onSave: (days: number) => void }) {
  const [text, setText] = useState(String(value ?? 28));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(String(value ?? 28)), [value]);
  const commit = () => {
    const n = Number(text.trim());
    if (!Number.isInteger(n) || n < 21 || n > 60) {
      setError("Enter a whole number of days between 21 and 60.");
      return;
    }
    setError(null);
    if (n !== value) onSave(n);
  };
  return (
    <View style={{ marginTop: 16 }} testID="profile-cycle-length">
      <Text style={styles.fieldLabel}>Average cycle length (days)</Text>
      <TextInput
        testID="profile-cycle-length-input"
        value={text}
        onChangeText={setText}
        onEndEditing={commit}
        onBlur={commit}
        keyboardType="number-pad"
        maxLength={2}
        style={styles.fieldInput}
        placeholder="28"
        placeholderTextColor={colors.textFaint}
      />
      <Text style={{ fontSize: 12, color: error ? colors.danger : colors.textMuted, marginTop: 6 }}>
        {error ?? "Day 1 of one period to day 1 of the next. Solis uses this to place your phases."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600" },
  h1: { color: colors.textPrimary, fontSize: 28, fontWeight: "300", marginTop: 8, letterSpacing: -0.5 },
  lede: { color: colors.textMuted, fontSize: 14, marginTop: 6, marginBottom: 20 },
  // Sprint 10 — First / Last Name row at the top of the profile screen.
  nameRow: { flexDirection: "row", gap: 12, marginBottom: 4 },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    marginBottom: 16,
  },
  editBtnOn: { backgroundColor: colors.primary },
  editBtnText: { color: colors.primary, fontSize: 14, fontWeight: "700" },
  staticCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 10,
  },
  staticValue: { color: colors.textPrimary, fontSize: 16, fontWeight: "500" },
  staticHint: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 6 },
  unknownBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, marginTop: 4 },
  unknownBtnText: { color: colors.primary, fontSize: 14, fontWeight: "600" },
  nameField: { flex: 1 },
  fieldLabel: {
    color: colors.textMuted,
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: "600",
    textTransform: "uppercase",
    marginBottom: 6,
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingVertical: Platform.OS === "ios" ? 12 : 9,
    paddingHorizontal: 12,
    fontSize: 15,
    color: colors.textPrimary,
  },
  section: { color: colors.primary, fontSize: 11, letterSpacing: 2.4, fontWeight: "600", marginTop: 22, marginBottom: 10, textTransform: "uppercase" },
  overrideHint: { color: colors.textMuted, fontSize: 12.5, lineHeight: 18, marginBottom: 10 },
  stageRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stageChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  stageChipActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.10)" },
  stageText: { color: colors.textMuted, fontSize: 12 },
  stageTextActive: { color: colors.primary, fontWeight: "600" },
  savingText: { color: colors.textFaint, fontSize: 11, marginTop: 10, textAlign: "center" },
  aboutCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginTop: 28,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  aboutText: { color: colors.textMuted, fontSize: 12, lineHeight: 19, flex: 1, marginLeft: 8 },
  resetBtn: {  flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 18,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(229,118,92,0.4)",
  },
  resetText: { color: colors.danger, fontSize: 13, fontWeight: "500" },
  // Phase 14b — PDF export card
  exportBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 18,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.10)",
  },
  exportTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: 0.2 },
  exportDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 3 },
  // Bug-fix pointer — HCP PDF now lives on the Vault tab.
  hcpPointerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceWarm,
  },
  hcpPointerTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: 0.1 },
  hcpPointerDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 3 },
  // Phase 2C · Batch 5 — Wrist / skeletal frame row (Anti-BMI).
  wristRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  wristLabelCol: {
    flex: 1,
    minWidth: 0,
    paddingRight: 6,
  },
  wristLabel: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
  },
  wristHint: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 3,
    lineHeight: 15,
  },
  wristInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minWidth: 88,
  },
  wristInput: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "700",
    textAlign: "right",
    borderBottomWidth: 1.4,
    borderBottomColor: colors.primary,
    width: 64,
    paddingBottom: 2,
    paddingTop: 0,
  },
  wristUnit: {
    color: colors.textMuted,
    fontSize: 12,
    letterSpacing: 1.5,
    textTransform: "uppercase",
  },
  frameReadout: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 8,
    marginLeft: 4,
  },
  // Phase 14d — Climate archetype radio list
  climateList: { gap: 6, marginBottom: 8 },
  climateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: 56,
  },
  climateRowActive: { borderColor: colors.primary, backgroundColor: "rgba(212,175,55,0.08)" },
  radioDot: {
    width: 20, height: 20, borderRadius: 999, borderWidth: 1.5,
    borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center",
  },
  radioDotActive: { borderColor: colors.primary },
  radioDotInner: { width: 10, height: 10, borderRadius: 999, backgroundColor: colors.primary },
  climateLabel: { color: colors.textPrimary, fontSize: 13.5, fontWeight: "600", letterSpacing: 0.2 },
  climateDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 2 },
  // Phase 14d-Final Sprint A — Reset Sanctuary
  sanctuaryResetBtn: {
    flexDirection: "row", alignItems: "center", gap: 12,
    marginTop: 18, padding: 14, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceWarm,
    minHeight: 56,
  },
  sanctuaryResetTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: 0.2 },
  sanctuaryResetDesc: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: 3 },
  // Skin tone card (Fitzpatrick type picker).
  fitzCurrentRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    padding: 14, borderRadius: 14,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    minHeight: 64, marginBottom: 6,
  },
  fitzCurrentLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  fitzCurrentSwatch: { width: 32, height: 32, borderRadius: 999, borderWidth: 1, borderColor: "rgba(0,0,0,0.08)" },
  fitzCurrentTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  fitzCurrentDesc: { color: colors.textMuted, fontSize: 11.5, marginTop: 2 },
  fitzRescanBtn: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.08)",
    minHeight: 36,
  },
  fitzRescanText: { color: colors.primaryDeep, fontSize: 11.5, fontWeight: "600", letterSpacing: 0.3 },
  fitzOpenBtn: {
    flexDirection: "row", alignItems: "center", gap: 12,
    padding: 14, borderRadius: 14,
    borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceWarm,
    minHeight: 64, marginBottom: 6,
  },
  fitzOpenTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  fitzOpenDesc: { color: colors.textMuted, fontSize: 11.5, marginTop: 2 },
  scannerInline: { marginTop: 4 },
});
