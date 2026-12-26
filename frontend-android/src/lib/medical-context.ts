/**
 * Sprint E — Medical Context hook + cache.
 *
 * Loads the adaptive context envelope from /api/profile/medical-context
 * once per app session, caches it in memory, and surfaces a stable
 * {tags, atmospheric_mode, default_tab, longevity_register, vault_filter}
 * shape that every screen can hook into.
 *
 * The envelope drives:
 *   * Today / Solis chip rows (calm pills)
 *   * Splash → atmospheric users land on /insights, not /today
 *   * Vault filter / persona register
 */
import { useCallback, useEffect, useState } from "react";

import { useFocusEffect } from "expo-router";

import { api } from "@/src/lib/api";

export type MedicalContextTag = {
  id: string;
  label: string;
  severity: "structural" | "context" | "pharma" | "info";
  suppresses_cycle: boolean;
};

export type MedicalContext = {
  tags: MedicalContextTag[];
  atmospheric_mode: boolean;
  default_tab: "today" | "insights";
  longevity_register: boolean;
  vault_filter: "atmospheric" | "cyclic";
  reason: string;
};

const EMPTY: MedicalContext = {
  tags: [],
  atmospheric_mode: false,
  default_tab: "today",
  longevity_register: false,
  vault_filter: "cyclic",
  reason: "loading",
};

let _cache: MedicalContext | null = null;
let _inflight: Promise<MedicalContext> | null = null;
const _subscribers = new Set<(ctx: MedicalContext) => void>();

export function getCachedMedicalContext(): MedicalContext | null {
  return _cache;
}

export async function fetchMedicalContext(force = false): Promise<MedicalContext> {
  if (!force && _cache) return _cache;
  if (_inflight) return _inflight;
  _inflight = (async () => {
    try {
      const data = await api.getMedicalContext();
      _cache = data as MedicalContext;
    } catch (e) {
      _cache = EMPTY;
    }
    _subscribers.forEach((cb) => cb(_cache as MedicalContext));
    _inflight = null;
    return _cache as MedicalContext;
  })();
  return _inflight;
}

export function useMedicalContext(): {
  context: MedicalContext;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const [context, setContext] = useState<MedicalContext>(_cache ?? EMPTY);
  const [loading, setLoading] = useState<boolean>(!_cache);

  const refresh = useCallback(async () => {
    setLoading(true);
    const next = await fetchMedicalContext(true);
    setContext(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    if (!_cache) {
      fetchMedicalContext().then((c) => {
        if (mounted) {
          setContext(c);
          setLoading(false);
        }
      });
    } else {
      setLoading(false);
    }
    const sub = (c: MedicalContext) => {
      if (mounted) setContext(c);
    };
    _subscribers.add(sub);
    return () => {
      mounted = false;
      _subscribers.delete(sub);
    };
  }, []);

  // Today/Vault stay mounted while she edits Profile, so the mount-only
  // fetch above kept showing conditions she had switched off. Re-read on
  // every return to the screen.
  useFocusEffect(
    useCallback(() => {
      void fetchMedicalContext(true);
    }, []),
  );

  return { context, loading, refresh };
}
