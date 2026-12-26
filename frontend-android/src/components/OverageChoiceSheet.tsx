/**
 * Sprint D — Overage Choice Sheet
 *
 * Surfaces once a Sovereign user crosses the 120-minute ElevenLabs premium
 * voice allowance.  Offers the user a binding choice between two paths:
 *
 *   1. Continue with metered overage — £0.20 / minute, billed at month
 *      close via Stripe.
 *   2. Switch to the free native voice — no further charges this cycle.
 *
 * The choice persists across the current month in AsyncStorage so the
 * sheet doesn't re-appear on every utterance once the user has decided.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { colors, radius, softShadow } from "@/src/theme";
import { Icon } from "@/src/components/SolisIcons";

export type OverageChoice = "metered" | "native";

const STORAGE_KEY = "solis.overage.choice.v1"; // value: "YYYY-MM:metered|native"

function _monthKey(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

interface OverageState {
  visible: boolean;
  /** Current month's stored choice (null until user picks). */
  choice: OverageChoice | null;
  /** Prompt the sheet to appear (typically when threshold_crossed=true). */
  prompt: () => void;
  /** Programmatically set the user's choice. */
  setChoice: (c: OverageChoice) => Promise<void>;
  /** Hide without choosing (defaults to native for safety). */
  dismiss: () => void;
}

const Ctx = createContext<OverageState | null>(null);

export function OverageChoiceProvider({ children }: { children: React.ReactNode }) {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const [choice, setChoiceState] = useState<OverageChoice | null>(null);
  const promptedRef = useRef(false);

  // Hydrate from storage on mount.
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const [stored_month, stored_choice] = raw.split(":");
        if (stored_month === _monthKey() && (stored_choice === "metered" || stored_choice === "native")) {
          setChoiceState(stored_choice);
        }
      } catch {
        /* ignore */
      }
    })();
  }, []);

  const setChoice = useCallback(async (c: OverageChoice) => {
    setChoiceState(c);
    setVisible(false);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, `${_monthKey()}:${c}`);
    } catch {
      /* ignore */
    }
  }, []);

  const prompt = useCallback(() => {
    if (promptedRef.current || choice) return;
    promptedRef.current = true;
    setVisible(true);
  }, [choice]);

  const dismiss = useCallback(() => setVisible(false), []);

  const value = useMemo(
    () => ({ visible, choice, prompt, setChoice, dismiss }),
    [visible, choice, prompt, setChoice, dismiss],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOverageChoice(): OverageState {
  const v = useContext(Ctx);
  if (!v) {
    return {
      visible: false,
      choice: null,
      prompt: () => {},
      setChoice: async () => {},
      dismiss: () => {},
    };
  }
  return v;
}

export default function OverageChoiceSheet() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { visible, setChoice, dismiss } = useOverageChoice();

  const translateY = useRef(new Animated.Value(400)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: visible ? 0 : 400,
        duration: 320,
        easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: visible ? 1 : 0,
        duration: 320,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, translateY, backdropOpacity]);

  if (!visible) return null;

  return (
    <View
      pointerEvents={visible ? "auto" : "none"}
      style={StyleSheet.absoluteFill}
      testID="overage-choice-root"
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]}
      >
        <Pressable onPress={dismiss} style={StyleSheet.absoluteFill} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          softShadow({ opacity: 0.22, radius: 22, offsetY: -2, elevation: 14 }),
          {
            paddingBottom: insets.bottom + 22,
            transform: [{ translateY }],
          },
        ]}
        testID="overage-choice-sheet"
      >
        <View style={styles.handle} />

        <View style={styles.headerRow}>
          <View style={styles.crownPill}>
            <Icon.Crown size={20} color={colors.primaryDeep} />
          </View>
          <Text style={styles.headline}>{t("overage.reached")}</Text>
        </View>

        <Text style={styles.body}>
          You&apos;ve used your 120 minutes (two hours) of ElevenLabs streaming voice for this month.{"\n\n"}
          Choose what happens next — you can change this anytime in Settings.
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue with metered billing"
          onPress={() => setChoice("metered")}
          style={({ pressed }) => [styles.optionPrimary, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.optionPrimaryTitle}>{t("overage.continuePremium")}</Text>
          <Text style={styles.optionPrimarySub}>£0.20 / additional minute · billed through the App Store or Google Play</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch to free native voice"
          onPress={() => setChoice("native")}
          style={({ pressed }) => [styles.optionSecondary, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.optionSecondaryTitle}>{t("overage.switchFree")}</Text>
          <Text style={styles.optionSecondarySub}>{t("overage.unlimited")}</Text>
        </Pressable>

        <Text style={styles.footnote}>{t("overage.eitherWay")}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: "rgba(20,12,8,0.45)",
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 10,
  },
  handle: {
    alignSelf: "center",
    width: 44,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.borderStrong,
    opacity: 0.5,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  crownPill: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceWarm,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  headline: {
    flex: 1,
    fontSize: 18,
    fontWeight: "700",
    color: colors.textPrimary,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textMuted,
    marginBottom: 18,
  },
  optionPrimary: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  optionPrimaryTitle: {
    color: colors.surface,
    fontWeight: "700",
    fontSize: 15,
  },
  optionPrimarySub: {
    color: colors.surface,
    opacity: 0.85,
    fontSize: 12,
    marginTop: 4,
  },
  optionSecondary: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionSecondaryTitle: {
    color: colors.textPrimary,
    fontWeight: "700",
    fontSize: 15,
  },
  optionSecondarySub: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 4,
  },
  footnote: {
    fontSize: 11,
    color: colors.textFaint,
    fontStyle: "italic",
    textAlign: "center",
    lineHeight: 16,
  },
});
