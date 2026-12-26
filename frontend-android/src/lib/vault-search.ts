/**
 * Sprint F — Vault Search Engine
 *
 * Latency-optimised search over the local Vault corpus:
 *
 *   * `buildSearchIndex(articles)`  — pre-computes a flat, lowercased
 *     bag-of-tokens for every article so we never re-walk strings inside
 *     a render cycle.  The index is keyed by article id and memoised by
 *     the article list reference so re-renders are cheap.
 *
 *   * `searchVault(query, articles, opts?)` — returns ranked results.
 *     We score each article using simple field-weighted heuristics:
 *
 *         title contains query      → +10
 *         tag exact match           → +6
 *         category contains query   → +3
 *         summary contains query    → +2
 *         body contains query       → +1
 *         token-prefix bonus        → +1 per matched token
 *
 *     Articles scoring 0 are dropped.  Ties broken by index order
 *     (so the catalogue's editorial ordering is preserved on near-ties).
 *
 *   * `buildPrefillPrompt(article)` — composes the "Consult Solis" deep-link
 *     prompt seeded with the exact article the user was reading.  Keeps
 *     the language warm + minimalist so the user can extend it naturally.
 */
import type { Article } from "@/src/lib/api";

interface IndexEntry {
  id: string;
  titleLower: string;
  summaryLower: string;
  bodyLower: string;
  categoryLower: string;
  tagsLower: string[];
  /** Every other text field: the four card sections and the verified source. */
  deepLower: string;
}

/**
 * Layperson -> clinical synonyms. A term ending in "*" is a stem and matches
 * at the start of a word ("menstrua*" -> menstrual); every other term must be
 * a whole word (optional plural), so "flow" never hits "flower". Mirrors
 * backend/vault_synonyms.py so the articles and the professionals registry
 * expand a query the same way.
 */
export const VAULT_SYNONYMS: Record<string, string[]> = {
  womb: ["uterus", "uterine", "endometri*", "adenomyosis", "cervix", "pelvic", "pelvic floor"],
  eggs: ["oocyte", "ovarian", "ovary", "ovarian reserve", "follicle", "follicular", "ovulat*"],
  blood: ["menses", "menstrua*", "flow", "clot", "iron", "anemi*", "anaemi*", "spotting", "bleed*"],
  bones: ["bone density", "osteopor*", "skeletal", "calcium", "estrogen balance", "bone"],
  period: ["menses", "menstrua*", "luteal", "amenorrh*", "dysmenorrh*", "menstrual cycle"],
};
VAULT_SYNONYMS.egg = VAULT_SYNONYMS.eggs;
VAULT_SYNONYMS.bone = VAULT_SYNONYMS.bones;
VAULT_SYNONYMS.periods = VAULT_SYNONYMS.period;

/** Words with an everyday non-medical meaning: the clinical terms decide rank. */
const AMBIGUOUS = new Set(["period", "periods", "blood"]);

// Memo: weak reference to the most recent article-list source so we can
// avoid re-indexing on every keystroke.  The Vault corpus is tiny but
// memoising still saves dozens of string allocations per keystroke.
let _memoSource: Article[] | null = null;
let _memoIndex: IndexEntry[] | null = null;

