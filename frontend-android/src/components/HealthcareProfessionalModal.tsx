/**
 * HealthcareProfessionalModal — Phase 14d-Final Frontend Activation.
 *
 * Informational modal that explains how Solis interacts with a user's
 * licensed healthcare professional.  This is NOT a marketplace, referral
 * tool, or telemedicine shortcut — it's a clear, non-clinical brief on the
 * boundaries of the Solis sanctuary.
 */
import React from "react";
import { useT } from "@/src/lib/i18n";
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";

export function HealthcareProfessionalModal({
  visible,
  onClose,
  onExportPdf,
}: {
  visible: boolean;
  onClose: () => void;
  onExportPdf: () => void;
}) {
  const t = useT();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      testID="hp-modal"
    >
      <View style={styles.scrim}>
        <View style={styles.sheet}>
          <View style={styles.handleRow}>
            <View style={styles.handle} />
          </View>
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <View style={styles.iconWrap}>
              <Ionicons name="medkit-outline" size={28} color={colors.primary} />
            </View>
            <Text style={styles.title}>{t("hcp.title")}</Text>
            <Text style={styles.lede}>{t("hcpModal.neverReplace")}</Text>

            <View style={styles.row}>
              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
              <Text style={styles.rowText}>
                Bring your <Text style={styles.bold}>{t("hcpModal.pdfTitle")}</Text> to your next appointment — 90 days of biometrics, flow, and atmospheric trends in one document.
              </Text>
            </View>
            <View style={styles.row}>
              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
              <Text style={styles.rowText}>{t("hcpModal.pdfYours")}</Text>
            </View>
            <View style={styles.row}>
              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
              <Text style={styles.rowText}>
                Solis will <Text style={styles.bold}>never diagnose, prescribe, or contradict</Text> a treatment your professional has recommended.
              </Text>
            </View>
            <View style={styles.row}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.terracotta} />
              <Text style={styles.rowText}>{t("hcpModal.escalate")}</Text>
            </View>

            <TouchableOpacity
              testID="hp-modal-export-pdf"
              onPress={() => { onClose(); onExportPdf(); }}
              style={styles.exportBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="document-text-outline" size={18} color={colors.bg} />
              <Text style={styles.exportText}>{t("hcpModal.generatePdf")}</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7} testID="hp-modal-close">
              <Text style={styles.closeText}>{t("common.close")}</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: "rgba(31,30,27,0.55)",
    justifyContent: "flex-end",
    ...(Platform.OS === "web"
      ? { backdropFilter: "blur(6px)" } as object
      : {}),
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "86%",
  },
  handleRow: { alignItems: "center", paddingTop: 10, paddingBottom: 4 },
  handle: { width: 44, height: 4, borderRadius: 999, backgroundColor: colors.border },
  body: { padding: 22, paddingBottom: 36 },
  iconWrap: {
    alignSelf: "center", width: 56, height: 56, borderRadius: 999,
    backgroundColor: "rgba(212,175,55,0.10)",
    alignItems: "center", justifyContent: "center", marginBottom: 14,
    borderWidth: 1, borderColor: colors.primary,
  },
  title: {
    color: colors.textPrimary, fontSize: 22, fontWeight: "300",
    textAlign: "center", letterSpacing: -0.3, marginBottom: 8,
  },
  lede: { color: colors.textMuted, fontSize: 13.5, lineHeight: 20, textAlign: "center", marginBottom: 18 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 12 },
  rowText: { flex: 1, color: colors.textPrimary, fontSize: 13.5, lineHeight: 20 },
  bold: { fontWeight: "600" },
  exportBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: colors.primary, paddingVertical: 14, borderRadius: 999,
    marginTop: 16, minHeight: 48,
  },
  exportText: { color: colors.bg, fontSize: 14, fontWeight: "600", letterSpacing: 0.3 },
  closeBtn: { alignItems: "center", paddingVertical: 14, marginTop: 4, minHeight: 48 },
  closeText: { color: colors.textMuted, fontSize: 13, letterSpacing: 0.4 },
});
