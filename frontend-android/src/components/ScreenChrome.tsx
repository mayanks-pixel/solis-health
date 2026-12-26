import React from "react";
import { StyleSheet, View, ViewStyle, StyleProp } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors } from "@/src/theme";
import HamburgerButton from "@/src/components/HamburgerButton";
import ScreenHeader from "@/src/components/ScreenHeader";

/**
 * ScreenChrome wraps a secondary (non-tab) screen with:
 *   • Floating top-left back button (via <ScreenHeader />) — universal
 *     back navigation. Preserves stack state via `router.back()`.
 *   • Floating top-right hamburger — global drawer trigger.
 *
 * Phase-Final — Every secondary screen now surfaces a universal back
 * button via `title` / `showBack` props. Absolute-positioned so it never
 * overlaps text, titles, or interactive UI at any width.
 *
 * Props:
 *   title       — optional string shown next to the back button.
 *   showBack    — default true. Set false on tab roots that shouldn't pop.
 *   headerRight — extra content in the right side of the header.
 */
export default function ScreenChrome({
  children,
  style,
  title,
  showBack = true,
  headerRight,
  onBack,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  title?: string;
  showBack?: boolean;
  headerRight?: React.ReactNode;
  onBack?: () => void;
}) {
  return (
    <View style={[styles.root, style]}>
      <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
        {children}
      </SafeAreaView>
      {showBack ? (
        <ScreenHeader
          title={title}
          onBack={onBack}
          rightSlot={headerRight}
        />
      ) : null}
      <HamburgerButton />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  safe: {
    flex: 1,
  },
});
