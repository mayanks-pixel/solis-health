import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

import type { TtsUsageBlock } from "@/src/lib/subscription";

interface SoftPaywallState {
  visible: boolean;
  status: TtsUsageBlock | null;
  /** Trigger the sheet if the status block warrants it; idempotent within a session. */
  triggerFromStatus: (status: TtsUsageBlock) => void;
  hide: () => void;
  /** Manually open (e.g. from a settings test button). */
  show: (status?: TtsUsageBlock | null) => void;
}

const Ctx = createContext<SoftPaywallState | null>(null);

/**
 * Soft-paywall sheet controller.
 *
 * The sheet is meant as a one-off taster nudge per session.  After the
 * user dismisses it (or upgrades), we suppress re-triggers for the same
 * tier in the same session so we don't become naggy.  The backend remains
 * the source of truth via `/api/usage/tts` → `soft_paywall_active`.
 */
export function SoftPaywallProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<TtsUsageBlock | null>(null);
  const suppressedTiers = useRef<Set<string>>(new Set());

  const hide = useCallback(() => {
    setVisible(false);
    if (status?.tier_id) {
      suppressedTiers.current.add(status.tier_id);
    }
  }, [status?.tier_id]);

  const triggerFromStatus = useCallback((s: TtsUsageBlock) => {
    if (!s.soft_paywall_active) return;
    if (suppressedTiers.current.has(s.tier_id)) return;
    setStatus(s);
    setVisible(true);
  }, []);

  const show = useCallback((s?: TtsUsageBlock | null) => {
    if (s) setStatus(s);
    setVisible(true);
  }, []);

  const value = useMemo(
    () => ({ visible, status, triggerFromStatus, hide, show }),
    [visible, status, triggerFromStatus, hide, show],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSoftPaywall(): SoftPaywallState {
  const v = useContext(Ctx);
  if (!v) {
    // Safe fallback so callers outside the provider don't crash.
    return {
      visible: false,
      status: null,
      triggerFromStatus: () => {},
      hide: () => {},
      show: () => {},
    };
  }
  return v;
}
