/**
 * use-longevity-mode.ts — Phase 14d-Final Sprint A
 *
 * Exposes the global Post-Menopausal Longevity flag the rest of the app reads
 * to suppress menstrual / cycle / bleeding vocabulary and substitute it with
 * longevity / cellular-vitality framing.
 *
 * Source of truth: `profile.longevity_mode` from the backend.
 * Local mirror: AsyncStorage key `solis.longevity_mode.v1` for instant boot
 *   reads before the /api/profile round-trip resolves.
 */
import { useCallback, useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";
import { api, Profile } from "@/src/lib/api";

const LS_KEY = "solis.longevity_mode.v1";

// Simple module-level subscriber set so a single profile fetch updates every
// mounted consumer in one beat.
type Listener = (val: boolean) => void;
const listeners = new Set<Listener>();
let current: boolean | null = null;

async function hydrateFromCache(): Promise<boolean> {
  const v = await storage.getItem<boolean>(LS_KEY, false);
  return Boolean(v);
}

export async function setLongevityMode(val: boolean): Promise<void> {
  current = val;
  await storage.setItem(LS_KEY, val);
  listeners.forEach((l) => l(val));
}

export async function refreshLongevityFromProfile(): Promise<boolean> {
  try {
    const p: Profile = await api.getProfile();
    const v = Boolean(p?.longevity_mode);
    await setLongevityMode(v);
    return v;
  } catch {
    return current ?? (await hydrateFromCache());
  }
}

export function useLongevityMode(): {
  longevity: boolean;
  ready: boolean;
  refresh: () => Promise<boolean>;
} {
  const [longevity, setLong] = useState<boolean>(current ?? false);
  const [ready, setReady] = useState<boolean>(current !== null);

  useEffect(() => {
    let mounted = true;
    const onChange: Listener = (v) => {
      if (!mounted) return;
      setLong(v);
      setReady(true);
    };
    listeners.add(onChange);

    (async () => {
      if (current === null) {
        const cached = await hydrateFromCache();
        current = cached;
        if (mounted) {
          setLong(cached);
          setReady(true);
        }
      } else if (mounted) {
        setLong(current);
        setReady(true);
      }
      // Always reconcile with the server in the background.
      await refreshLongevityFromProfile();
    })();

    return () => {
      mounted = false;
      listeners.delete(onChange);
    };
  }, []);

  const refresh = useCallback(() => refreshLongevityFromProfile(), []);
  return { longevity, ready, refresh };
}

/**
 * Final string-level substitution applied to any user-facing copy that may
 * leak menstrual vocabulary while longevity is active. Keep this in sync with
 * the backend `apply_longevity_filter` regex set.
 */
const LONGEVITY_SUBS: { re: RegExp; with: string }[] = [
  { re: /\bmenstrual cycle\b/gi, with: "somatic rhythm" },
  { re: /\bmenstrual\b/gi,        with: "somatic" },
  { re: /\bperiods?\b/gi,         with: "rhythm" },
  { re: /\bcycle phase\b/gi,      with: "rhythm window" },
  { re: /\bcycle day\b/gi,        with: "rhythm day" },
  { re: /\bcycles?\b/gi,          with: "rhythm" },
  { re: /\bovulation\b/gi,        with: "mid-rhythm peak" },
  { re: /\bovulating\b/gi,        with: "in your mid-rhythm peak" },
  { re: /\bfollicular\b/gi,       with: "early-rhythm" },
  { re: /\bluteal\b/gi,           with: "late-rhythm" },
  { re: /\bPMS\b/g,               with: "late-rhythm wave" },
  { re: /\bPMDD\b/g,              with: "late-rhythm wave" },
  { re: /\bbleed(?:ing)?\b/gi,    with: "rhythm reset" },
  { re: /\bcramps?\b/gi,          with: "abdominal tension" },
];

export function applyLongevityFilter(s: string, on: boolean): string {
  if (!on || !s) return s;
  let out = s;
  for (const sub of LONGEVITY_SUBS) out = out.replace(sub.re, sub.with);
  return out;
}
