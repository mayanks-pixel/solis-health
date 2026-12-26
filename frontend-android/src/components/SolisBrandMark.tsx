import React from "react";
import { Image, ImageStyle, Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { colors } from "@/src/theme";

// Phase 2C · Batch 3 — unified clean gold-sun brand mark. Same asset used
// across the About screen and the Solis chat empty-state hub orb.
const SOLIS_HERO = require("../../assets/branding/solis-sun-hero.png");

/**
 * SolisBrandMark
 *
 * Renders the official SOLIS combined wordmark + sun/water roundel from the
 * brand asset (`assets/brand/solis-wordmark.png`).  Used on the splash screen,
 * the Solis chat empty state hero, and any other place where the full brand
 * lockup is wanted.  The asset itself has a cream backdrop so we drop it onto
 * the app surface seamlessly.
 */
export function SolisBrandMark({
  size = 220,
  style,
}: {
  size?: number;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      source={SOLIS_HERO}
      resizeMode="contain"
      style={[{ width: size, height: size }, style]}
      accessibilityLabel="SOLIS — your cycle companion"
    />
  );
}

/**
 * PhilosophyFirstSeal
 *
 * Renders the parent-company "Philosophy First" emblem.  Used on the splash
 * screen as the opening identity beat before fading into the SOLIS mark.
 */
export function PhilosophyFirstSeal({
  size = 220,
  style,
}: {
  size?: number;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      source={require("../../assets/brand/philosophy-first-seal.jpg")}
      resizeMode="contain"
      style={[{ width: size, height: size }, style]}
      accessibilityLabel="Philosophy First"
    />
  );
}

/**
 * SolisHubOrb — Phase 2C · Batch 3 rebrand.  The central tap target on
 * the Solis chat empty state used to be a glossy champagne disc with a
 * generic sparkles glyph ("bowling ball sparkle").  It is now anchored
 * by our production gold-sun brand mark image so the sanctuary identity
 * reads instantly.  The soft outer halo is retained to keep the pulsing
 * ready-state affordance for voice interaction.
 */
export function SolisHubOrb({
  size = 132,
  pulsing = false,
  containerStyle,
}: {
  size?: number;
  pulsing?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
}) {
  // Inner circular mask needs a slightly smaller diameter so it nests
  // cleanly inside the outer halo ring without overlapping its stroke.
  const maskSize = size * 0.86;
  // The brand asset is a landscape lockup on a cream field. Rendering it
  // inside a circular mask with a matching cream backfill produces a
  // clean coin-style orb — the wordmark sits centered without letting
  // any of the rectangular canvas leak past the halo.
  return (
    <View
      style={[
        styles.orbWrap,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
        Platform.OS === "web"
          ? {
              boxShadow: `0px 0px ${(pulsing ? size * 0.42 : size * 0.22)}px rgba(201,151,53,${pulsing ? 0.6 : 0.32})`,
            }
          : Platform.OS === "ios"
          ? {
              shadowOpacity: pulsing ? 0.6 : 0.32,
              shadowRadius: pulsing ? size * 0.42 : size * 0.22,
            }
          : { elevation: pulsing ? 12 : 6 },
        containerStyle,
      ]}
    >
      {/* Outer halo ring — kept for the ready-state pulse. */}
      <View
        style={{
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1,
          borderColor: "rgba(201,151,53,0.35)",
        }}
      />
      {/* Circular clipping mask — ensures the rectangular brand asset
          never protrudes past the halo, regardless of image aspect. */}
      <View
        style={{
          width: maskSize,
          height: maskSize,
          borderRadius: maskSize / 2,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FDF3E6", // cream backfill matches asset canvas
        }}
      >
        {/* Clean flat gold-sun logo (Phase 2C uniform brand asset).
            `cover` fills the circle without letterboxing so the
            wordmark reads as an inset coin rather than a floating
            rectangle. */}
        <Image
          source={SOLIS_HERO}
          style={{ width: maskSize, height: maskSize }}
          resizeMode="cover"
          accessibilityLabel="SOLIS gold sun brand mark"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  orbWrap: {
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    // iOS shadow color/offset — kept here so animated opacity/radius
    // overrides can layer on top via inline styles. Web/Android branches
    // are emitted inline (boxShadow / elevation) above.
    ...Platform.select({
      ios: { shadowColor: colors.primary, shadowOffset: { width: 0, height: 0 } },
      default: {},
    }),
  },
});