export function buildSearchIndex(articles: Article[]): IndexEntry[] {
  if (_memoSource === articles && _memoIndex) return _memoIndex;
  _memoSource = articles;
  _memoIndex = articles.map((a) => ({
    id: a.id,
    titleLower: (a.title || "").toLowerCase(),
    summaryLower: (a.summary || "").toLowerCase(),
    bodyLower: (a.body || "").toLowerCase(),
    categoryLower: (a.category || "").toLowerCase(),
    tagsLower: (a.tags || []).map((t) => t.toLowerCase()),
    deepLower: [
      a.profile?.philosophy, a.profile?.mechanisms, a.profile?.interventions, a.profile?.cross_links,
      a.profile?.proof?.citation, (a as Article & { raw_extract?: string }).raw_extract,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase(),
  }));
  return _memoIndex;
}

export interface SearchHit {
  article: Article;
  score: number;
}

export interface SearchOptions {
  /** Optional 0-or-positive-score boost callback (e.g. atmospheric demote). */
  rerank?: (a: Article) => number;
  /** Cap results so the FlatList doesn't paint every match on a giant corpus. */
  limit?: number;
}

export function searchVault(
  query: string,
  articles: Article[],
  opts: SearchOptions = {},
): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    // No query — return everything in source order (sorted by rerank if set).
    return articles
      .map((a) => ({ article: a, score: 0 }))
      .sort((x, y) => (opts.rerank?.(x.article) ?? 0) - (opts.rerank?.(y.article) ?? 0))
      .slice(0, opts.limit ?? articles.length);
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const hasSynonyms = tokens.some((t) => VAULT_SYNONYMS[t]);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Matches start at a word boundary, so "period" never hits "periodontal"
  // mid-word; a layperson key ("period", "womb") must be the whole word.
  const literal = new RegExp(hasSynonyms ? `\\b${esc(q)}s?\\b` : `\\b${esc(q)}`);
  const termRe = (s: string) =>
    new RegExp(s.endsWith("*") ? `\\b${esc(s.slice(0, -1))}` : `\\b${esc(s)}s?\\b`);
  // Per token: whole-word self first, then clinical terms, closest first.
  const synPatterns = tokens.map((t) => {
    const syn = VAULT_SYNONYMS[t] || [];
    return [
      { re: termRe(t), w: AMBIGUOUS.has(t) ? 1 : syn.length + 2 },
      ...syn.map((s, i) => ({ re: termRe(s), w: syn.length - i })),
    ];
  });
  const index = buildSearchIndex(articles);
  const out: SearchHit[] = [];

  for (let i = 0; i < articles.length; i++) {
    const a = articles[i];
    const ix = index[i];
    let score = 0;

    if (!hasSynonyms) {
      if (literal.test(ix.titleLower)) score += 10;
      if (ix.tagsLower.some((t) => t === q)) score += 6;
      else if (ix.tagsLower.some((t) => literal.test(t))) score += 3;
      if (literal.test(ix.categoryLower)) score += 3;
      if (literal.test(ix.summaryLower)) score += 2;
      if (literal.test(ix.bodyLower)) score += 1;
      if (literal.test(ix.deepLower)) score += 1;
    }

    const allFields =
      ix.titleLower + " " + ix.summaryLower + " " + ix.categoryLower + " " +
      ix.tagsLower.join(" ") + " " + ix.bodyLower + " " + ix.deepLower;

    // Token-prefix bonus: rewards multi-word queries where every token
    // appears somewhere in the article.
    if (tokens.length > 1) {
      const hitAll = tokens.every((t) => new RegExp(`\\b${esc(t)}`).test(allFields));
      if (hitAll) score += tokens.length;
    }

    // Synonym keys ("womb", "period") are scored only here: the typed word is
    // one weighted term among its clinical equivalents. Every token must be
    // met. A hit in the title/summary/tags counts double, so a uterine card
    // outranks one that only mentions "pelvic" in passing.
    if (hasSynonyms) {
      const head = ix.titleLower + " " + ix.summaryLower + " " + ix.tagsLower.join(" ");
      let total = 0;
      for (const [ti, pats] of synPatterns.entries()) {
        const hit = pats.reduce((n, p) => n + (p.re.test(head) ? 2 * p.w : p.re.test(allFields) ? p.w : 0), 0);
        // an ambiguous word alone ("a period of time") is not a match
        const clinical = !AMBIGUOUS.has(tokens[ti]) || pats.slice(1).some((p) => p.re.test(allFields));
        if (!hit || !clinical) {
          total = 0;
          break;
        }
        total += hit;
      }
      score = total * 0.05;
    }

    if (score > 0) {
      // Apply rerank penalty/boost AFTER scoring so primary signal still wins.
      const rerankDelta = opts.rerank ? opts.rerank(a) : 0;
      out.push({ article: a, score: score - rerankDelta * 0.01 });
    }
  }

  out.sort((x, y) => y.score - x.score);
  return out.slice(0, opts.limit ?? out.length);
}

/**
 * Phase 2C — Objective, open-ended deep-link phrasing.
 * The previous "Can you help me apply this to my body today?" phrasing
 * overstepped user boundaries by presuming intent to alter their regimen.
 * The new copy is neutral, educational, and invites discussion — the
 * user leads whether they want to translate research into personal action.
 */
export function buildPrefillPrompt(article: Article): string {
  const title = (article.title || "").trim();
  if (!title) {
    return "Hi Solis, I was just reading some material in the Vault. Let's discuss this research.";
  }
  // Carry the record's context (category, source/author, summary) so the
  // chat starts grounded in exactly this item. Kept on one line so the
  // backend's Vault-arrival detector still recognises it.
  const extra = article as Article & { profile?: { proof?: { title?: string; verified?: boolean } } };
  const proof = extra.profile?.proof;
  const source = (proof?.verified ? proof.title || "" : "").trim();
  const meta = [article.category, source && `source: ${source}`].filter(Boolean).join("; ");
  const summary = (article.summary || "").replace(/\s+/g, " ").trim();
  return (
    `Hi Solis, I was just reading the material on "${title}"` +
    (meta ? ` (${meta})` : "") +
    " in the Vault." +
    (summary ? ` Summary: ${summary}` : "") +
    " Let's discuss this research."
  );
}

/** Consult Solis seed for an authority card: name, block, focus. */
export function buildAuthorityPrompt(a: {
  name: string;
  block: number;
  block_title: string;
  philosophy?: string;
}): string {
  const focus = (a.philosophy || "").replace(/\s+/g, " ").trim();
  return (
    `Hi Solis, I was just reading ${a.name}'s profile in the Vault (Block ${a.block} · ${a.block_title}).` +
    (focus ? ` Their focus: ${focus}` : "") +
    " Let's discuss this research."
  );
}

/**
 * Sprint F — seed text for the null-result fallback Consult Solis CTA.
 * We ALWAYS route the user into the chat with a calm framing of their
 * original query rather than dead-ending into a "no results" wall.
 */
export function buildFallbackPrompt(query: string): string {
  const q = query.trim();
  if (!q) {
    return "I want to ask you something — but it's outside the Vault.";
  }
  return `I'm looking for guidance on "${q}". I didn't see it in the Vault yet — can you walk me through it from your knowledge?`;
}
