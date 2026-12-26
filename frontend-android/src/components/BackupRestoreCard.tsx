/**
 * Settings · Backup & Restore. Export or restore a PIN-locked Encrypted
 * Snapshot of this phone's Solis data. Apple ID / Google Account sessions only,
 * because each snapshot is bound to that account.
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { useT } from "@/src/lib/i18n";
import { useAuth } from "@/src/lib/auth-context";
import { colors, radius, softShadow } from "@/src/theme";
import {
  BackupError, disableAutoBackup, enableAutoBackup, exportSnapshot, isAutoBackupOn, lastAutoBackup,
  parseSnapshot, pickSnapshotFile, restoreSnapshot, shareAutoSnapshot,
} from "@/src/lib/backup";
import { getUserId } from "@/src/lib/api";
import { isUnreadable, startFresh } from "@/src/lib/local-store";

type Step = { kind: "export" | "auto"; first?: string } | { kind: "restore"; text: string };

export default function BackupRestoreCard() {
  const t = useT();
  const auth = useAuth();
  const [step, setStep] = useState<Step | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Alert.alert is silent on web, so the preview shows results inline.
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  // Saved data that this phone can't open (key didn't transfer).
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    void getUserId().then(isUnreadable).then(setLocked).catch(() => setLocked(false));
  }, []);
  // Daily automatic snapshot kept on this phone.
  const [autoOn, setAutoOn] = useState(false);
  const [autoLast, setAutoLast] = useState<string | null>(null);
  const refreshAuto = async () => {
    setAutoOn(await isAutoBackupOn());
    setAutoLast(await lastAutoBackup());
  };
  useEffect(() => {
    void refreshAuto();
  }, []);

  if (auth.status === "loading") return null;
  const notify = (title: string, body: string, isError = false) => {
    if (Platform.OS === "web") setNotice({ text: `${title}. ${body}`, error: isError });
    else Alert.alert(title, body);
  };
  const confirmStartFresh = () => {
    const go = async () => {
      await startFresh(await getUserId());
      setLocked(false);
      router.replace("/");
    };
    if (Platform.OS === "web") void go();
    else Alert.alert(t("backup.freshTitle"), t("backup.freshBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("backup.freshConfirm"), style: "destructive", onPress: () => void go() },
    ]);
  };
  const providers = auth.status === "authenticated"
    ? new Set([auth.user.provider, ...(auth.user.linked_providers || [])])
    : new Set<string | null>();
  // Signed-in (email) accounts; the server hands out the backup key only to them.
  const allowed = providers.has("email");

  const close = () => {
    if (busy) return;
    setStep(null);
    setPin("");
    setError(null);
  };

  const startRestore = async () => {
    try {
      const text = await pickSnapshotFile();
      if (!text) return;
      parseSnapshot(text);
      setPin("");
      setError(null);
      setStep({ kind: "restore", text });
    } catch (e) {
      notify(t("backup.restoreFailed"), e instanceof Error ? e.message : String(e), true);
    }
  };

  const submit = async () => {
    if (!step) return;
    if (!/^\d{4}$/.test(pin)) {
      setError(t("backup.pinFormat"));
      return;
    }
    if (step.kind !== "restore" && !step.first) {
      setStep({ kind: step.kind, first: pin });
      setPin("");
      setError(null);
      return;
    }
    if (step.kind !== "restore" && step.first !== pin) {
      setStep({ kind: step.kind });
      setPin("");
      setError(t("backup.pinMismatch"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (step.kind === "auto") {
        await enableAutoBackup(pin);
        await refreshAuto();
        setBusy(false);
        close();
        notify("Automatic snapshots on", "A fresh encrypted snapshot is saved on this phone every 24 hours. Use the same PIN to open it.");
      } else if (step.kind === "export") {
        await exportSnapshot(pin);
        setBusy(false);
        close();
        notify(t("backup.exportedTitle"), t("backup.exportedBody"));
      } else {
        const r = await restoreSnapshot(step.text, pin);
        setBusy(false);
        close();
        setLocked(false);
        const body = t("backup.restoredBody", { logs: String(r.logs), messages: String(r.messages) });
        if (Platform.OS === "web") {
          router.replace("/");
        } else {
          Alert.alert(t("backup.restoredTitle"), body, [{ text: "OK", onPress: () => router.replace("/") }]);
        }
      }
    } catch (e) {
      setBusy(false);
      setPin("");
      setError(e instanceof BackupError || e instanceof Error ? e.message : String(e));
    }
  };

  const title =
    step?.kind === "restore"
      ? t("backup.enterPin")
      : step?.kind !== "restore" && step?.first
        ? t("backup.confirmPin")
        : t("backup.choosePin");

  return (
    <View style={styles.card} testID="settings-backup-card">
      <Text style={styles.cardLabel}>{t("backup.title")}</Text>
      <Text style={styles.note}>{t("backup.lede")}</Text>
      {notice ? (
        <Text style={[styles.notice, notice.error && styles.noticeError]} testID="settings-backup-notice">
          {notice.text}
        </Text>
      ) : null}
      {locked ? (
        <View style={styles.lockedBox} testID="settings-backup-unreadable">
          <Text style={styles.noticeError}>{t("backup.unreadable")}</Text>
          <TouchableOpacity testID="settings-backup-start-fresh" onPress={confirmStartFresh} style={styles.freshBtn}>
            <Text style={styles.freshText}>{t("backup.freshConfirm")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {allowed ? (
        <>
          <TouchableOpacity
            testID="settings-backup-export"
            style={styles.row}
            onPress={() => { setPin(""); setError(null); setStep({ kind: "export" }); }}
            accessibilityRole="button"
          >
            <Text style={styles.rowLabel}>{t("backup.export")}</Text>
            <Ionicons name="lock-closed-outline" size={18} color={colors.primary} />
          </TouchableOpacity>
          {autoOn ? (
            <>
              <TouchableOpacity
                testID="settings-backup-auto-share"
                style={styles.row}
                onPress={() => {
                  void shareAutoSnapshot()
                    .then(refreshAuto)
                    .catch((e) => notify(t("backup.restoreFailed"), e instanceof Error ? e.message : String(e), true));
                }}
                accessibilityRole="button"
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowLabel}>Share latest automatic snapshot</Text>
                  <Text style={styles.note} testID="settings-backup-auto-last">
                    {autoLast ? `Daily · last saved ${new Date(autoLast).toLocaleString()}` : "Daily"}
                  </Text>
                </View>
                <Ionicons name="share-outline" size={18} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                testID="settings-backup-auto-off"
                style={styles.row}
                onPress={() => void disableAutoBackup().then(refreshAuto)}
                accessibilityRole="button"
              >
                <Text style={styles.rowLabel}>Turn off automatic snapshots</Text>
                <Ionicons name="close-circle-outline" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </>
          ) : Platform.OS !== "web" ? (
            <TouchableOpacity
              testID="settings-backup-auto-on"
              style={styles.row}
              onPress={() => { setPin(""); setError(null); setStep({ kind: "auto" }); }}
              accessibilityRole="button"
            >
              <Text style={styles.rowLabel}>Save an automatic snapshot every 24 hours</Text>
              <Ionicons name="time-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            testID="settings-backup-restore"
            style={[styles.row, styles.rowLast]}
            onPress={startRestore}
            accessibilityRole="button"
          >
            <Text style={styles.rowLabel}>{t("backup.restore")}</Text>
            <Ionicons name="download-outline" size={18} color={colors.primary} />
          </TouchableOpacity>
        </>
      ) : (
        <Text style={[styles.note, styles.locked]} testID="settings-backup-locked">
          {t("backup.requiresAppleGoogle")}
        </Text>
      )}

      <Modal visible={step !== null} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard} testID="backup-pin-modal">
            <Text style={styles.modalTitle}>{title}</Text>
            <Text style={styles.modalBody}>
              {step?.kind === "restore" ? t("backup.restoreHint") : t("backup.pinHint")}
            </Text>
            <TextInput
              testID="backup-pin-input"
              value={pin}
              onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              autoFocus
              style={[styles.pinInput, !pin && styles.pinPlaceholder]}
              placeholder="4 digits"
              placeholderTextColor={colors.textFaint}
              onSubmitEditing={submit}
            />
            {error ? <Text style={styles.modalError} testID="backup-pin-error">{error}</Text> : null}
            <View style={styles.modalActions}>
              <TouchableOpacity testID="backup-pin-cancel" onPress={close} disabled={busy} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>{t("common.cancel")}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="backup-pin-submit" onPress={submit} disabled={busy} style={styles.modalPrimary}>
                {busy ? <ActivityIndicator color={colors.bg} /> : (
                  <Text style={styles.modalPrimaryText}>{t("backup.continue")}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...softShadow({ opacity: 0.05 }),
  },
  cardLabel: { fontSize: 10, letterSpacing: 2, textTransform: "uppercase", color: colors.textFaint, marginBottom: 6 },
  note: { fontSize: 13, lineHeight: 19, color: colors.textMuted, marginBottom: 4 },
  locked: { marginTop: 6 },
  notice: { fontSize: 13, lineHeight: 19, color: colors.textPrimary, marginTop: 6 },
  noticeError: { fontSize: 13, lineHeight: 19, color: colors.danger },
  lockedBox: { marginTop: 8, gap: 8 },
  freshBtn: {
    minHeight: 44, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.danger,
    alignItems: "center", justifyContent: "center",
  },
  freshText: { color: colors.danger, fontSize: 14, fontWeight: "600" },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { fontSize: 14, color: colors.textPrimary },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", padding: 24 },
  modalCard: { width: "100%", maxWidth: 380, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20 },
  modalTitle: { fontSize: 17, fontWeight: "600", color: colors.textPrimary, marginBottom: 8 },
  modalBody: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
  pinInput: {
    marginTop: 16,
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    textAlign: "center",
    fontSize: 24,
    letterSpacing: 12,
    color: colors.textPrimary,
  },
  pinPlaceholder: { fontSize: 16, letterSpacing: 0 },
  modalError: { marginTop: 10, fontSize: 13, color: colors.danger },
  modalActions: { flexDirection: "row", gap: 12, marginTop: 20 },
  modalCancel: {
    flex: 1, minHeight: 48, borderRadius: radius.pill, borderWidth: 1,
    borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center",
  },
  modalCancelText: { color: colors.textPrimary, fontSize: 14, fontWeight: "600" },
  modalPrimary: {
    flex: 1, minHeight: 48, borderRadius: radius.pill, backgroundColor: colors.primary,
    alignItems: "center", justifyContent: "center",
  },
  modalPrimaryText: { color: colors.bg, fontSize: 14, fontWeight: "600" },
});
