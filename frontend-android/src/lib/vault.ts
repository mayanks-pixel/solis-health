// Vault offline cache + fetch helper.
// Stores the full article corpus locally so the Vault tab and deep-linked
// citations render instantly — even offline. Refreshes in the background
// when a new version is available.

import { storage } from "@/src/utils/storage";
import { api, type Article, type VaultResponse } from "@/src/lib/api";

const CACHE_KEY = "solis.vault.v1";

interface CacheShape {
  version: string;
  categories: string[];
  articles: Article[];
  fetched_at: number;
}

let _memCache: CacheShape | null = null;

export async function readCachedVault(): Promise<CacheShape | null> {
  if (_memCache) return _memCache;
  try {
    const raw = await storage.getItem(CACHE_KEY, "");
    if (!raw || typeof raw !== "string") return null;
    const parsed = JSON.parse(raw) as CacheShape;
    if (!parsed.articles?.length) return null;
    _memCache = parsed;
    return parsed;
  } catch {
    return null;
  }
}

async function writeCache(v: VaultResponse) {
  const shape: CacheShape = {
    version: v.version,
    categories: v.categories,
    articles: v.articles,
    fetched_at: Date.now(),
  };
  _memCache = shape;
  try {
    await storage.setItem(CACHE_KEY, JSON.stringify(shape));
  } catch {
    // ignore quota / serialization errors — cache is best-effort
  }
}

/**
 * Returns the vault corpus, preferring the local cache for instant render.
 * Network fetch happens in the background; resolved cache is returned first
 * via `onCache`, then the fresh corpus is returned (or the cached one if the
 * network call fails).
 */
export async function loadVault(
  onCache?: (cached: CacheShape) => void
): Promise<CacheShape> {
  const cached = await readCachedVault();
  if (cached) onCache?.(cached);

  try {
    const fresh = await api.vaultList();
    if (!cached || cached.version !== fresh.version) {
      await writeCache(fresh);
    }
    return {
      version: fresh.version,
      categories: fresh.categories,
      articles: fresh.articles,
      fetched_at: Date.now(),
    };
  } catch {
    if (cached) return cached;
    throw new Error("Vault unavailable and no cache");
  }
}

/**
 * Warm the corpus in the background so a citation tap opens instantly.
 *
 * Nothing used to call loadVault() except the Vault screen itself, so tapping a
 * "SHOW ME THE SCIENCE" chip meant: navigate -> fetch the whole corpus -> only
 * then open the article. Call this from a screen that renders citations.
 * Cheap and idempotent: returns immediately once the corpus is in memory.
 */
export async function preloadVault(): Promise<void> {
  if (_memCache) return;
  try {
    await loadVault();
  } catch {
    // Best-effort: the Vault screen still shows its own loading/error state.
  }
}

export function findArticle(cache: CacheShape | null, id: string): Article | null {
  if (!cache) return null;
  return cache.articles.find((a) => a.id === id) || null;
}
