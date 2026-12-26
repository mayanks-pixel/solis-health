// Phase 2C · Batch 4 · Interactive Settings screen.
//
// Converts the previously-static Settings display into a live, functional
// control panel:
//   * Temperature unit (Celsius / Fahrenheit) — persisted to /api/profile.
//   * Distance unit (km / mi) — persisted to /api/profile.
//   * Weight unit (kg / lb) — persisted to /api/profile.
//   * HealthKit / Health Connect deep-link — taps route into the OS
//     Settings app privacy panel via `expo-linking`.
//   * Offline mode toggle — persisted locally via AsyncStorage.
//   * Telemetry consent toggle — persisted locally via AsyncStorage.
//   * Legal & Privacy — navigates to /legal.
import React, { useCallback, useEffect, useState } from "react";
import { useT } from "@/src/lib/i18n";
import { ActivityIndicator, Alert, Modal, Platform, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import * as Linking from "expo-linking";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import ScreenChrome from "@/src/components/ScreenChrome";
import BackupRestoreCard from "@/src/components/BackupRestoreCard";
import { PlanLimitsCard, PremiumVoiceGuide } from "@/src/components/SettingsPlanCards";
import { Icon } from "@/src/components/SolisIcons";
import { colors, radius, softShadow } from "@/src/theme";
import { emitHealthDataChanged } from "@/src/lib/health-events";
import { api } from "@/src/lib/api";
import type { Profile } from "@/src/lib/api";
import {
  formatLastSync,
  getLastSyncAt,
  markSynced,
  openHealthConnectSettings,
  pullDailyBiometrics,
  pushSolisSymptoms,
  requestHealthPermissions,
} from "@/src/lib/health";
import { recordWearableCheck } from "@/src/lib/wearable-detect";
import { useAuth } from "@/src/lib/auth-context";

import { reportHealthSync } from "@/src/lib/health-sync-alert";
type TempUnit = "celsius" | "fahrenheit";
type DistUnit = "km" | "mi";
type WeightUnit = "kg" | "lb";

const KEY_OFFLINE = "solis.settings.offline_mode";
const KEY_TELEMETRY = "solis.settings.telemetry_optin";

export default function SettingsScreen() {
  const t = useT();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [offlineMode, setOfflineMode] = useState<boolean>(false);
  const [telemetryOptIn, setTelemetryOptIn] = useState<boolean>(true);
  // Phase 2C · Batch 7 — Health sync state.
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [lastSyncTick, setLastSyncTick] = useState(0);

  useEffect(() => {
    void (async () => {
      const [p, om, tel, last] = await Promise.all([
        api.getProfile().catch(() => null),
        AsyncStorage.getItem(KEY_OFFLINE),
        AsyncStorage.getItem(KEY_TELEMETRY),
        getLastSyncAt(),
      ]);
      if (p) setProfile(p);
      setOfflineMode(om === "1");
      setTelemetryOptIn(tel !== "0");
      setLastSync(last);
    })();
    // Tick every minute so the "3 min ago" label stays fresh.
    const id = setInterval(() => setLastSyncTick((t) => t + 1), 60000);
    return () => clearInterval(id);
  }, []);
  void lastSyncTick;

  const patch = useCallback(async (body: Partial<Profile>) => {
    // Spread the current profile so we send the FULL object with just the
    // changed fields overlaid. Historical backend bug (fixed server-side
    // now) would wipe any field not present in the request payload — we
    // keep this defensive merge on the client so both sides are safe.
    const merged: Partial<Profile> = { ...(profile || {}), ...body };
    const next = await api.updateProfile(merged);
    setProfile(next);
  }, [profile]);

  // Phase 2C · Batch 7 — Manual "Sync Now" trigger. Pulls last 14 days
  // from HealthKit / Health Connect, POSTs to /api/health/sync, and (on
  // iOS) pushes today's Solis-logged symptoms back to HealthKit so the
  // sync is truly bidirectional.
  const runHealthSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      // 1. Explicit permission request (idempotent — iOS ignores if
      //    already granted; Android surfaces the Health Connect chooser
      //    when needed).
      const perm = await requestHealthPermissions();
      if (!perm.granted) {
        Alert.alert(
          t("today.healthUnreachableTitle"),
          perm.reason ||
            t("today.healthUnreachableBody"),
        );
        return;
      }
      // 2. Pull the last 14 days of biometrics + symptoms.
      const rows = await pullDailyBiometrics(14);
      // Was any of it from a wearable? (no extra native call)
      if (rows) await recordWearableCheck(rows).catch(() => undefined);
      if (!rows) {
        Alert.alert(
          t("today.nativeBuildRequired"),
          Platform.OS === "android"
            ? "Health Connect only works in the installed app from the Play Store or an APK build — not Expo Go or the web preview."
            : "HealthKit / Health Connect only work on a published dev/prod build — not Expo Go or the web preview.",
        );
        return;
      }
      // 3. Push into backend (routes symptoms into daily logs + BP/weight
      //    into biometrics, all with the user-priority guard).
      let inserted = 0;
      let updated = 0;
      let symptomsInserted = 0;
      if (rows.length > 0) {
        const res = await api.healthSync(rows);
        emitHealthDataChanged();
        inserted = res.inserted;
        updated = res.updated;
        symptomsInserted =
          (res as { symptoms_inserted?: number }).symptoms_inserted || 0;
      }
      // 4. Best-effort write-back — today's Solis-logged symptoms into
      //    HealthKit so the OS Sources roster sees Solis contribute.
      // Local-date helper (mirrors onboarding.tsx / ProfileDateField.tsx) —
      // avoids UTC drift when the device is in a negative offset past midnight.
      const _todayD = new Date();
      const today = `${_todayD.getFullYear()}-${String(_todayD.getMonth() + 1).padStart(2, "0")}-${String(_todayD.getDate()).padStart(2, "0")}`;
      let wrote = 0;
      try {
        const logs = await api.listLogs(2).catch(() => []);
        const todaysLog = (logs || []).find((l) => l.date === today);
        if (todaysLog && (todaysLog.symptoms || []).length > 0) {
          const pushRes = await pushSolisSymptoms([{
            date: today,
            symptoms: todaysLog.symptoms,
          }]);
          wrote = pushRes.wrote;
        }
      } catch { /* write-back is best-effort */ }
      // 5. Persist the timestamp for the UI.
      const now = new Date();
      await markSynced(now);
      setLastSync(now);
      reportHealthSync(t, {
        pulled: rows.length,
        inserted,
        updated,
        symptomsInserted,
        pushedBack: wrote,
      });
    } catch (e) {
      Alert.alert(
        t("today.syncFailed"),
        e instanceof Error ? e.message : t("today.unknownError"),
      );
    } finally {
      setSyncing(false);
    }
  }, [syncing, t]);

  const openHealthDeepLink = useCallback(async () => {
    // Phase 2C · Batch 4 — web preview guard. `Linking.openSettings` /
    // `openURL` throw on Expo Web; native builds handle them cleanly.
    if (Platform.OS === "web") {
      return;
    }
    // CRITICAL — matches WearableOnboardingModal.onOpenSettings pattern.
    // Must fire the native HealthKit init hook BEFORE the Settings deep-link,
    // otherwise iOS opens Health but Solis never appears under
    // Privacy → Health → Sources. Silent on Expo Go / web (no native module).
    try {
      await requestHealthPermissions();
    } catch {
      /* Silent: native module unavailable — deep-link still proceeds. */
    }
    if (Platform.OS === "ios") {
      // iOS system Settings → Health → Data Access & Devices → Solis.
      void Linking.openURL("x-apple-health://").catch(() => {
        void Linking.openSettings().catch(() => { /* swallow */ });
      });
    } else if (Platform.OS === "android") {
      // Android — open Health Connect itself through the library (works on
      // Android 14+ where it lives in system Settings, and on older phones
      // where it is a separate app). The old "package:" URL is not a scheme
      // Android can open, so it always fell through to Solis's app settings.
      openHealthConnectSettings();
    }
  }, []);

  return (
    <ScreenChrome title={t("settings.title")}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.heroRow}>
          <Icon.Gear size={26} color={colors.textPrimary} />
          <Text style={styles.title}>{t("drawer.settings")}</Text>
        </View>
        <Text style={styles.subtitle}>{t("settings.lede")}</Text>

        {/* Identity: email + password account */}
        <IdentityCard />

        {/* App Store Guideline 5.1.1(v) — in-app account deletion */}
        <DeleteAccountCard />

        {/* Plan allowances + upgrade, and the premium system voice guide */}
        <PlanLimitsCard />
        <PremiumVoiceGuide />

        {/* Units & Measurement */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>{t("settings.units")}</Text>
          <SegmentedRow<TempUnit>
            testID="settings-temp"
            label={t("settings.temperature")}
            value={(profile?.temperature_unit as TempUnit) || "celsius"}
            options={[
              { value: "celsius", label: "°C" },
              { value: "fahrenheit", label: "°F" },
            ]}
            onChange={(v) => patch({ temperature_unit: v } as Partial<Profile>)}
          />
          <SegmentedRow<DistUnit>
            testID="settings-dist"
            label={t("settings.distance")}
            value={(profile?.distance_unit as DistUnit) || "km"}
            options={[
              { value: "km", label: "km" },
              { value: "mi", label: "mi" },
            ]}
            onChange={(v) => patch({ distance_unit: v } as Partial<Profile>)}
          />
          <SegmentedRow<WeightUnit>
            testID="settings-weight"
            label={t("settings.weight")}
            value={(profile?.weight_unit as WeightUnit) || "kg"}
            options={[
              { value: "kg", label: "kg" },
              { value: "lb", label: "lb" },
            ]}
            onChange={(v) => patch({ weight_unit: v } as Partial<Profile>)}
            last
          />
        </View>

        {/* Sync & Privacy */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>{t("settings.syncPrivacy")}</Text>
          <TouchableOpacity
            testID="settings-healthkit"
            style={styles.row}
            onPress={openHealthDeepLink}
            accessibilityRole="link"
            accessibilityLabel={Platform.OS === "ios" ? "Open Apple Health" : "Open Health Connect"}
          >
            <Text style={styles.rowLabel}>
              {Platform.OS === "ios" ? "Apple HealthKit" : "Health Connect"}
            </Text>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>{t("settings.open")}</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </View>
          </TouchableOpacity>
          {/* Phase 2C · Batch 7 — Bidirectional Sync Now. Pulls the last
              14 days of BBT/RHR/HRV/BP/weight/symptoms and pushes today's
              Solis-logged symptoms back to HealthKit (iOS). Health Connect
              on Android reads all vitals but skips symptoms (no schema). */}
          <TouchableOpacity
            testID="settings-health-sync-now"
            style={styles.row}
            onPress={runHealthSync}
            disabled={syncing}
            accessibilityRole="button"
            accessibilityLabel={Platform.OS === "ios" ? "Sync now with Apple Health" : "Sync now with Health Connect"}
            accessibilityState={{ disabled: syncing }}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>{t("settings.syncNow")}</Text>
              <Text
                style={[styles.rowValue, { marginTop: 2 }]}
                testID="settings-health-last-sync"
              >
                {formatLastSync(lastSync)}
              </Text>
            </View>
            <View style={styles.rowRight}>
              {syncing ? (
                <ActivityIndicator color={colors.primary} size="small" />
              ) : (
                <Ionicons name="sync-outline" size={18} color={colors.primary} />
              )}
            </View>
          </TouchableOpacity>
          <ToggleRow
            testID="settings-offline"
            label={t("settings.offlineMode")}
            value={offlineMode}
            onChange={async (v) => {
              setOfflineMode(v);
              await AsyncStorage.setItem(KEY_OFFLINE, v ? "1" : "0");
            }}
          />
          <ToggleRow
            testID="settings-telemetry"
            label={t("settings.telemetry")}
            value={telemetryOptIn}
            onChange={async (v) => {
              setTelemetryOptIn(v);
              await AsyncStorage.setItem(KEY_TELEMETRY, v ? "1" : "0");
            }}
            last
          />
        </View>

        {/* Encrypted Snapshot backups (signed-in accounts) */}
        <BackupRestoreCard />

        {/* Legal & Privacy */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>{t("settings.legal")}</Text>
          <TouchableOpacity
            testID="settings-legal"
            style={[styles.row, styles.rowLast]}
            onPress={() => router.push("/legal")}
            accessibilityRole="link"
          >
            <Text style={styles.rowLabel}>{t("settings.privacyTerms")}</Text>
            <View style={styles.rowRight}>
              <Text style={styles.rowValue}>{t("settings.view")}</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </ScreenChrome>
  );
}

function SegmentedRow<T extends string>({
  testID,
  label,
  value,
  options,
  onChange,
  last,
}: {
  testID: string;
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  last?: boolean;
}) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.segment}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <TouchableOpacity
              key={o.value}
              testID={`${testID}-${o.value}`}
              onPress={() => onChange(o.value)}
              style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function ToggleRow({
  testID,
  label,
  value,
  onChange,
  last,
}: {
  testID: string;
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  last?: boolean;
}) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Switch
        testID={testID}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.border }}
        thumbColor={colors.bg}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 64, paddingBottom: 40 },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { fontSize: 26, fontWeight: "600", color: colors.textPrimary },
  subtitle: { fontSize: 14, color: colors.textMuted, marginTop: 4, marginBottom: 18 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...softShadow({ opacity: 0.05 }),
  },
  cardLabel: {
    fontSize: 10,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: colors.textFaint,
    marginBottom: 6,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { fontSize: 14, color: colors.textPrimary },
  rowValue: { fontSize: 13, color: colors.textMuted },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  segmentBtn: { paddingHorizontal: 12, paddingVertical: 6 },
  segmentBtnActive: { backgroundColor: colors.primary },
  segmentLabel: { fontSize: 12, fontWeight: "600", color: colors.textPrimary },
  segmentLabelActive: { color: colors.bg },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  identityAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceWarm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  identityInitial: {
    color: colors.primaryDeep,
    fontSize: 17,
    fontWeight: "700",
  },
  identityName: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  identityMeta: {
    color: colors.textMuted,
    fontSize: 11.5,
    marginTop: 2,
  },
  signOutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    minHeight: 34,
    justifyContent: "center",
  },
  signOutText: {
    color: colors.primaryDeep,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  signInBtn: {
    marginTop: 4,
    paddingVertical: 12,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderWidth: 1,
  },
  appleOfficialWrap: {
    marginTop: 4,
  },
  appleOfficialLocked: {
    opacity: 0.85,
    pointerEvents: "none",
  },
  appleOfficialBtn: {
    height: 44,
    width: "100%",
  },
  signInBtnSecondary: {
    backgroundColor: "#FFFFFF",
    borderColor: "rgba(0,0,0,0.14)",
    marginTop: 8,
  },
  signInLabelSecondary: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  deleteBtn: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  deleteBtnText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "600",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: colors.textPrimary,
    marginBottom: 8,
  },
  modalBody: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
  },
  modalError: {
    marginTop: 10,
    fontSize: 13,
    color: colors.danger,
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 20,
  },
  modalCancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  modalCancelText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  modalDelete: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  modalDeleteText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
});

