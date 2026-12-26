// Phase 2C · Batch 5 · Item #1 — "About Solis" sub-page.
//
// Reached via the premium "About Solis" button on the About screen.
// Hardcodes the definitive global clinical positioning text — Anti-BMI
// directive + Global Advisory Matrix (Dr. Afrika / Dr. Barnard /
// Dr. Sebi / Dr. Vasant Lad).
import React from "react";
import { useT } from "@/src/lib/i18n";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";

import ScreenChrome from "@/src/components/ScreenChrome";
import { colors, radius } from "@/src/theme";

const SOLIS_HERO = require("@/assets/branding/solis-sun-hero.png");

export default function AboutSolisScreen() {
  const t = useT();
  return (
    <ScreenChrome title={t("aboutSolis.title")}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.hero}>
          <Image source={SOLIS_HERO} style={styles.heroImage} resizeMode="contain" accessibilityLabel={t("common.emblem")} />
        </View>

        <Text style={styles.title}>{t("aboutSolis.title")}</Text>
        <Text style={styles.subtitle}>{t("aboutSolis.sub")}</Text>

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>{t("aboutSolis.antiBmi")}</Text>
        <Text style={styles.paragraph}>{t("aboutSolis.bmiBody")}</Text>
        <Text style={styles.paragraph}>{t("aboutSolis.wristBody")}</Text>

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>{t("aboutSolis.matrix")}</Text>
        <Text style={styles.paragraph}>{t("aboutSolis.matrixBody")}</Text>
        <Text style={styles.paragraph}>
          • the nutritional liberation frameworks of{" "}
          <Text style={styles.emphasis}>Dr. Llaila Afrika</Text> for the Black community;{"\n\n"}
          • the low-fat, plant-based endocrine stabilization clinical trials of{" "}
          <Text style={styles.emphasis}>Dr. Neal Barnard</Text>;{"\n\n"}
          • the intracellular cleansing and mineral-rich cellular restoration paradigms of{" "}
          <Text style={styles.emphasis}>Dr. Sebi</Text>;{"\n\n"}
          • and the delicate constitutional bio-energetic rhythms (Doshas, Dinacharya, and Ritucharya)
          championed by <Text style={styles.emphasis}>Dr. Vasant Lad</Text> for the traditional Indian
          and global holistic health communities.
        </Text>
      </ScrollView>
    </ScreenChrome>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 56, paddingBottom: 40 },
  hero: { alignItems: "center", marginBottom: 12 },
  heroImage: { width: 160, height: 120 },
  title: { fontSize: 26, fontWeight: "600", color: colors.textPrimary },
  subtitle: {
    fontSize: 11,
    letterSpacing: 2.2,
    color: colors.primary,
    fontWeight: "600",
    marginTop: 4,
    marginBottom: 20,
    textTransform: "uppercase",
  },
  sectionLabel: {
    fontSize: 11,
    letterSpacing: 2.5,
    textTransform: "uppercase",
    color: colors.primary,
    fontWeight: "600",
    marginBottom: 8,
    marginTop: 4,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 22,
    color: colors.textPrimary,
    marginBottom: 12,
  },
  emphasis: { fontWeight: "700", color: colors.textPrimary },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 16, borderRadius: radius.xs },
});
