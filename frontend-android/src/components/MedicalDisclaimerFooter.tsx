import React from "react";
import { useT } from "@/src/lib/i18n";
import { StyleSheet, Text, View } from "react-native";

import { colors } from "@/src/theme";

/**
 * MedicalDisclaimerFooter — Phase 14a Sanctuary Shield.
 *
 * Renders the legally-mandatory "not medical advice" footer.  Mounted on
 * the Solis chat tab and the Vault index/article surfaces so it appears
 * on every screen where Solis is interpreting or surfacing health-adjacent
 * content.
 */
export default function MedicalDisclaimerFooter({
  inset = 0,
  testID,
}: {
  /** Extra bottom padding to clear the absolute-positioned tab bar. */
  inset?: number;
  testID?: string;
}) {
  const t = useT();
  return (
    <View
      testID={testID ?? "medical-disclaimer-footer"}
      style={[styles.wrap, { paddingBottom: 10 + inset }]}
      accessibilityRole="text"
    >
      <Text style={styles.text}>{t("disclaimer.footer")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 22,
    paddingTop: 10,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  text: {
    color: colors.textFaint,
    fontSize: 10.5,
    lineHeight: 15,
    letterSpacing: 0.2,
    textAlign: "center",
    fontStyle: "italic",
  },
});