const DELETE_CONFIRM_TEXT =
  "Are you sure you want to permanently delete your account and all associated data? This action cannot be undone.";

/**
 * DeleteAccountCard — App Store Guideline 5.1.1(v). Shown to every user
 * (signed-in or guest). On confirm the server erases the account, every
 * encrypted local data file and its device key are wiped, and the app returns to the
 * first-launch gateway.
 */
function DeleteAccountCard() {
  const auth = useAuth();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (auth.status === "loading") return null;

  const confirmDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await auth.deleteAccount();
      setOpen(false);
      // Unmount every screen still holding the old account's state.
      if (router.canDismiss()) router.dismissAll();
      router.replace("/gateway");
    } catch {
      setError("We couldn't delete your account. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card} testID="settings-delete-account-card">
      <Text style={styles.cardLabel}>Account</Text>
      <TouchableOpacity
        testID="settings-delete-account"
        onPress={() => { setError(null); setOpen(true); }}
        activeOpacity={0.8}
        style={styles.deleteBtn}
      >
        <Text style={styles.deleteBtnText}>Delete Account</Text>
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!busy) setOpen(false); }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard} testID="delete-account-modal">
            <Text style={styles.modalTitle}>Delete Account</Text>
            <Text style={styles.modalBody}>{DELETE_CONFIRM_TEXT}</Text>
            {error ? <Text style={styles.modalError}>{error}</Text> : null}
            <View style={styles.modalActions}>
              <TouchableOpacity
                testID="delete-account-cancel"
                onPress={() => setOpen(false)}
                disabled={busy}
                style={styles.modalCancel}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="delete-account-confirm"
                onPress={confirmDelete}
                disabled={busy}
                style={styles.modalDelete}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalDeleteText}>Delete</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/**
 * IdentityCard — guest: sign in / create account (email + password);
 * signed in: the account email, change password, sign out.
 */
