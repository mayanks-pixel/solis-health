// Phase 2b · Item #8 — Inline micro-checkbox confirmation chips.
//
// When Solis recommends a profile addition (a supplement, condition,
// pathology, or lifestyle pattern) she embeds a `[[add:type:slug|Label]]`
// marker into her reply. The chat surface parses these markers into
// structured `ProfileSuggestion` records and renders them BELOW the
// assistant bubble as tap-to-confirm chips. One tap → PUT /api/profile
// /additions → the addition lives on the user's profile forever.
//
// Visual contract: calm, low-contrast, NOT a wall of buttons. Each chip
// reads "Add <Label> to your profile?" with a square check toggle on the
// trailing edge. Tap toggles the check and fires the API call.
import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius } from "@/src/theme";
import { api } from "@/src/lib/api";
import type { ProfileSuggestion } from "@/src/lib/suggestion-parser";

interface Props {
  suggestions: ProfileSuggestion[];
  testID?: string;
}

const TYPE_LABEL: Record<ProfileSuggestion["type"], string> = {
  supplement: "supplement",
  condition: "condition",
  pathology: "pathology",
  lifestyle: "lifestyle",
};

interface ChipState {
  status: "idle" | "saving" | "saved" | "error";
  errorMsg?: string;
}

export default function SuggestionChips({ suggestions, testID }: Props) {
  const [state, setState] = useState<Record<string, ChipState>>({});

  if (!suggestions || suggestions.length === 0) return null;

  const confirm = async (s: ProfileSuggestion) => {
    const key = `${s.type}:${s.slug}`;
    if (state[key]?.status === "saving" || state[key]?.status === "saved") return;
    setState((prev) => ({ ...prev, [key]: { status: "saving" } }));
    try {
      await api.addProfileSuggestion({ type: s.type, slug: s.slug, label: s.label });
      setState((prev) => ({ ...prev, [key]: { status: "saved" } }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setState((prev) => ({ ...prev, [key]: { status: "error", errorMsg: msg } }));
    }
  };

  return (
    <View style={styles.wrap} testID={testID || "suggestion-chips"}>
      {suggestions.map((s) => {
        const key = `${s.type}:${s.slug}`;
        const st = state[key]?.status || "idle";
        const saved = st === "saved";
        const saving = st === "saving";
        const errored = st === "error";
        return (
          <TouchableOpacity
            key={key}
            testID={`suggestion-chip-${s.type}-${s.slug}`}
            activeOpacity={0.7}
            disabled={saving || saved}
            onPress={() => confirm(s)}
            style={[
              styles.chip,
              saved && styles.chipSaved,
              errored && styles.chipError,
            ]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: saved, disabled: saving || saved }}
            accessibilityLabel={`Add ${s.label} to your profile`}
          >
            <View style={[styles.check, saved && styles.checkSaved]}>
              {saving ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : saved ? (
                <Ionicons name="checkmark" size={14} color={colors.bg} />
              ) : (
                <View style={styles.checkInner} />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.chipPrompt}>
                {saved ? "Added to your profile" : `Add ${s.label} to your profile?`}
              </Text>
              <Text style={styles.chipMeta}>
                {TYPE_LABEL[s.type]}
                {errored && state[key]?.errorMsg ? ` · ${state[key]?.errorMsg}` : ""}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "flex-start",
    maxWidth: "92%",
    gap: 6,
    marginTop: 2,
    marginBottom: 10,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: "rgba(212,175,55,0.06)",
  },
  chipSaved: {
    backgroundColor: "rgba(212,175,55,0.14)",
    borderColor: colors.primary,
  },
  chipError: {
    borderColor: colors.terracotta,
    backgroundColor: "rgba(160,80,60,0.06)",
  },
  check: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.4,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
  },
  checkSaved: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkInner: { width: 8, height: 8, borderRadius: 2, backgroundColor: "transparent" },
  chipPrompt: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 18,
  },
  chipMeta: {
    color: colors.textMuted,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    fontWeight: "600",
    marginTop: 2,
  },
});
