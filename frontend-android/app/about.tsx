import React from "react";
import { useT } from "@/src/lib/i18n";
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";

import ScreenChrome from "@/src/components/ScreenChrome";
import { colors, radius } from "@/src/theme";

// Phase 2C — clean, flat gold-sun brand mark. Replaces the shadowed
// SolisBrandMark inside AboutView so the hero matches the app icon.
const SOLIS_HERO = require("@/assets/branding/solis-sun-hero.png");

function buildVersionString(): string {
  // Phase 2C — dynamic build metadata (no hardcoded phase strings).
  const expo = Constants.expoConfig;
  const runtime = (expo?.runtimeVersion as string | undefined) || "";
  const appVersion = expo?.version || "1.0.0";
  const now = new Date();
  const buildStamp = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, "0")}`;
  return runtime
    ? `SOLIS v${appVersion} · runtime ${runtime} · ${buildStamp}`
    : `SOLIS v${appVersion} · ${buildStamp}`;
}

export default function AboutScreen() {
  const t = useT();
  return (
    <ScreenChrome title={t("about.short")}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.hero}>
          <Image
            source={SOLIS_HERO}
            style={styles.heroImage}
            resizeMode="contain"
            accessibilityLabel={t("common.emblem")}
          />
        </View>

        <Text style={styles.title}>{t("about.title")}</Text>
        <Text style={styles.paragraph}>{t("about.engineBody")}</Text>

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>{t("about.principles")}</Text>
        <Text style={styles.paragraph}>
          • Philosophy first, evidence always.{"\n"}
          • Your body, your absolute sovereignty.{"\n"}
          • True Sanctuary Ownership: You own your data entirely. We can not sell your
          data, because we do not hold your data. Your sanctuary operates on local,
          zero-knowledge architecture — what is yours remains yours alone.{"\n"}
          • Calm is a feature, not an afterthought.
        </Text>

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>{t("about.why")}</Text>
        <Text style={styles.paragraph}>{t("about.philosophyBody")}</Text>
        <Text style={styles.paragraph}>{t("about.dismantleBody")}</Text>

        <View style={styles.divider} />

        <Text style={styles.sectionLabel}>{t("about.version")}</Text>
        <Text style={styles.paragraph} testID="about-version">
          {buildVersionString()}
        </Text>

        <View style={styles.divider} />

        {/* Phase 2C · Batch 5 — premium "About Solis" trigger. */}
        <TouchableOpacity
          testID="about-solis-btn"
          onPress={() => router.push("/about-solis")}
          style={styles.aboutSolisBtn}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t("about.a11yPositioning")}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.aboutSolisTitle}>{t("aboutSolis.title")}</Text>
            <Text style={styles.aboutSolisDesc}>{t("about.subtitle")}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.primary} />
        </TouchableOpacity>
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
  hero: {
    alignItems: "center",
    marginBottom: 18,
  },
  heroImage: {
    width: 220,
    height: 160,
  },
  title: {
    fontSize: 26,
    fontWeight: "600",
    color: colors.textPrimary,
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 11,
    letterSpacing: 2.5,
    textTransform: "uppercase",
    color: colors.primary,
    fontWeight: "600",
    marginBottom: 8,
  },
  paragraph: {
    fontSize: 14,
    lineHeight: 22,
    color: colors.textPrimary,
    marginBottom: 12,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 16,
    borderRadius: radius.xs,
  },
  // Phase 2C · Batch 5 — About Solis trigger row.
  aboutSolisBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.06)",
    marginTop: 4,
    marginBottom: 12,
  },
  aboutSolisTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.textPrimary,
    marginBottom: 2,
  },
  aboutSolisDesc: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
  },
});
