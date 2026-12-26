import { useT } from "@/src/lib/i18n";
import React from "react";
import { Tabs } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/src/theme";
import { Icon } from "@/src/components/SolisIcons";
import HamburgerButton from "@/src/components/HamburgerButton";
import { useHealthAutoSync } from "@/src/hooks/use-health-auto-sync";
import { useEntitlementRefresh } from "@/src/hooks/use-entitlement-refresh";

/**
 * Sprint B — Hybrid navigation
 *
 * Bottom tabs reduced to four core destinations (Today · Insights · Solis · Vault).
 * Profile moved to the slide-in drawer (still routable here via /(tabs)/profile,
 * just hidden from the tab bar with `href: null`).
 *
 * Tab icons replaced with custom brand SVGs to match the SOLIS lockup
 * aesthetic. The hamburger button floats above the tabs as an overlay so we
 * don't have to introduce a navigation header on every screen.
 */
export default function TabsLayout() {
  const t = useT();
  // Android edge-to-edge: the system navigation bar (3-button: ~48dp) sits
  // inside the window. A fixed 80px bar put the tab labels behind it, so the
  // bar grows by the bottom inset and keeps its labels above it.
  const insets = useSafeAreaInsets();
  // Bug 2 — automatic HealthKit / Health Connect sync while any tab is active.
  // This is the first screen after the splash, so the hook must NEVER call the
  // health layer during startup: it is gated on a prior user-initiated sync
  // AND deferred past first render. Read the CRASH HISTORY note in the hook
  // before changing how its first sync is triggered.
  useHealthAutoSync();
  // Plan stays current across restarts (silent StoreKit 2 entitlement check).
  useEntitlementRefresh();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primaryDeep,
          tabBarInactiveTintColor: colors.textFaint,
          tabBarLabelStyle: {
            fontSize: 10,
            letterSpacing: 1,
            textTransform: "uppercase",
            fontWeight: "600",
          },
          tabBarStyle: [styles.tabBar, { height: 64 + insets.bottom, paddingBottom: insets.bottom }],
          tabBarBackground: () => <View style={styles.tabBg} />,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: t("tabs.today"),
            tabBarIcon: ({ color, focused }) => (
              <Icon.Sun size={24} color={color} filled={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="insights"
          options={{
            title: t("tabs.insights"),
            tabBarIcon: ({ color }) => <Icon.Pulse size={24} color={color} />,
          }}
        />
        <Tabs.Screen
          name="solis"
          options={{
            title: t("tabs.solis"),
            tabBarIcon: ({ color, focused }) => (
              <Icon.Orb size={26} color={color} filled={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="vault"
          options={{
            title: t("tabs.vault"),
            tabBarIcon: ({ color }) => <Icon.Vault size={24} color={color} />,
          }}
        />
        {/* Sprint 10 — Somatic Consultation Notes archive tab. */}
        <Tabs.Screen
          name="notes"
          options={{
            title: t("tabs.notes"),
            tabBarIcon: ({ color }) => <Icon.Notebook size={22} color={color} />,
          }}
        />
        {/* Profile remains routable but is hidden from the tab bar — it now
            lives in the slide-in drawer (Sprint B). */}
        <Tabs.Screen
          name="profile"
          options={{
            href: null,
            title: t("tabs.profile"),
          }}
        />
      </Tabs>
      <HamburgerButton />
    </View>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    backgroundColor: "transparent",
    position: "absolute",
    elevation: 0,
    paddingTop: 10,
  },
  tabBg: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.bg },
});
