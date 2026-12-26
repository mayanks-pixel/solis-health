// Sprint 6 — "Rule of Three" Dropdown Contract.
//
// Any selection parameter with 3+ options on the Profile screen must use
// this collapsed dropdown wrapper so the layout stays minimalist and
// premium. Supports both single-select and multi-select modes via the
// same modal sheet pattern (consistent with the date pickers in Sprint 3).

import React, { useMemo, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Pressable,
  ScrollView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";

export interface DropdownOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

interface BaseProps {
  label: string;
  placeholder?: string;
  helper?: string;
  testIDPrefix: string;
}

interface SingleProps<T extends string> extends BaseProps {
  multi?: false;
  value: T;
  options: DropdownOption<T>[];
  onChange: (next: T) => void;
}

interface MultiProps<T extends string> extends BaseProps {
  multi: true;
  value: T[];
  options: DropdownOption<T>[];
  onChange: (next: T[]) => void;
}

export function Dropdown<T extends string>(props: SingleProps<T> | MultiProps<T>) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { label, placeholder, helper, testIDPrefix, options } = props;

  const displayLabel = useMemo(() => {
    if (props.multi) {
      const picked = options.filter((o) => props.value.includes(o.value));
      if (picked.length === 0) return placeholder ?? "Select…";
      if (picked.length <= 2) return picked.map((p) => p.label).join(", ");
      return `${picked.length} selected`;
    } else {
      const picked = options.find((o) => o.value === props.value);
      return picked ? picked.label : (placeholder ?? "Select…");
    }
  }, [options, props, placeholder]);

  const handleSelect = (val: T) => {
    if (props.multi) {
      const set = new Set(props.value);
      if (set.has(val)) set.delete(val);
      else set.add(val);
      props.onChange(Array.from(set));
    } else {
      props.onChange(val);
      setOpen(false);
    }
  };

  const isSelected = (val: T): boolean =>
    props.multi ? (props.value as readonly T[]).includes(val) : props.value === val;

  const isEmpty = props.multi
    ? props.value.length === 0
    : !options.some((o) => o.value === props.value);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        testID={`${testIDPrefix}-button`}
        onPress={() => setOpen(true)}
        activeOpacity={0.85}
        style={styles.field}
        accessibilityRole="button"
        accessibilityLabel={`Open ${label.toLowerCase()} selector`}
      >
        <Text
          style={[styles.value, isEmpty && { color: colors.textFaint }]}
          numberOfLines={1}
        >
          {displayLabel}
        </Text>
        <Ionicons name="chevron-down" size={16} color={colors.textMuted} />
      </TouchableOpacity>
      {helper ? <Text style={styles.helper}>{helper}</Text> : null}

      {open ? (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={() => setOpen(false)}
        >
          <Pressable
            style={styles.overlay}
            onPress={() => setOpen(false)}
            testID={`${testIDPrefix}-modal-backdrop`}
          >
            <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation?.()}>
              <Text style={styles.sheetTitle}>{label}</Text>
              <ScrollView
                style={{ maxHeight: 380 }}
                showsVerticalScrollIndicator={false}
              >
                {options.map((opt) => {
                  const selected = isSelected(opt.value);
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      testID={`${testIDPrefix}-option-${opt.value}`}
                      onPress={() => handleSelect(opt.value)}
                      activeOpacity={0.7}
                      style={[
                        styles.optionRow,
                        selected && styles.optionRowSelected,
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.optionLabel,
                            selected && styles.optionLabelSelected,
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {opt.description ? (
                          <Text style={styles.optionDesc}>{opt.description}</Text>
                        ) : null}
                      </View>
                      {selected ? (
                        <Ionicons
                          name={props.multi ? "checkbox" : "checkmark-circle"}
                          size={18}
                          color={colors.primary}
                        />
                      ) : props.multi ? (
                        <Ionicons name="square-outline" size={18} color={colors.textFaint} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {props.multi ? (
                <TouchableOpacity
                  testID={`${testIDPrefix}-confirm`}
                  onPress={() => setOpen(false)}
                  style={styles.confirmBtn}
                  activeOpacity={0.85}
                >
                  <Text style={styles.confirmText}>{t("common.done")}</Text>
                </TouchableOpacity>
              ) : null}
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  label: { color: colors.textMuted, fontSize: 12, marginBottom: 6, letterSpacing: 0.3 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: radius.md ?? 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    minHeight: 48,
  },
  value: { color: colors.textPrimary, fontSize: 14, flex: 1 },
  helper: { color: colors.textFaint, fontSize: 11.5, marginTop: 4, lineHeight: 15 },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(31,30,27,0.55)",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  sheet: {
    backgroundColor: colors.bg,
    borderRadius: radius.lg ?? 18,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 10,
    textAlign: "center",
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    minHeight: 48,
  },
  optionRowSelected: { backgroundColor: "rgba(212,175,55,0.08)" },
  optionLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: "500" },
  optionLabelSelected: { color: colors.primaryDeep, fontWeight: "600" },
  optionDesc: { color: colors.textMuted, fontSize: 11.5, marginTop: 2 },
  confirmBtn: {
    marginTop: 8,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: "center",
  },
  confirmText: { color: Platform.OS === "ios" ? "#1F1E1B" : colors.surface, fontSize: 14, fontWeight: "600", letterSpacing: 0.3 },
});
