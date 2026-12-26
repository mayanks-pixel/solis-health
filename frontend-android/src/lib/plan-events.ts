// Tiny in-app signal: "the user's plan just changed" (verified purchase or
// restore). Screens that are already mounted (Solis, Vault) listen and
// re-fetch so the new tier shows without switching tabs or restarting.
type Listener = () => void;

const listeners = new Set<Listener>();

export function emitPlanChanged(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch { /* one listener failing must not block the others */ }
  });
}

export function onPlanChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
