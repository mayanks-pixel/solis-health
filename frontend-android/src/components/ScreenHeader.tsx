/**
 * ScreenHeader — universal top-left back-button + optional title.
 *
 * UI/UX contract (per Phase-Final directive):
 *   • Absolute positioning inside the safe-area top edge — never overlaps
 *     titles, text, or interactive UI.
 *   • Minimum 44×44 touch target (iOS HIG / Android accessibility).
 *   • Falls back gracefully when navigation stack cannot pop (drops to
 *     `/(tabs)` root).
 *   • Preserves stack state — uses `router.back()` (not `replace`) so the
 *     originating screen and its inputs stay intact.
 *
 * Usage:
 *   <ScreenHeader title="Settings" />
 *   <ScreenHeader onBack={customHandler} />
 *   <ScreenHeader hideBack />   // for tab roots
 */
import React from "react";
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/src/theme";

interface ScreenHeaderProps {
  title?: string;
  onBack?: () => void;
  hideBack?: boolean;
  rightSlot?: React.ReactNode;
  style?: ViewStyle;
  testID?: string;
}

export default function ScreenHeader({
  title,
  onBack,
  hideBack,
  rightSlot,
  style,
  testID,
}: ScreenHeaderProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    // router.canGoBack() may be undefined on web — fall through safely.
    try {
      // Expo Router exposes canGoBack on native/web. When we cannot pop
      // (deep-linked entry with no prior history), drop to the tabs root
      // so the tap is never a dead-end. Emits no "GO_BACK not handled"
      // warning either.
      // @ts-expect-error — canGoBack exists at runtime but isn't in types
      if (router.canGoBack && router.canGoBack()) {
        router.back();
        return;
      }
    } catch { /* fall through */ }
    router.replace("/(tabs)");
  };

  return (
    <View
      testID={testID || "screen-header"}
      style={[
        styles.wrap,
        // Opaque band sized to the safe area, so scrolled content (e.g. the
        // Settings upgrade card) passes UNDER it instead of showing through
        // behind the back button.
        { paddingTop: insets.top + 6, height: insets.top + 60, backgroundColor: colors.bg },
        style,
      ]}
      pointerEvents="box-none"
    >
      {!hideBack ? (
        <TouchableOpacity
          onPress={handleBack}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back"
          testID="screen-header-back"
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
      ) : null}

      {title ? (
        <Text
          numberOfLines={1}
          style={[styles.title, hideBack && { marginLeft: 16 }]}
          testID="screen-header-title"
        >
          {title}
        </Text>
      ) : null}

      <View style={styles.rightSlot} pointerEvents="box-none">
        {rightSlot}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    // Absolute so it floats above any content without shifting layout.
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 60,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    zIndex: 100,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    // Subtle blur substitute — soft cream disk so the icon reads on any bg.
    backgroundColor: "rgba(253,243,230,0.72)",
    borderWidth: 1,
    borderColor: "rgba(212,175,55,0.22)",
  },
  title: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.textPrimary,
    marginLeft: 10,
    letterSpacing: -0.1,
    flex: 1,
  },
  rightSlot: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
});
