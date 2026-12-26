/**
 * app/sign-in.tsx — account screen opened from Settings.
 *
 *   /sign-in                  sign in (switchable to "Create account")
 *   /sign-in?mode=register    create an account from this guest account
 *   /sign-in?mode=password    change password (signed in)
 */
import React, { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { router, useLocalSearchParams } from "expo-router";

import ScreenChrome from "@/src/components/ScreenChrome";
import EmailAuthForm from "@/src/components/EmailAuthForm";
import { authErrorMessage, useAuth } from "@/src/lib/auth-context";
import { colors, radius } from "@/src/theme";

export default function SignInScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const auth = useAuth();
  const changing = mode === "password" && auth.status === "authenticated";

  return (
    <ScreenChrome title={changing ? "Change password" : "Account"}>
      <KeyboardAwareScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        {changing ? (
          <ChangePassword />
        ) : (
          <>
            <Text style={styles.title}>{mode === "register" ? "Create your account" : "Sign in"}</Text>
            <Text style={styles.lede}>
              Your health records stay on this phone. An account keeps your plan and lets you restore a
              backup on a new phone.
            </Text>
            <EmailAuthForm
              initialMode={mode === "register" ? "register" : "signin"}
              testID="signin-auth"
              onDone={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
            />
          </>
        )}
      </KeyboardAwareScrollView>
    </ScreenChrome>
  );
}

function ChangePassword() {
  const auth = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    if (!current) return setError("Enter your current password.");
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    if (next !== confirm) return setError("New passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      await auth.changePassword(current, next);
      Alert.alert("Password changed", "Other phones signed in to this account have been signed out.");
      router.back();
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const field = (value: string, set: (v: string) => void, placeholder: string, testID: string, complete: "current-password" | "new-password") => (
    <TextInput
      testID={testID}
      style={styles.input}
      placeholder={placeholder}
      placeholderTextColor={colors.textFaint}
      value={value}
      onChangeText={(v) => { set(v); setError(null); }}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={complete}
      editable={!busy}
    />
  );

  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.title}>Change password</Text>
      {auth.status === "authenticated" ? <Text style={styles.lede}>{auth.user.email}</Text> : null}
      {field(current, setCurrent, "Current password", "pw-current", "current-password")}
      {field(next, setNext, "New password (min 8 characters)", "pw-new", "new-password")}
      {field(confirm, setConfirm, "Confirm new password", "pw-confirm", "new-password")}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <TouchableOpacity testID="pw-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.8 }]}>
        {busy ? <ActivityIndicator color={colors.bg} /> : <Text style={styles.submitText}>Save new password</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 64, paddingBottom: 40 },
  title: { fontSize: 24, fontWeight: "300", color: colors.textPrimary, marginBottom: 6 },
  lede: { fontSize: 13.5, lineHeight: 20, color: colors.textMuted, marginBottom: 16 },
  input: {
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    fontSize: 15,
    color: colors.textPrimary,
  },
  error: { color: colors.danger, fontSize: 12.5, lineHeight: 18, paddingHorizontal: 4 },
  submit: {
    height: 52,
    marginTop: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDeep,
    alignItems: "center",
    justifyContent: "center",
  },
  submitText: { color: colors.bg, fontSize: 15, fontWeight: "700", letterSpacing: 0.3 },
});
