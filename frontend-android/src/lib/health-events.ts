// Tiny in-app signal: "new Apple Health / wearable data was just synced".
// Screens that are already mounted (Today) listen and re-read, so new
// readings appear without pull-to-refresh or switching tabs.
type Listener = () => void;

const listeners = new Set<Listener>();

export function emitHealthDataChanged(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch { /* one listener failing must not block the others */ }
  });
}

export function onHealthDataChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
