// "Don't know my cycle length":
//  A) look for a real average in Apple Health / logged period history,
//  B) otherwise a 3-question guided estimate,
//  C) otherwise a 28-day baseline with next-period predictions hidden until
//     real logs accumulate.
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";

import { api, Profile } from "@/src/lib/api";
import { getHealthAvailability, hasUserConsentedToHealthKit, pullDailyBiometrics } from "@/src/lib/health";
import { colors, radius } from "@/src/theme";
import { ProfileDateField } from "@/src/components/ProfileDateField";

export const BASELINE_NOTE =
  "Solis is using a standard baseline and will refine your precise cycle length over your first 2–3 months of logging.";

type Step = "checking" | "found" | "quiz" | "baseline";

const Q_FREQ = [
  { label: "Every 3–4 weeks", days: 25 },
  { label: "About once a month", days: 28 },
  { label: "Every 5–6 weeks", days: 38 },
  { label: "I'm not sure", days: null },
];
const Q_REG = [
  { label: "Very regular", ok: true },
  { label: "Varies by a few days", ok: true },
  { label: "Hard to predict", ok: false },
];
const Q_LAST = [
  { label: "Within the last week", ago: 3 },
  { label: "1–2 weeks ago", ago: 10 },
  { label: "3–4 weeks ago", ago: 24 },
  { label: "I'm not sure", ago: null },
];

function isoDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface Props {
  visible: boolean;
  hasLastPeriod: boolean;
  onClose: () => void;
  onDone: (updates: Partial<Profile>) => void;
}

