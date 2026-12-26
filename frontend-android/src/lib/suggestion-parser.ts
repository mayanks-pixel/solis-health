// Phase 2b · Item #8 — Conversational tag-confirmation parser.
//
// Solis emits inline markers of the form:
//     [[add:type:slug|Display Label]]
//
// where `type` is one of: supplement | condition | pathology | lifestyle.
// We strip them out of the visible message text and surface them as
// structured suggestion objects the chat bubble can render as a
// micro-checkbox confirmation chip.
export type SuggestionType = "supplement" | "condition" | "pathology" | "lifestyle";
export interface ProfileSuggestion {
  type: SuggestionType;
  slug: string;
  label: string;
}
const MARKER = /\[\[add:(supplement|condition|pathology|lifestyle):([a-z0-9_-]+)\|([^\]]+)\]\]/gi;

export function parseSuggestions(text: string): { clean: string; suggestions: ProfileSuggestion[] } {
  const seen = new Set<string>();
  const out: ProfileSuggestion[] = [];
  if (!text || typeof text !== "string") return { clean: text || "", suggestions: out };
  const clean = text.replace(MARKER, (_m, type, slug, label) => {
    const key = `${type}:${slug}`;
    if (!seen.has(key)) {
      seen.add(key);
      const t = String(type).toLowerCase();
      const rawSlug = String(slug).toLowerCase().trim();
      const rawLabel = String(label).trim();
      // Phase 2C — defensive: never emit a chip with an empty display label.
      // If the LLM produced a marker with no readable label (e.g. only
      // whitespace between the pipe and closing brackets), fall back to a
      // Title-Cased version of the slug so the chip is never blank.
      const safeLabel = rawLabel.length > 0
        ? rawLabel
        : rawSlug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim() || "Add item";
      out.push({
        type: t as SuggestionType,
        slug: rawSlug,
        label: safeLabel,
      });
    }
    return "";
  }).replace(/\s{2,}/g, " ").trim();
  return { clean, suggestions: out };
}
