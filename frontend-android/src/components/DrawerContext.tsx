import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

interface DrawerContextValue {
  open: boolean;
  show: () => void;
  hide: () => void;
  toggle: () => void;
}

const DrawerCtx = createContext<DrawerContextValue | null>(null);

export function DrawerProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((v) => !v), []);
  const value = useMemo(() => ({ open, show, hide, toggle }), [open, show, hide, toggle]);
  return <DrawerCtx.Provider value={value}>{children}</DrawerCtx.Provider>;
}

export function useDrawer(): DrawerContextValue {
  const ctx = useContext(DrawerCtx);
  if (!ctx) {
    // Safe fallback so screens importing this outside the provider don't crash.
    return {
      open: false,
      show: () => {},
      hide: () => {},
      toggle: () => {},
    };
  }
  return ctx;
}