export function CycleLengthUnknownSheet({ visible, hasLastPeriod, onClose, onDone }: Props) {
  const [step, setStep] = useState<Step>("checking");
  const [found, setFound] = useState<{ mean: number; cycles: number } | null>(null);
  const [freq, setFreq] = useState<number | null | undefined>(undefined);
  const [regIdx, setRegIdx] = useState<number | undefined>(undefined);
  const reg = regIdx === undefined ? undefined : Q_REG[regIdx].ok;
  const [last, setLast] = useState<number | null | undefined>(undefined);
  // Exact start date when it began within the last week.
  const [exactLast, setExactLast] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setStep("checking");
    setFreq(undefined);
    setRegIdx(undefined);
    setLast(undefined);
    setExactLast(null);
    let alive = true;
    (async () => {
      // Step A: pull recent Apple Health period days into Solis first, then
      // average every cycle found in her history.
      if (getHealthAvailability().available && (await hasUserConsentedToHealthKit())) {
        try {
          const rows = await pullDailyBiometrics(180);
          if (rows?.length) await api.healthSync(rows);
        } catch {
          /* fall through to what is already synced */
        }
      }
      try {
        const r = await api.cycleLengthEstimate();
        if (!alive) return;
        if (r.mean_days) {
          setFound({ mean: r.mean_days, cycles: r.cycles });
          setStep("found");
          return;
        }
      } catch {
        /* no estimate available */
      }
      if (alive) setStep("quiz");
    })();
    return () => {
      alive = false;
    };
  }, [visible]);

  const lastStart = exactLast || (last != null ? isoDaysAgo(last) : null);
  const finishQuiz = () => {
    const lastIso = lastStart && (exactLast || !hasLastPeriod) ? { last_period_start: lastStart } : {};
    if (freq != null && reg) {
      onDone({ cycle_avg_length: freq, cycle_length_unknown: false, ...lastIso });
    } else {
      setStep("baseline");
    }
  };

  const ready = freq !== undefined && reg !== undefined && last !== undefined;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="cycle-unknown-sheet">
          <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            {step === "checking" ? (
              <View style={styles.center} testID="cycle-unknown-checking">
                <ActivityIndicator color={colors.primary} />
                <Text style={styles.body}>
                  {Platform.OS === "android"
                    ? "Checking your Health Connect period history…"
                    : "Checking your Apple Health period history…"}
                </Text>
              </View>
            ) : null}

            {step === "found" && found ? (
              <View testID="cycle-unknown-found">
                <Text style={styles.h}>Found in your history</Text>
                <Text style={styles.body}>
                  Your logged period history shows an average cycle of {found.mean} days across {found.cycles}{" "}
                  {found.cycles === 1 ? "cycle" : "cycles"}.
                </Text>
                <Btn
                  testID="cycle-unknown-use-found"
                  label={`Use ${found.mean} days`}
                  onPress={() => onDone({ cycle_avg_length: found.mean, cycle_length_unknown: false })}
                />
                <Btn testID="cycle-unknown-to-quiz" label="Answer 3 quick questions instead" ghost onPress={() => setStep("quiz")} />
              </View>
            ) : null}

            {step === "quiz" ? (
              <View testID="cycle-unknown-quiz">
                <Text style={styles.h}>A quick estimate</Text>
                <Text style={styles.body}>No period history yet, so three quick questions:</Text>
                <Question
                  title="1. How often do your periods usually come?"
                  options={Q_FREQ.map((o) => o.label)}
                  picked={Q_FREQ.findIndex((o) => o.days === freq)}
                  onPick={(i) => setFreq(Q_FREQ[i].days)}
                  testID="quiz-freq"
                />
                <Question
                  title="2. How regular are they?"
                  options={Q_REG.map((o) => o.label)}
                  picked={regIdx ?? -1}
                  onPick={(i) => setRegIdx(i)}
                  testID="quiz-reg"
                />
                <Question
                  title="3. When did your last period start?"
                  options={Q_LAST.map((o) => o.label)}
                  picked={Q_LAST.findIndex((o) => o.ago === last)}
                  onPick={(i) => {
                    setLast(Q_LAST[i].ago);
                    if (i !== 0) setExactLast(null);
                  }}
                  testID="quiz-last"
                />
                {last === 3 ? (
                  <View testID="quiz-last-exact">
                    <ProfileDateField
                      testIDPrefix="quiz-last-date"
                      label="Exact start date"
                      helper="Pick the day it started so Solis can calibrate right away."
                      value={exactLast}
                      onChange={(iso) => setExactLast(iso)}
                      minDate={new Date(Date.now() - 7 * 86400000)}
                      maxDate={new Date()}
                    />
                  </View>
                ) : null}
                <Btn testID="cycle-unknown-quiz-done" label="Continue" disabled={!ready} onPress={finishQuiz} />
              </View>
            ) : null}

            {step === "baseline" ? (
              <View testID="cycle-unknown-baseline">
                <Text style={styles.h}>Starting with a standard baseline</Text>
                <Text style={styles.body}>{BASELINE_NOTE}</Text>
                <Text style={styles.body}>Until then, Solis won't show a "Next period" prediction.</Text>
                <Btn
                  testID="cycle-unknown-use-baseline"
                  label="Use the 28-day baseline"
                  onPress={() =>
                    onDone({
                      cycle_avg_length: 28,
                      cycle_length_unknown: true,
                      ...(lastStart && (exactLast || !hasLastPeriod) ? { last_period_start: lastStart } : {}),
                    })
                  }
                />
              </View>
            ) : null}

            <Btn testID="cycle-unknown-cancel" label="Cancel" ghost onPress={onClose} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Question({
  title,
  options,
  picked,
  onPick,
  testID,
}: {
  title: string;
  options: string[];
  picked: number;
  onPick: (i: number) => void;
  testID: string;
}) {
  return (
    <View style={{ marginTop: 14 }} testID={testID}>
      <Text style={styles.q}>{title}</Text>
      <View style={styles.opts}>
        {options.map((o, i) => (
          <TouchableOpacity
            key={o}
            testID={`${testID}-${i}`}
            onPress={() => onPick(i)}
            style={[styles.opt, picked === i && styles.optOn]}
          >
            <Text style={[styles.optText, picked === i && styles.optTextOn]}>{o}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function Btn({
  label,
  onPress,
  ghost,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  ghost?: boolean;
  disabled?: boolean;
  testID: string;
}) {
  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={[styles.btn, ghost && styles.btnGhost, disabled && { opacity: 0.4 }]}
      accessibilityRole="button"
    >
      <Text style={[styles.btnText, ghost && styles.btnGhostText]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: 20,
    paddingBottom: 32,
    maxHeight: "88%",
  },
  center: { alignItems: "center", gap: 12, paddingVertical: 24 },
  h: { color: colors.textPrimary, fontSize: 19, fontWeight: "700", marginBottom: 8 },
  body: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 8 },
  q: { color: colors.textPrimary, fontSize: 14.5, fontWeight: "600", marginBottom: 8 },
  opts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  opt: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  optOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  optText: { color: colors.textPrimary, fontSize: 13.5 },
  optTextOn: { color: colors.surface, fontWeight: "600" },
  btn: {
    marginTop: 16,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  btnGhost: { backgroundColor: "transparent", marginTop: 8 },
  btnText: { color: colors.surface, fontSize: 15, fontWeight: "700" },
  btnGhostText: { color: colors.primary },
});
