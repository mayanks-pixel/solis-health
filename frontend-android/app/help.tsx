import React from "react";
import { useT } from "@/src/lib/i18n";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import ScreenChrome from "@/src/components/ScreenChrome";
import { Icon } from "@/src/components/SolisIcons";
import { colors, radius, softShadow } from "@/src/theme";

const FAQS = [
  {
    q: "Why does Solis sometimes refuse to answer?",
    a: "By design. Solis only draws from your tracked metrics and the Vault — never speculation. If there's not enough data, it will say so.",
  },
  {
    q: "How do I share data with my clinician?",
    a: "Open the Vault and export a Doctor Yourself report. Every entry is timestamped and cited.",
  },
  {
    q: "What happens when I reach my monthly membership limit?",
    a: "Solis pauses chat for the rest of the month, but your tracking, insights, and Vault stay open. Upgrade your tier for more conversation minutes.",
  },
];

export default function HelpScreen() {
  const t = useT();
  return (
    <ScreenChrome title={t("help.title")}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.heroRow}>
          <Icon.Help size={26} color={colors.textPrimary} />
          <Text style={styles.title}>{t("help.title")}</Text>
        </View>
        <Text style={styles.subtitle}>{t("help.lede")}</Text>

        {FAQS.map((f) => (
          <View key={f.q} style={styles.card}>
            <Text style={styles.q}>{f.q}</Text>
            <Text style={styles.a}>{f.a}</Text>
          </View>
        ))}

        <Pressable
          accessibilityRole="link"
          onPress={() => Linking.openURL("mailto:worldwidehealthmatters@live.co.uk")}
          style={({ pressed }) => [styles.cta, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.ctaLabel}>{t("help.contact")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="link"
          testID="help-website"
          onPress={() => Linking.openURL("https://sites.google.com/view/solis-app-help/home")}
          style={({ pressed }) => [styles.cta, { marginTop: 12 }, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.ctaLabel}>Visit our help website</Text>
        </Pressable>
      </ScrollView>
    </ScreenChrome>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    paddingTop: 64,
    paddingBottom: 40,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    fontSize: 26,
    fontWeight: "600",
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 4,
    marginBottom: 18,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
    ...softShadow({ opacity: 0.05 }),
  },
  q: {
    fontSize: 14.5,
    fontWeight: "600",
    color: colors.textPrimary,
    marginBottom: 6,
  },
  a: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textMuted,
  },
  cta: {
    marginTop: 16,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radius.pill,
    alignItems: "center",
    ...softShadow({ color: colors.primary, opacity: 0.25, radius: 14 }),
  },
  ctaLabel: {
    color: colors.surface,
    fontWeight: "700",
    fontSize: 14,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
});
