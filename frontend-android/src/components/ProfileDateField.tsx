// Sprint 3 — Editable date field for the Profile screen.
//
// Mirrors the onboarding DOB / Last Cycle Date modal pattern exactly so the
// two entry points feel identical. Users who skipped these fields during
// onboarding can fill them in (or update them later) without leaving Profile.
//
// Renders a touchable row showing a calendar icon + the formatted date (or
// a placeholder when empty), with a "Clear" affordance when a value is set.
// Opens a native `@react-native-community/datetimepicker` modal sheet.

import React, { useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Pressable,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";

import { colors, radius } from "@/src/theme";

function _format(d: Date): string {
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

// Local-date formatter — avoids the UTC drift from `toISOString().slice(0,10)`
// which would flip the calendar day for users in negative UTC offsets past
// midnight local time. Emits `YYYY-MM-DD` in the device's local timezone.
function _toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

interface Props {
  /** ISO string `YYYY-MM-DD` from the backend, or null when unset. */
  value: string | null;
  /** Receives an ISO string on selection, or `null` when the user clears. */
  onChange: (iso: string | null) => void;
  label: string;
  helper?: string;
  /** Hard min date — used by the picker. Defaults to 1900-01-01 for DOB
   *  flows; pass a tighter bound for last-cycle flows. */
  minDate?: Date;
  /** Hard max date — defaults to today. */
  maxDate?: Date;
  testIDPrefix: string;
}

export function ProfileDateField({
  value,
  onChange,
  label,
  helper,
  minDate,
  maxDate,
  testIDPrefix,
}: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const parsed = value ? new Date(value) : null;
  const display = parsed && !isNaN(parsed.getTime()) ? _format(parsed) : "Tap to choose a date";
  const isEmpty = !parsed || isNaN(parsed.getTime());

  // Sprint 9 — staged date state. Required so the iOS spinner's
  // "Confirm" button always commits the currently-visible wheel value
  // back to the parent, even when the user never scrolled (i.e. they
  // accepted the default). Previously the onChange of DateTimePicker
  // never fired in that no-scroll case → the PUT /api/profile write
  // was silently dropped.
  const defaultDate = parsed ?? maxDate ?? new Date();
  const [staged, setStaged] = useState<Date>(defaultDate);

  // Re-seed the staged value every time the modal opens so the wheel
  // begins where the user expects (current value, or today).
  React.useEffect(() => {
    if (open) {
      setStaged(parsed ?? maxDate ?? new Date());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const commitStaged = () => {
    const iso = _toLocalDateString(staged);
    onChange(iso);
    setOpen(false);
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <TouchableOpacity
          testID={`${testIDPrefix}-button`}
          onPress={() => setOpen(true)}
          activeOpacity={0.85}
          style={styles.field}
          accessibilityRole="button"
          accessibilityLabel={`Open ${label.toLowerCase()} picker`}
        >
          <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
          <Text style={[styles.value, isEmpty && { color: colors.textFaint }]}>
            {display}
          </Text>
        </TouchableOpacity>
        {!isEmpty ? (
          <TouchableOpacity
            testID={`${testIDPrefix}-clear`}
            onPress={() => onChange(null)}
            style={styles.clearBtn}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Clear ${label.toLowerCase()}`}
          >
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>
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
              <DateTimePicker
                value={staged}
                mode="date"
                display={Platform.OS === "ios" ? "spinner" : "default"}
                // Sprint 6 — iOS modal text visibility patch.
                // The wheel picker on iOS/iPadOS defaults to a near-white
                // text colour on our cream-paper background → invisible.
                // Force the system dark tone so all three wheels render
                // at full contrast on every iPad screen.
                textColor={Platform.OS === "ios" ? "#1F1E1B" : undefined}
                themeVariant={Platform.OS === "ios" ? "light" : undefined}
                maximumDate={maxDate ?? new Date()}
                minimumDate={minDate ?? new Date(1900, 0, 1)}
                onChange={(_e, selected) => {
                  // Sprint 9 — stage every wheel turn; commit only on
                  // Confirm (iOS) or onChange (Android dialog close).
                  if (selected) setStaged(selected);
                  if (Platform.OS !== "ios" && selected) {
                    const iso = _toLocalDateString(selected);
                    onChange(iso);
                    setOpen(false);
                  }
                }}
              />
              {Platform.OS === "ios" ? (
                <TouchableOpacity
                  testID={`${testIDPrefix}-confirm`}
                  onPress={commitStaged}
                  style={styles.confirmBtn}
                >
                  <Text style={styles.confirmText}>{t("onb.confirm")}</Text>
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
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  field: {
    flex: 1,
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
  clearBtn: { padding: 6 },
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
    marginBottom: 6,
    textAlign: "center",
  },
  confirmBtn: {
    marginTop: 8,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: colors.primary,
    alignItems: "center",
  },
  confirmText: { color: colors.surface, fontSize: 14, fontWeight: "600", letterSpacing: 0.3 },
});
