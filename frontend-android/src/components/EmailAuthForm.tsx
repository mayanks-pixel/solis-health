/**
 * Email + password form: "Sign in" to an existing account or "Create account"
 * from this phone's guest account (backend-v2 /auth/login, /auth/register).
 * Errors show inline, in the server's own words ("Email or password is
 * incorrect."). The password is never stored on the phone.
 */
import React, { useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

import { colors, radius, softShadow } from "@/src/theme";
import { authErrorMessage, useAuth } from "@/src/lib/auth-context";

export type EmailAuthMode = "signin" | "register";

const MIN_PASSWORD = 8;

export default function EmailAuthForm({
  initialMode = "signin",
  onDone,
  testID = "email-auth",
}: {
  initialMode?: EmailAuthMode;
  /** Called after a successful sign-in / sign-up. */
  onDone?: () => void;
  testID?: string;
}) {
  const auth = useAuth();
  const [mode, setMode] = useState<EmailAuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  const register = mode === "register";

  const validate = (): string | null => {
    if (!/^\S+@\S+\.\S{2,}$/.test(email.trim())) return "Enter a valid email address.";
    if (!password) return "Enter your password.";
    if (register && password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
    if (register && password !== confirm) return "Passwords don't match.";
    return null;
  };

  const submit = async () => {
    if (busy) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (register) await auth.registerWithEmail(email, password);
      else await auth.signInWithEmail(email, password);
      setPassword("");
      setConfirm("");
      onDone?.();
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode(register ? "signin" : "register");
    setError(null);
    setConfirm("");
  };

  return (
    <View style={styles.wrap} testID={testID}>
      <TextInput
        testID={`${testID}-email`}
        style={styles.input}
        placeholder="Email"
        placeholderTextColor={colors.textFaint}
        value={email}
        onChangeText={(v) => { setEmail(v); setError(null); }}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        editable={!busy}
      />
      <View style={styles.passwordRow}>
        <TextInput
          ref={passwordRef}
          testID={`${testID}-password`}
          style={[styles.input, styles.passwordInput]}
          placeholder={register ? `Password (min ${MIN_PASSWORD} characters)` : "Password"}
          placeholderTextColor={colors.textFaint}
          value={password}
          onChangeText={(v) => { setPassword(v); setError(null); }}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={register ? "new-password" : "current-password"}
          textContentType={register ? "newPassword" : "password"}
          returnKeyType={register ? "next" : "go"}
          onSubmitEditing={() => (register ? confirmRef.current?.focus() : void submit())}
          editable={!busy}
        />
        <TouchableOpacity
          onPress={() => setShowPassword((v) => !v)}
          style={styles.showBtn}
          accessibilityLabel={showPassword ? "Hide password" : "Show password"}
        >
          <Text style={styles.showText}>{showPassword ? "Hide" : "Show"}</Text>
        </TouchableOpacity>
      </View>
      {register ? (
        <TextInput
          ref={confirmRef}
          testID={`${testID}-confirm`}
          style={styles.input}
          placeholder="Confirm password"
          placeholderTextColor={colors.textFaint}
          value={confirm}
          onChangeText={(v) => { setConfirm(v); setError(null); }}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          editable={!busy}
        />
      ) : null}

      {error ? (
        <Text style={styles.error} testID={`${testID}-error`} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      <TouchableOpacity
        testID={`${testID}-submit`}
        onPress={submit}
        disabled={busy}
        activeOpacity={0.88}
        style={[styles.submit, busy && styles.submitBusy]}
      >
        {busy ? (
          <ActivityIndicator color={colors.bg} />
        ) : (
          <Text style={styles.submitText}>{register ? "Create account" : "Sign in"}</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity onPress={switchMode} disabled={busy} style={styles.switch} testID={`${testID}-switch`}>
        <Text style={styles.switchText}>
          {register ? "Already have an account? " : "New to Solis? "}
          <Text style={styles.switchLink}>{register ? "Sign in" : "Create an account"}</Text>
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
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
  passwordRow: { justifyContent: "center" },
  passwordInput: { paddingRight: 64 },
  showBtn: { position: "absolute", right: 6, height: 50, paddingHorizontal: 12, justifyContent: "center" },
  showText: { color: colors.primaryDeep, fontSize: 12.5, fontWeight: "600" },
  error: { color: colors.danger, fontSize: 12.5, lineHeight: 18, paddingHorizontal: 4 },
  submit: {
    height: 52,
    marginTop: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDeep,
    alignItems: "center",
    justifyContent: "center",
    ...softShadow({ opacity: 0.08, radius: 12 }),
  },
  submitBusy: { opacity: 0.8 },
  submitText: { color: colors.bg, fontSize: 15, fontWeight: "700", letterSpacing: 0.3 },
  switch: { alignSelf: "center", minHeight: 40, justifyContent: "center", paddingHorizontal: 8 },
  switchText: { color: colors.textMuted, fontSize: 13 },
  switchLink: { color: colors.primaryDeep, fontWeight: "700" },
});
