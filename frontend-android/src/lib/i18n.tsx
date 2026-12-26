/**
 * App-wide translation runtime.
 *
 * WHY THIS EXISTS: the language chips in Profile only ever wrote
 * `profile.locale`, which steered Solis's generated replies, the TTS voice and
 * transcription. The interface itself was hard-coded English, so picking
 * Italiano translated what Solis *said* and nothing the user could *read*.
 *
 * Deliberately dependency-free (no i18n library): adding one means touching
 * package.json + both lockfiles on the pod, and everything needed here is ~100
 * lines — nested keys, {{interpolation}}, an English fallback and a context that
 * re-renders the tree the moment the locale changes.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { storage } from "@/src/utils/storage";
import { api, setAppLanguage } from "@/src/lib/api";

import en from "@/src/locales/en";
import es from "@/src/locales/es";
import fr from "@/src/locales/fr";
import pt from "@/src/locales/pt";
import de from "@/src/locales/de";
import it from "@/src/locales/it";
import hi from "@/src/locales/hi";
import zh from "@/src/locales/zh";
import tl from "@/src/locales/tl";

export type Locale = "en" | "es" | "fr" | "pt" | "de" | "it" | "hi" | "zh" | "tl";

/** English is the source of truth: every other locale is checked against it. */
export type Resources = typeof en;

const RESOURCES: Record<Locale, Resources> = { en, es, fr, pt, de, it, hi, zh, tl };

export const SUPPORTED_LOCALES = Object.keys(RESOURCES) as Locale[];

const STORAGE_KEY = "solis.ui.locale";

/**
 * "it-IT" -> "it". Returns null for anything we don't ship, so the caller can
 * fall back rather than render a half-translated screen.
 */
export function normalizeLocale(tag: string | null | undefined): Locale | null {
  if (!tag) return null;
  const base = String(tag).toLowerCase().split(/[-_]/)[0];
  return (SUPPORTED_LOCALES as string[]).includes(base) ? (base as Locale) : null;
}

/** The device's language, used when the user picks "System". */
export function deviceLocale(): Locale {
  try {
    const tag = new Intl.DateTimeFormat().resolvedOptions().locale;
    return normalizeLocale(tag) ?? "en";
  } catch {
    return "en";
  }
}

const missingWarned = new Set<string>();

function lookup(res: Resources | undefined, key: string): string | undefined {
  if (!res) return undefined;
  let node: unknown = res;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/**
 * Translate. Falls back to English, then to the key itself — a missing string
 * shows up as `today.title` rather than a blank space, so gaps are obvious in
 * review instead of invisible in production.
 */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const hit = lookup(RESOURCES[locale], key) ?? lookup(RESOURCES.en, key);
  if (hit === undefined) {
    if (__DEV__ && !missingWarned.has(key)) {
      missingWarned.add(key);
      console.warn(`[i18n] missing key: ${key}`);
    }
    return key;
  }
  return interpolate(hit, vars);
}

export type TFunction = (key: string, vars?: Record<string, string | number>) => string;

interface I18nValue {
  locale: Locale;
  /** null means "follow the device" (the System chip). */
  preference: string | null;
  setLocale: (tag: string | null) => void;
  t: TFunction;
}

const I18nCtx = createContext<I18nValue>({
  locale: "en",
  preference: null,
  setLocale: () => {},
  t: (key, vars) => translate("en", key, vars),
});

export function useI18n(): I18nValue {
  return useContext(I18nCtx);
}

/** Convenience for components that only need the translator. */
export function useT(): TFunction {
  return useContext(I18nCtx).t;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  // Start on the device language so the first paint is already close, then
  // correct once the stored preference (and the profile) resolve.
  const [preference, setPreference] = useState<string | null>(null);
  const [locale, setLocaleState] = useState<Locale>(() => deviceLocale());

  const apply = useCallback((tag: string | null) => {
    setPreference(tag);
    setLocaleState(normalizeLocale(tag) ?? deviceLocale());
  }, []);

  // Hydrate: local storage first (instant, offline, survives restarts), then
  // the profile, which is the value the language chips actually write.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await storage.getItem<string>(STORAGE_KEY, "");
        if (!cancelled && stored) apply(stored === "system" ? null : stored);
      } catch {
        // fall through to the profile
      }
      try {
        const profile = await api.getProfile();
        if (!cancelled && profile?.locale) apply(profile.locale);
      } catch {
        // offline: keep whatever we already have
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  // Solis replies in this language, whatever language the user types in.
  useEffect(() => {
    setAppLanguage(locale);
  }, [locale]);

  const setLocale = useCallback(
    (tag: string | null) => {
      // Switch the UI immediately; persistence is best-effort behind it.
      apply(tag);
      void storage.setItem(STORAGE_KEY, tag ?? "system");
    },
    [apply],
  );

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      preference,
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
    }),
    [locale, preference, setLocale],
  );

  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}
