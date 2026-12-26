/**
 * Live Vault profile count ({activeVaultCount}). Fetched once from
 * GET /v2/vault/articles (counts.professionals) and cached, so copy always shows the true number of
 * active professional profiles instead of a hard-coded figure.
 */
import { useEffect, useState } from "react";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;
// Shown only until the live count arrives (or if it fails): a scalable,
// still-true phrase.
export const VAULT_COUNT_FALLBACK = "450+";

let cached: number | null = null;
let inflight: Promise<number | null> | null = null;

export function fetchVaultCount(): Promise<number | null> {
  if (cached !== null) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch(`${BASE}/v2/vault/articles`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        cached = typeof j?.counts?.professionals === "number" ? j.counts.professionals : null;
        return cached;
      })
      .catch(() => null)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Last known count as display text ("475"), or the fallback phrase. */
export function vaultCountText(): string {
  if (cached === null) void fetchVaultCount();
  return cached !== null ? String(cached) : VAULT_COUNT_FALLBACK;
}

/** Replaces every {activeVaultCount} token in a string. */
export function withVaultCount(s: string, count: string = vaultCountText()): string {
  return s.split("{activeVaultCount}").join(count);
}

export function useVaultCount(): string {
  const [text, setText] = useState(vaultCountText());
  useEffect(() => {
    let alive = true;
    fetchVaultCount().then((n) => {
      if (alive && n !== null) setText(String(n));
    });
    return () => {
      alive = false;
    };
  }, []);
  return text;
}
