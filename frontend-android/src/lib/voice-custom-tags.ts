// Phase 2b · Item #8 — Dynamic custom-tag cache for voice correction.
//
// Allows the user to teach the dictation filter new proper-noun supplement
// or lifestyle tags that should be preserved verbatim (never "corrected"
// into another word). Tags persist locally via AsyncStorage so they
// survive restart and offline use.
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "solis.voice.custom_tags.v1";

export async function loadCustomTags(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => typeof t === "string") : [];
  } catch {
    return [];
  }
}

export async function addCustomTag(tag: string): Promise<string[]> {
  const cleaned = (tag || "").trim();
  if (!cleaned) return await loadCustomTags();
  const current = await loadCustomTags();
  if (current.some((t) => t.toLowerCase() === cleaned.toLowerCase())) return current;
  const next = [...current, cleaned].slice(-200); // hard cap so the cache never balloons
  try { await AsyncStorage.setItem(KEY, JSON.stringify(next)); } catch { /* swallow */ }
  return next;
}

export async function clearCustomTags(): Promise<void> {
  try { await AsyncStorage.removeItem(KEY); } catch { /* swallow */ }
}

/**
 * Strip out matches of any registered custom tag from a candidate body
 * BEFORE the dictation-correction regex runs. This prevents "Ashwagandha"
 * or any user-taught tag from being mangled by aggressive substitution.
 */
export function shieldCustomTags(body: string, tags: string[]): { shielded: string; tokens: { tok: string; tag: string }[] } {
  const tokens: { tok: string; tag: string }[] = [];
  let out = body || "";
  tags.forEach((tag, i) => {
    if (!tag) return;
    const safe = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${safe}\\b`, "gi");
    const tok = `\u0001CT${i}\u0001`;
    if (re.test(out)) {
      tokens.push({ tok, tag });
      out = out.replace(re, tok);
    }
  });
  return { shielded: out, tokens };
}

export function restoreShieldedTokens(body: string, tokens: { tok: string; tag: string }[]): string {
  let out = body || "";
  for (const { tok, tag } of tokens) {
    out = out.split(tok).join(tag);
  }
  return out;
}