function IdentityCard() {
  const t = useT();
  const auth = useAuth();
  const [busy, setBusy] = React.useState<"out" | null>(null);

  const doSignOut = async () => {
    Alert.alert(
      t("settings.signOutQ"),
      t("settings.signOutBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("settings.signOut"),
          style: "destructive",
          onPress: async () => {
            setBusy("out");
            try { await auth.signOut(); } finally { setBusy(null); }
          },
        },
      ],
    );
  };

  if (auth.status === "loading") return null;

  if (auth.status === "authenticated") {
    const initial = (auth.user.name || auth.user.email || "S").trim().charAt(0).toUpperCase();
    return (
      <View style={styles.card} testID="settings-identity-card">
        <Text style={styles.cardLabel}>{t("settings.identity")}</Text>
        <View style={styles.identityRow}>
          <View style={styles.identityAvatar}>
            <Text style={styles.identityInitial}>{initial}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.identityName} numberOfLines={1}>
              {auth.user.name || auth.user.email || t("settings.signedIn")}
            </Text>
            <Text style={styles.identityMeta} numberOfLines={1}>
              {"Email · " + (auth.user.email || "signed in")}
            </Text>
          </View>
          <TouchableOpacity
            testID="settings-signout"
            onPress={doSignOut}
            style={styles.signOutBtn}
            disabled={busy === "out"}
          >
            {busy === "out" ? (
              <ActivityIndicator color={colors.primaryDeep} />
            ) : (
              <Text style={styles.signOutText}>{t("settings.signOut")}</Text>
            )}
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          testID="settings-change-password"
          onPress={() => router.push("/sign-in?mode=password")}
          activeOpacity={0.88}
          style={[styles.signInBtn, styles.signInBtnSecondary]}
        >
          <Text style={styles.signInLabelSecondary}>Change password</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Guest: create an account (keeps everything logged so far) or sign in.
  return (
    <View style={styles.card} testID="settings-identity-card">
      <Text style={styles.cardLabel}>{t("settings.identity")}</Text>
      <Text style={[styles.identityMeta, { marginBottom: 10 }]}>
        {t("settings.guestIdentityBody")}
      </Text>
      <TouchableOpacity
        testID="settings-create-account"
        onPress={() => router.push("/sign-in?mode=register")}
        activeOpacity={0.88}
        style={[styles.signInBtn, styles.signInBtnSecondary]}
      >
        <Text style={styles.signInLabelSecondary}>Create account</Text>
      </TouchableOpacity>
      <TouchableOpacity
        testID="settings-signin"
        onPress={() => router.push("/sign-in")}
        activeOpacity={0.88}
        style={[styles.signInBtn, styles.signInBtnSecondary]}
      >
        <Text style={styles.signInLabelSecondary}>Sign in</Text>
      </TouchableOpacity>
    </View>
  );
}
