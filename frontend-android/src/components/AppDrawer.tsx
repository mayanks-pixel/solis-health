import React, { useEffect, useRef } from "react";
import { useT } from "@/src/lib/i18n";
import {
  Animated,
  Dimensions,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";

import { colors, radius, softShadow } from "@/src/theme";
import { Icon, IconProps } from "@/src/components/SolisIcons";
import { useDrawer } from "@/src/components/DrawerContext";
import { SolisBrandMark } from "@/src/components/SolisBrandMark";

interface DrawerItem {
  key: string;
  // ITEMS lives outside the component, where the t() hook does not exist, so
  // the rows carry i18n KEYS and are translated at render time.
  labelKey: string;
  captionKey: string;
  Icon: React.FC<IconProps>;
  /** Navigate to a route on press. If omitted, only closes the drawer. */
  route?: string;
  modal?: boolean;
}

const ITEMS: DrawerItem[] = [
  {
    key: "profile",
    labelKey: "drawer.profile",
    captionKey: "drawer.profileSub",
    Icon: Icon.Person,
    route: "/(tabs)/profile",
  },
  {
    key: "log",
    labelKey: "drawer.logEntry",
    captionKey: "drawer.logEntrySub",
    Icon: Icon.Quill,
    route: "/log",
    modal: true,
  },
  {
    key: "subscription",
    labelKey: "drawer.subscription",
    captionKey: "drawer.subscriptionSub",
    Icon: Icon.Crown,
    route: "/subscription",
  },
  {
    key: "settings",
    labelKey: "drawer.settings",
    captionKey: "drawer.settingsSub",
    Icon: Icon.Gear,
    route: "/settings",
  },
  {
    key: "about",
    labelKey: "drawer.about",
    captionKey: "drawer.aboutSub",
    Icon: Icon.Info,
    route: "/about",
  },
  {
    key: "help",
    labelKey: "drawer.help",
    captionKey: "drawer.helpSub",
    Icon: Icon.Help,
    route: "/help",
  },
];

const DRAWER_WIDTH = Math.min(320, Dimensions.get("window").width * 0.84);

export default function AppDrawer() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { open, hide } = useDrawer();

  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(translateX, {
        toValue: open ? 0 : -DRAWER_WIDTH,
        duration: 280,
        easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: open ? 1 : 0,
        duration: 280,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [open, translateX, backdropOpacity]);

  const handleNav = (item: DrawerItem) => {
    hide();
    if (!item.route) return;
    // Delay navigation slightly so the drawer animation can begin its exit
    // before the destination screen mounts — feels smoother.
    setTimeout(() => {
      router.push(item.route as any);
    }, 120);
  };

  return (
    <View
      pointerEvents={open ? "auto" : "none"}
      style={StyleSheet.absoluteFill}
      testID="app-drawer-root"
    >
      {/* Dim backdrop */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.backdrop,
          { opacity: backdropOpacity },
        ]}
      >
        <Pressable
          accessibilityLabel={t("drawer.close")}
          onPress={hide}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* Slide-in panel */}
      <Animated.View
        style={[
          styles.panel,
          softShadow({ opacity: 0.18, radius: 24, offsetX: 8, offsetY: 0, elevation: 12 }),
          { transform: [{ translateX }], paddingTop: insets.top + 12 },
        ]}
        testID="app-drawer-panel"
      >
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <SolisBrandMark size={108} />
          </View>
          <Pressable
            onPress={hide}
            accessibilityLabel={t("drawer.close")}
            hitSlop={10}
            style={styles.closeBtn}
          >
            <Icon.Close size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        <View style={styles.divider} />

        <View style={styles.list}>
          {ITEMS.map((item) => (
            <Pressable
              key={item.key}
              testID={`drawer-item-${item.key}`}
              onPress={() => handleNav(item)}
              accessibilityRole="button"
              accessibilityLabel={t(item.labelKey)}
              style={({ pressed }) => [
                styles.row,
                pressed && styles.rowPressed,
              ]}
            >
              <View style={styles.iconWrap}>
                <item.Icon size={22} color={colors.textPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>{t(item.labelKey)}</Text>
                <Text style={styles.rowCaption}>{t(item.captionKey)}</Text>
              </View>
              <Icon.ChevronRight size={18} color={colors.textFaint} />
            </Pressable>
          ))}
        </View>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <Text style={styles.footerLabel}>by Philosophy First</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: "rgba(20,12,8,0.42)",
  },
  panel: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  brandRow: {
    flex: 1,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginHorizontal: 18,
    marginVertical: 4,
  },
  list: {
    flex: 1,
    paddingTop: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 18,
    gap: 14,
  },
  rowPressed: {
    backgroundColor: colors.surfaceWarm,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.textPrimary,
    letterSpacing: 0.2,
  },
  rowCaption: {
    marginTop: 2,
    fontSize: 11.5,
    color: colors.textFaint,
    letterSpacing: 0.3,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerLabel: {
    fontSize: 10,
    letterSpacing: 3,
    textTransform: "uppercase",
    color: colors.textFaint,
  },
});
