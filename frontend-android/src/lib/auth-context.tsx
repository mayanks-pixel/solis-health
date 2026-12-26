/**
 * AuthContext — email + password sign-in on backend-v2.
 *
 * Every phone has a v2 session from its first request (a guest account,
 * POST /v2/auth/device, owned by api.ts). "Create account" sends email +
 * password to POST /v2/auth/register with that guest session, and v2 upgrades
 * the same account in place. "Sign in" (POST /v2/auth/login) returns an
 * existing account; the phone's guest data then joins it (adoptUserId).
 * Health data never leaves the phone either way.
 *
 * Storage:
 *   • session (token, account id, kind) → expo-secure-store, in api.ts
 *   • last confirmed user → expo-secure-store, so an offline cold start
 *     still opens signed in
 *   • the password is never stored on the phone
 *
 * Auth states:
 *   loading         (reading the stored session)
 *   guest           (guest account, everything works)
 *   authenticated   (email account)
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";

import { setWearableAuth } from "@/src/lib/wearable-gate";
import { applyGuestTrialClaim, markTrialClaimDeleted } from "@/src/lib/trial-claim";
import { wipeAllLocal } from "@/src/lib/local-store";
import { clearKeychainBaseline } from "@/src/lib/onboarding-cache";
import { disableAutoBackup } from "@/src/lib/backup";
import {
  V2,
  authHeaders,
  ensureSession,
  forgetUserId,
  getDeviceId,
  loadSession,
  setSession,
  setUnauthorizedHandler,
} from "@/src/lib/api";
import { legacyErrorText } from "@/src/lib/v2-routes";

// Last confirmed profile, so an offline cold start still opens signed in.
const USER_KEY = "solis.session_user";

/** True only when the server rejected the session itself (401). */
export function isDeadSession(e: unknown): boolean {
  return /^API 401\b/.test(String((e as Error)?.message ?? e));
}

export type AuthProvider = "email" | null;

export interface AuthUser {
  user_id: string;
  email: string;
  name: string;
  picture: string;
  provider: AuthProvider;
  /** Providers attached to this account. */
  linked_providers?: string[];
  /** Unused on v2 (one name per account); kept for the settings screen. */
  name_conflict?: string[];
  /** The account id; RevenueCat's app user id. */
  app_account_token?: string;
  country?: string | null;
  date_of_birth?: string | null;
}

export type AuthState =
  | { status: "loading"; user: null }
  | { status: "guest"; user: null }
  | { status: "authenticated"; user: AuthUser };

type AuthContextValue = AuthState & {
  /** Sign in to an existing account. Throws an Error whose message can be shown. */
  signInWithEmail: (email: string, password: string) => Promise<void>;
  /** Create an account from this phone's guest account. Throws like signInWithEmail. */
  registerWithEmail: (email: string, password: string) => Promise<void>;
  /** Change the password (other phones are signed out). Throws like signInWithEmail. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /** End the session; the phone continues as a new guest. */
  signOut: () => Promise<void>;
  /** Permanently delete the account server-side, then wipe local state. */
  deleteAccount: () => Promise<void>;
  /** Save the display name on the account. */
  chooseName: (name: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function storeGet(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    try { return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null; } catch { return null; }
  }
  try { return await SecureStore.getItemAsync(key); } catch { return null; }
}
async function storeSet(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(key, value); } catch { /* ignore */ }
    return;
  }
  try { await SecureStore.setItemAsync(key, value); } catch { /* ignore */ }
}
async function storeDelete(key: string): Promise<void> {
  if (Platform.OS === "web") {
    try { if (typeof localStorage !== "undefined") localStorage.removeItem(key); } catch { /* ignore */ }
    return;
  }
  try { await SecureStore.deleteItemAsync(key); } catch { /* ignore */ }
}

// ---- v2 account calls ---------------------------------------------------------
interface MeView {
  account_id: string;
  kind: "guest" | "email";
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  country: string | null;
  date_of_birth: string | null;
}

async function v2(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${V2}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(await authHeaders()),
      ...((init.headers as Record<string, string>) || {}),
    },
  });
  const txt = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`API ${res.status}: ${legacyErrorText(txt).slice(0, 300)}`);
  return txt ? JSON.parse(txt) : null;
}

/** The server's sentence for a failed auth call ("Email or password is incorrect."). */
export function authErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const m = /^API (\d+): ([\s\S]*)$/.exec(msg);
  if (!m) return /network|fetch/i.test(msg) ? "Couldn't reach Solis. Check your connection and try again." : msg;
  try {
    const d = JSON.parse(m[2]).detail;
    if (typeof d === "string") return d;
    if (d && typeof d.message === "string") return d.message;
  } catch { /* not JSON */ }
  return "Something went wrong. Please try again.";
}

