/**
 * HealthProfessionalsSection — Phase-Final Vault surface.
 *
 * Renders the Master Vault Registry (510 authorities across academic +
 * traditional categories, blocks 1-22) inside the Vault tab.
 *
 * Perf strategy — the registry is fetched ONE PAGE AT A TIME. It used to
 * arrive in a single 471 KB response holding all 510 records, every one of
 * them kept in memory for a screen that shows 60, and re-filtered on every
 * keystroke by rebuilding a joined lowercase blob per row. Now:
 *   • the server returns 60 rows per request and says whether more exist
 *   • search runs server-side, so it still covers all 510 rather than
 *     shrinking to whatever page the client happens to hold
 *   • out-of-order responses are dropped by sequence number
 *   • a failed request falls back to filtering the rows already loaded, so
 *     the search box degrades instead of dying
 *   • the accordion still mounts the four verbatim fields only on tap
 *
 * The card body preserves the exact four SOLIS Vault fields:
 *   Core Clinical/Traditional Philosophy → Key Mechanisms & Pathways →
 *   Actionable Interventions → Cross-Functional Links.
 */
import OFFLINE_INDEX from "@/src/data/vault-authorities-index.json";
import { storage } from "@/src/utils/storage";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/src/lib/i18n";
import { onPlanChanged } from "@/src/lib/plan-events";
import { buildAuthorityPrompt } from "@/src/lib/vault-search";
import { useRouter } from "expo-router";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  UIManager,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { colors, radius } from "@/src/theme";
import { api, getUserId, type VaultAuthorityT, type VaultPillT } from "@/src/lib/api";
import VaultProfileCard from "@/src/components/VaultProfileCard";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

/**
 * Name matching for the authority registry.
 *
 * Plain substring matching on the stored name looked fine and failed on the
 * most natural way to search for a doctor. Every record is stored as
 * "Dr. Andrew Huberman", so:
 *
 *   "dr. huberman"   no match -- the first name sits between the two tokens
 *   "dr stacy sims"  no match -- the stored dot is not in the query
 *   "sims stacy"     no match -- surname first
 *
 * Tokens fix all three: strip the title from both sides, then require every
 * query token to appear somewhere in the name. Order and punctuation stop
 * mattering, which is how people actually type a name.
 */
// Longest-first, and anchored on BOTH sides. Ordered `dr|prof|professor`, the
// alternation matched the `prof` prefix of "Professor" and left "essor"
// behind: "Professor Andrew Horne" normalised to "essor andrew horne". It
// still matched, because the typed query was mangled identically, but the
// stored token was garbage and any near-miss spelling fell through.
const TITLE_RE = /\b(professor|prof|mrs|dr|mr|ms)\b\.?\s*/g;

