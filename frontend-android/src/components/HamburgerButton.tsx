import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, radius, softShadow } from "@/src/theme";
import { Icon } from "@/src/components/SolisIcons";
import { useDrawer } from "@/src/components/DrawerContext";

/**
 * Floating top-RIGHT hamburger trigger that opens the side drawer.
 * Pinned absolutely so it overlays any screen it's mounted on without
 * forcing a navigation header.  Uses safe-area insets so it clears
 * notches / dynamic islands.  Anchored to the right so it never collides
 * with the left-aligned phase heading text on wide-screen layouts.
 */
export default function HamburgerButton({
  offsetRight = 12,
  offsetTop = 8,
}: {
  offsetRight?: number;
  offsetTop?: number;
}) {
  const insets = useSafeAreaInsets();
  const { show } = useDrawer();

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        { top: insets.top + offsetTop, right: offsetRight },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open navigation drawer"
        testID="hamburger-button"
        hitSlop={10}
        onPress={show}
        style={({ pressed }) => [
          styles.btn,
          softShadow({ opacity: 0.12, radius: 10, offsetY: 3, elevation: 3 }),
          pressed && { opacity: 0.7 },
        ]}
      >
        <Icon.Menu size={22} color={colors.textPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    zIndex: 120, // above the opaque ScreenHeader band
    ...(Platform.OS === "web" ? ({ pointerEvents: "box-none" } as any) : {}),
  },
  btn: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
});