function toUser(me: MeView): AuthUser {
  const name = [me.first_name, me.last_name].filter(Boolean).join(" ");
  return {
    user_id: me.account_id,
    email: me.email || "",
    name,
    picture: "",
    provider: "email",
    linked_providers: ["email"],
    app_account_token: me.account_id,
    country: me.country,
    date_of_birth: me.date_of_birth,
  };
}

// ---------------------------------------------------------------------------

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading", user: null });
  const bootedRef = useRef(false);

  useEffect(() => {
    setWearableAuth(state);
  }, [state]);
  // Free-trial claim lives in the Keystore (survives reinstall).
  useEffect(() => {
    if (state.status === "guest") void applyGuestTrialClaim();
  }, [state.status]);

  useEffect(() => {
    if (state.status === "authenticated") void storeSet(USER_KEY, JSON.stringify(state.user));
  }, [state]);

  /** Back to a guest: the next request creates a fresh guest account. */
  const clearAuth = useCallback(async () => {
    await storeDelete(USER_KEY);
    await forgetUserId();
    setState({ status: "guest", user: null });
  }, []);

  // A signed-in session the server no longer accepts (account deleted on
  // another phone, session revoked): back to the welcome screen as a guest.
  useEffect(() => {
    setUnauthorizedHandler(async () => {
      await clearAuth();
      try { router.replace("/gateway"); } catch { /* router not mounted yet */ }
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuth]);

  const hydrate = useCallback(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const me = (await v2("/me")) as MeView;
        if (me.kind === "email") {
          setState({ status: "authenticated", user: toUser(me) });
        } else {
          setState({ status: "guest", user: null });
        }
        return;
      } catch (e) {
        if (isDeadSession(e)) {
          await clearAuth();
          return;
        }
        if (attempt < 2) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    // Offline: stay signed in from the stored copy until the server answers.
    const cached = await storeGet(USER_KEY);
    if (cached) {
      try {
        const u = JSON.parse(cached) as AuthUser;
        setState({ status: "authenticated", user: u });
        return;
      } catch { /* corrupt copy */ }
    }
    setState({ status: "guest", user: null });
  }, [clearAuth]);

  // Boot: a stored signed-in session -> check it; otherwise a guest.
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    (async () => {
      const s = await loadSession();
      if (!s || s.kind !== "email") {
        setState({ status: "guest", user: null });
        return;
      }
      await hydrate();
    })();
  }, [hydrate]);

  const finishSignIn = useCallback(async (s: { token: string; account_id: string }) => {
    await setSession({ token: s.token, account_id: s.account_id, kind: "email" });
    await hydrate();
  }, [hydrate]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await ensureSession();
    const s = await v2("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: email.trim(), password, device_id: await getDeviceId() }),
    });
    await finishSignIn(s);
  }, [finishSignIn]);

  const registerWithEmail = useCallback(async (email: string, password: string) => {
    // The current guest session goes along, so v2 upgrades this same account.
    await ensureSession();
    const s = await v2("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: email.trim(), password, device_id: await getDeviceId() }),
    });
    await finishSignIn(s);
  }, [finishSignIn]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const s = await v2("/auth/password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
    await setSession({ token: s.token, account_id: s.account_id, kind: "email" });
  }, []);

  const signOut = useCallback(async () => {
    try { await v2("/auth/logout", { method: "POST" }); } catch { /* already gone */ }
    await disableAutoBackup().catch(() => undefined);
    await clearKeychainBaseline();
    await clearAuth();
  }, [clearAuth]);

  const deleteAccount = useCallback(async () => {
    // Server first: if this throws, nothing local is touched and the user can retry.
    await v2("/me", { method: "DELETE" });
    await markTrialClaimDeleted();
    await wipeAllLocal();
    await clearKeychainBaseline();
    await disableAutoBackup().catch(() => undefined);
    await storeDelete("solis.gateway_seen");
    await storeDelete("solis.health.last_sync");
    try { await AsyncStorage.clear(); } catch { /* ignore */ }
    await clearAuth();
  }, [clearAuth]);

  const chooseName = useCallback(async (name: string) => {
    const parts = name.trim().split(/\s+/);
    const first_name = parts.shift() || "";
    const last_name = parts.join(" ");
    const me = (await v2("/me", {
      method: "PATCH",
      body: JSON.stringify({ first_name, last_name }),
    })) as MeView;
    if (me.kind === "email") setState({ status: "authenticated", user: toUser(me) });
  }, []);

  // Re-check when the app comes back, so a second phone notices a deleted account.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active" || state.status !== "authenticated") return;
      void v2("/me").catch(async (e) => {
        if (isDeadSession(e)) await clearAuth();
      });
    });
    return () => sub.remove();
  }, [state.status, clearAuth]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state, signInWithEmail, registerWithEmail, changePassword, signOut, deleteAccount, chooseName,
    }),
    [state, signInWithEmail, registerWithEmail, changePassword, signOut, deleteAccount, chooseName],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