function normaliseName(value: string): string {
  return (value || "")
    // Fold accents FIRST. 12 of the 510 records carry them -- Aimee, Nunez,
    // Mate, Meniere -- and nobody types an accent on a phone keyboard. Without
    // folding, the punctuation strip below shredded them: "Menieere" became
    // "m ni re", so searching "meniere" found nothing.
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(TITLE_RE, " ")
    // Apostrophes are DELETED rather than turned into a space, so
    // "D'Agostino" becomes "dagostino" and matches the way people type it.
    // Everything else becomes a space, which is what keeps hyphenated names
    // like "Gilberg-Lenz" reachable as two tokens.
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tokens from what the USER typed. Single characters are dropped: they
 * substring-match nearly every name, so a stray "a" made the whole query
 * meaningless -- searching "[a-z]+" resolved to a real doctor. Only the query
 * is filtered, never the stored name: 33 records carry a middle initial or an
 * "H. Pylori" tag, and typing "weston a price" still matches on the two real
 * tokens.
 */
function nameQueryTokens(query: string): string[] {
  return normaliseName(query)
    .split(" ")
    .filter((tok) => tok.length > 1);
}

/** 0 = name matches and starts with the query, 1 = name matches, -1 = no match. */
function nameRank(name: string, queryTokens: string[], rawQuery: string): number {
  if (!queryTokens.length) return -1;
  const n = normaliseName(name);
  if (!queryTokens.every((tok) => n.includes(tok))) return -1;
  return n.startsWith(normaliseName(rawQuery)) ? 0 : 1;
}

const PAGE_SIZE = 60;

type CategoryFilter = "all" | "academic" | "traditional";

const OFFLINE_CACHE_KEY = "solis.vault.authorities.page1.v1";

/** Same idea as the server's filter, for the offline copies. */
function filterOffline(rows: VaultAuthorityT[], q: string, cat: CategoryFilter): VaultAuthorityT[] {
  const byCat = cat === "all" ? rows : rows.filter((a) => a.category === cat);
  if (!q) return byCat;
  const needle = q.toLowerCase();
  return byCat.filter((a) =>
    [a.name, a.block_title].filter(Boolean).join(" ").toLowerCase().includes(needle),
  );
}

export function HealthProfessionalsSection({
  externalQuery,
  onResultCount,
}: {
  /**
   * When the Vault screen drives the search, this component stops owning a
   * second search box. The Vault surface had two: one at the top filtering
   * articles, another 160 lines below filtering authorities, so a user looking
   * for a name had to know to scroll past the articles to a different field.
   * Undefined keeps the standalone behaviour for any other host.
   */
  externalQuery?: string;
  /**
   * How many authorities match the current query. The Vault screen needs this
   * to decide whether its "not in the Vault yet" card is honest: with one
   * shared search, a query that matches no ARTICLE may still match a doctor
   * listed right below it.
   */
  onResultCount?: (count: number) => void;
} = {}) {
  const t = useT();
  const router = useRouter();
  const [items, setItems] = useState<VaultAuthorityT[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingMore, setLoadingMore] = useState(false);
  // Counters all come from the server: `total` is the whole registry,
  // `accessible` what this tier may read, `locked` the gap between them, and
  // `matched` how many rows the query hits across ALL 510 -- not how many
  // arrived in this page. Deriving these from the page would make the header
  // read "60 of 510" the moment pagination landed.
  const [registryTotal, setRegistryTotal] = useState(0);
  const [accessible, setAccessible] = useState(0);
  const [lockedCount, setLockedCount] = useState(0);
  const [matched, setMatched] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [lockedMatches, setLockedMatches] = useState<
    { name: string; block: number; block_title: string; pill?: VaultPillT }[]
  >([]);
  const [lockedTotal, setLockedTotal] = useState(0);

  const driven = externalQuery !== undefined;

  // Debounce the search input. When the Vault screen drives us it has already
  // debounced, so we take its value straight through rather than stacking a
  // second delay on top.
  useEffect(() => {
    if (driven) {
      setDebouncedQuery((externalQuery || "").trim().toLowerCase());
      return;
    }
    const timer = setTimeout(() => setDebouncedQuery(query.trim().toLowerCase()), 140);
    return () => clearTimeout(timer);
  }, [query, driven, externalQuery]);

  // Every response carries the sequence number of the request that asked for
  // it, and anything but the newest is dropped. Typing fires overlapping
  // requests that can land out of order, so without this a slow reply for
  // "hu" could overwrite the results already shown for "huberman".
  const reqSeq = useRef(0);
  // Offline: the last full first page this phone opened (its own plan), else
  // the bundled name/block index so the registry is never "0 authorities".
  const [offline, setOffline] = useState(false);
  const accessibleRef = useRef<number | null>(null);
  const [offlineShown, setOfflineShown] = useState(PAGE_SIZE);
  useEffect(() => setOfflineShown(PAGE_SIZE), [debouncedQuery, category]);

  const load = useCallback(
    async (opts: { offset: number; q: string; cat: CategoryFilter; append: boolean }) => {
      const seq = ++reqSeq.current;
      if (opts.append) setLoadingMore(true);
      try {
        const res = await api.vaultAuthorities({
          q: opts.q || undefined,
          category: opts.cat === "all" ? undefined : opts.cat,
          limit: PAGE_SIZE,
          offset: opts.offset,
        });
        if (seq !== reqSeq.current) return;
        setItems((prev) =>
          opts.append && prev ? [...prev, ...(res.items || [])] : res.items || [],
        );
        setRegistryTotal(res.total ?? 0);
        setAccessible(res.accessible ?? res.count ?? 0);
        accessibleRef.current = res.accessible ?? res.count ?? 0;
        setLockedCount(res.locked ?? 0);
        setMatched(res.matched ?? res.count ?? 0);
        setHasMore(!!res.has_more);
        if (!opts.append) {
          setLockedMatches(res.locked_matches ?? []);
          setLockedTotal(res.locked_matched ?? res.locked_matches?.length ?? 0);
        }
        setLoadError(null);
        setOffline(false);
        if (!opts.append && !opts.q && opts.cat === "all") {
          // Saved per account AND per plan size, so a sign-out or downgrade on
          // this phone never shows another plan's cards offline.
          void storage.setItem(OFFLINE_CACHE_KEY, JSON.stringify({
            owner: `${await getUserId()}:${res.accessible ?? res.count ?? 0}`,
            items: res.items,
            total: res.total,
          }));
        }
      } catch (e) {
        if (seq !== reqSeq.current) return;
        if (opts.append) {
          setLoadError(e instanceof Error ? e.message : String(e));
          return;
        }
        const raw = await storage.getItem<string | null>(OFFLINE_CACHE_KEY, null);
        let saved: { owner?: string; items?: VaultAuthorityT[]; total?: number } | null = null;
        try {
          saved = raw ? JSON.parse(raw) : null;
        } catch {
          saved = null;
        }
        const uid = await getUserId().catch(() => "");
        // Plan size last seen online for this account; a mismatch = not theirs.
        if (!saved?.owner || !saved.owner.startsWith(`${uid}:`) ||
            (accessibleRef.current !== null && saved.owner !== `${uid}:${accessibleRef.current}`)) {
          saved = null;
        }
        if (seq !== reqSeq.current) return;
        setOffline(true);
        setLoadError(null);
        setHasMore(false);
        setLockedMatches([]);
        setLockedTotal(0);
        setRegistryTotal(saved?.total ?? OFFLINE_INDEX.count);
        // Keep what is already shown; else the saved page, filtered locally.
        setItems((prev) => (prev && prev.length ? prev : filterOffline(saved?.items ?? [], opts.q, opts.cat)));
      } finally {
        if (seq === reqSeq.current) setLoadingMore(false);
      }
    },
    [],
  );

  // First page on mount, and a fresh first page whenever the query or the
  // category changes -- paging always restarts from the top of the new result
  // set rather than continuing from an offset into the old one.
  useEffect(() => {
    void load({ offset: 0, q: debouncedQuery, cat: category, append: false });
  }, [debouncedQuery, category, load]);

  // A verified purchase / restore re-fetches the matrix so newly unlocked
  // professionals appear without leaving the Vault.
  useEffect(
    () =>
      onPlanChanged(() => {
        void load({ offset: 0, q: debouncedQuery, cat: category, append: false });
      }),
    [debouncedQuery, category, load],
  );

  // The happy path shows exactly what the server sent. If the request failed
  // we still hold the last good page, so we filter THAT instead of leaving a
  // search box that looks broken -- same ranking rules as the server uses.
  const visible = useMemo<VaultAuthorityT[]>(() => {
    const rows = items ?? [];
    if ((!loadError && !offline) || !debouncedQuery) return rows;
    const toks = nameQueryTokens(debouncedQuery);
    return rows.filter((a) => {
      if (nameRank(a.name || "", toks, debouncedQuery) >= 0) return true;
      const rest = [a.block_title, a.philosophy, a.mechanisms, a.interventions, a.cross_links]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return rest.includes(debouncedQuery);
    });
  }, [items, loadError, offline, debouncedQuery]);

  // Names from the bundled index, for when nothing has been saved on the phone.
  const offlineIndex = useMemo(() => {
    if (!offline || (items && items.length)) return [];
    return filterOffline(OFFLINE_INDEX.items as unknown as VaultAuthorityT[], debouncedQuery, category);
  }, [offline, items, debouncedQuery, category]);

  // The Vault screen decides whether its "not in the corpus" card is honest
  // from this, so it must be the count across the whole registry -- except
  // when we are running on the offline fallback, where the page is all we know.
  useEffect(() => {
    onResultCount?.(
      offline
        ? visible.length + offlineIndex.length
        : (loadError ? visible.length : matched) + (debouncedQuery ? lockedTotal : 0),
    );
  }, [matched, visible.length, loadError, onResultCount, lockedTotal, debouncedQuery, offline, offlineIndex.length]);

  const toggle = (key: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <View style={styles.wrap} testID="health-professionals-section">
      <View style={styles.headRow}>
        <Ionicons name="people-outline" size={16} color={colors.primary} />
        <Text style={styles.overline}>{t("pros.header")}</Text>
      </View>
      <Text style={styles.title}>
        {lockedCount === 0
          ? t("pros.titleAll", { total: registryTotal })
          : accessible === 0
            ? t("pros.lockedAll")
            : t("pros.titlePartial", { count: accessible, total: registryTotal })}
      </Text>
      <Text style={styles.lede}>{t("pros.lede")}</Text>

      {/* Search + category filter. The box is hidden when the Vault screen
          drives the query -- one search bar for the whole section. */}
      {driven ? null : (
        <View style={styles.searchRow}>
          <Ionicons name="search-outline" size={15} color={colors.textMuted} />
          <TextInput
            testID="hcp-search-input"
            value={query}
            onChangeText={setQuery}
            placeholder={t("vault.searchPlaceholder")}
            placeholderTextColor={colors.textFaint}
            style={styles.searchInput}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
          />
          {query.length > 0 ? (
            <TouchableOpacity testID="hcp-search-clear" onPress={() => setQuery("")}>
              <Ionicons name="close-circle" size={15} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      <View style={styles.catRow}>
        {(["all", "academic", "traditional"] as CategoryFilter[]).map((c) => {
          const active = category === c;
          return (
            <TouchableOpacity
              key={c}
              testID={`hcp-cat-${c}`}
              onPress={() => setCategory(c)}
              style={[styles.catChip, active && styles.catChipActive]}
              activeOpacity={0.85}
            >
              <Text style={[styles.catText, active && styles.catTextActive]}>
                {c === "all" ? "All" : c === "academic" ? "Academic" : "Traditional"}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {items === null && !loadError ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.loadingText}>{t("pros.loading")}</Text>
        </View>
      ) : null}

      {loadError ? (
        <View style={styles.errorCard} testID="hcp-load-error">
          <Ionicons name="warning-outline" size={14} color={colors.textMuted} />
          <Text style={styles.errorText}>Could not load registry: {loadError}</Text>
        </View>
      ) : null}

      {offline ? (
        <View style={styles.errorCard} testID="hcp-offline">
          <Ionicons name="cloud-offline-outline" size={14} color={colors.textMuted} />
          <Text style={styles.errorText}>
            {`Offline · ${registryTotal || OFFLINE_INDEX.count} verified authorities. ` +
              (visible.length ? "Showing your saved copy." : "Connect to open full cards.")}
          </Text>
        </View>
      ) : null}

      {offlineIndex.slice(0, offlineShown).map((a) => (
        <View key={`${a.block}-${a.name}`} style={styles.lockedRow} testID={`hcp-offline-${a.block}-${a.name}`}>
          <Ionicons name="person-outline" size={14} color={colors.textMuted} />
          <View style={{ flex: 1 }}>
            <Text style={styles.lockedName}>{a.name}</Text>
            <Text style={styles.lockedMeta} numberOfLines={1}>{`Block ${a.block} · ${a.block_title}`}</Text>
          </View>
        </View>
      ))}

      {offlineIndex.length > offlineShown ? (
        <TouchableOpacity
          testID="hcp-offline-more"
          onPress={() => setOfflineShown((n) => n + PAGE_SIZE)}
          style={styles.showMore}
          activeOpacity={0.85}
        >
          <Text style={styles.showMoreText}>{`Show ${Math.min(PAGE_SIZE, offlineIndex.length - offlineShown)} more`}</Text>
          <Ionicons name="arrow-down" size={14} color={colors.primary} />
        </TouchableOpacity>
      ) : null}

      {items !== null && !loadError && !offline && !(accessible === 0 && lockedCount > 0) ? (
        <Text style={styles.metaText}>
          {matched === accessible
            ? `${accessible} authorities`
            : `${matched} of ${accessible} match`}
        </Text>
      ) : null}

      {visible.map((a) => {
        const key = `${a.block}-${a.name}`;
        const open = !!expanded[key];
        return (
          <VaultProfileCard
            key={key}
            testID={`hcp-card-${key}`}
            tierLabel={`Professional Matrix · Block ${a.block} · ${a.block_title}`}
            pill={a.pill ?? (a.category === "traditional" ? "traditional" : "academic")}
            title={a.name}
            fields={{
              philosophy: a.philosophy,
              mechanisms: a.mechanisms,
              interventions: a.interventions,
              cross_links: a.cross_links,
            }}
            proof={a.proof}
            open={open}
            onToggle={() => toggle(key)}
            onConsult={() =>
              router.push({ pathname: "/(tabs)/solis", params: { prefill: buildAuthorityPrompt(a) } })
            }
            consultLabel={t("vault.consultSolis")}
          />
        );
      })}

      {hasMore && !loadError ? (
        <TouchableOpacity
          testID="hcp-show-more"
          disabled={loadingMore}
          onPress={() =>
            void load({
              offset: items?.length ?? 0,
              q: debouncedQuery,
              cat: category,
              append: true,
            })
          }
          style={styles.showMore}
          activeOpacity={0.85}
        >
          <Text style={styles.showMoreText}>
            {loadingMore
              ? "Loading…"
              : `Show ${Math.min(PAGE_SIZE, Math.max(matched - (items?.length ?? 0), 0))} more`}
          </Text>
          {loadingMore ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="arrow-down" size={14} color={colors.primary} />
          )}
        </TouchableOpacity>
      ) : null}

      {debouncedQuery && lockedMatches.length > 0 && !loadError ? (
        <View testID="hcp-locked-matches">
          <Text style={styles.metaText}>
            {`${lockedTotal} more ${lockedTotal === 1 ? "match" : "matches"} in the full registry` +
              (lockedTotal > lockedMatches.length ? ` (first ${lockedMatches.length} shown)` : "")}
          </Text>
          {lockedMatches.map((m) => (
            <TouchableOpacity
              key={`${m.block}-${m.name}`}
              testID={`hcp-locked-${m.block}-${m.name}`}
              style={styles.lockedRow}
              onPress={() => router.push("/subscription")}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${m.name}, included with Resonance`}
            >
              <Ionicons name="lock-closed-outline" size={14} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.lockedName}>{m.name}</Text>
                <Text style={styles.lockedMeta} numberOfLines={1}>
                  {`Block ${m.block} · ${m.block_title}`}
                </Text>
              </View>
              <Text style={styles.lockedCta}>{t("pros.upgrade")}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {items !== null && accessible === 0 && lockedCount > 0 && !loadError ? (
        <View style={styles.emptyCard} testID="hcp-locked">
          <Text style={styles.emptyText}>{t("pros.lockedAll")}</Text>
          <TouchableOpacity
            testID="hcp-upgrade"
            style={styles.showMore}
            onPress={() => router.push("/subscription")}
            activeOpacity={0.85}
          >
            <Text style={styles.showMoreText}>{t("pros.upgrade")}</Text>
            <Ionicons name="arrow-forward" size={14} color={colors.primary} />
          </TouchableOpacity>
        </View>
      ) : null}

      {items !== null && accessible > 0 && visible.length === 0 && !loadingMore && !loadError ? (
        <View style={styles.emptyCard} testID="hcp-empty">
          <Text style={styles.emptyText}>
            No pioneers match “{debouncedQuery}”. Try a broader term or clear the category
            filter.
          </Text>
        </View>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  lockedRow: {
    flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52,
    paddingVertical: 10, paddingHorizontal: 12, marginTop: 8,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  lockedName: { fontSize: 14, fontWeight: "600", color: colors.textPrimary },
  lockedMeta: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  lockedCta: { fontSize: 12, fontWeight: "700", color: colors.primaryDeep },
  wrap: {
    marginTop: 24,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  headRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  overline: {
    color: colors.primaryDeep,
    fontSize: 11,
    letterSpacing: 2.4,
    fontWeight: "700",
  },
  title: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: "500",
    marginTop: 6,
    letterSpacing: -0.2,
  },
  lede: {
    color: colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 6,
    marginBottom: 12,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.surface,
    marginBottom: 10,
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 13.5,
    padding: 0,
  },
  catRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  catChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  catText: { color: colors.textMuted, fontSize: 11.5 },
  catTextActive: { color: colors.bg, fontWeight: "700" },
  metaText: {
    color: colors.textFaint,
    fontSize: 10.5,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  loading: { alignItems: "center", gap: 10, paddingVertical: 22 },
  loadingText: { color: colors.textMuted, fontSize: 12 },
  errorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 10,
  },
  errorText: { color: colors.textMuted, fontSize: 12, flex: 1 },
  card: {
    marginBottom: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    gap: 8,
    minHeight: 56,
  },
  consult: {
    marginHorizontal: 12,
    marginBottom: 12,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  consultLabel: { color: colors.primaryDeep, fontSize: 12, fontWeight: "700" },
  cardName: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
  cardMeta: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeAcad: {
    backgroundColor: "rgba(212,175,55,0.10)",
    borderColor: colors.primary,
  },
  badgeTrad: {
    backgroundColor: "rgba(124,154,107,0.10)",
    borderColor: "#7C9A6B",
  },
  badgeText: {
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  badgeTextAcad: { color: colors.primaryDeep },
  badgeTextTrad: { color: "#4E6C41" },
  body: {
    paddingHorizontal: 12,
    paddingBottom: 14,
    paddingTop: 2,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  field: { gap: 4 },
  fieldLabel: {
    color: colors.primaryDeep,
    fontSize: 10,
    letterSpacing: 1.6,
    fontWeight: "700",
    marginTop: 4,
  },
  fieldText: {
    color: colors.textPrimary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  showMore: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 6,
    paddingVertical: 12,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.06)",
  },
  showMoreText: {
    color: colors.primaryDeep,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  emptyCard: {
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  emptyText: { color: colors.textMuted, fontSize: 12.5, lineHeight: 18 },
});

export default HealthProfessionalsSection;
