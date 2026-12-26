import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Alert,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { colors, radius } from "@/src/theme";
import { api, type Article, type VaultProtocol } from "@/src/lib/api";
import { loadVault, findArticle } from "@/src/lib/vault";
import { useT } from "@/src/lib/i18n";
import { useMedicalContext } from "@/src/lib/medical-context";
import {
  searchVault,
  buildPrefillPrompt,
  buildFallbackPrompt,
} from "@/src/lib/vault-search";
import MedicalDisclaimerFooter from "@/src/components/MedicalDisclaimerFooter";
import { LegalDisclaimerBanner } from "@/src/components/LegalDisclaimerBanner";
import VaultProfileCard, { sourceYear } from "@/src/components/VaultProfileCard";
import { HealthProfessionalsSection } from "@/src/components/HealthProfessionalsSection";
import { exportHistoryPdf as sharedExportHistoryPdf } from "@/src/lib/history-pdf";

// The Somatic Support Protocols are not articles -- they have their own
// catalogue endpoint and their own player route -- but a user asked for them
// to behave like every other Vault subsection instead of sitting pinned
// above the category chips. This sentinel lets `activeCat` address them
// alongside the real article categories without colliding with one.
const PROTOCOLS_CAT = "__somatic_protocols__";

export default function Vault() {
  const router = useRouter();
  const params = useLocalSearchParams<{ article?: string }>();
  const [articles, setArticles] = useState<Article[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [active, setActive] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [cacheBadge, setCacheBadge] = useState<string | null>(null);
  const [protocols, setProtocols] = useState<VaultProtocol[]>([]);
  const t = useT();
  const [query, setQuery] = useState<string>("");
  // A citation tap can land before the corpus is in memory. Remember what the
  // user asked for and open it the moment the articles arrive, instead of
  // silently dropping the request (which read as "nothing happened").
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Navigation state retention: the list stays mounted while a card is open,
  // and its scroll offset is put back on return, so back lands the user on the
  // same card with the same search text and category filter.
  const listRef = useRef<ScrollView>(null);
  const listY = useRef(0);
  useEffect(() => {
    if (active) return;
    const y = listY.current;
    if (y <= 0) return;
    const restore = () => listRef.current?.scrollTo({ y, animated: false });
    const raf = requestAnimationFrame(restore);
    const late = setTimeout(restore, 120);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(late);
    };
  }, [active]);

  // Load corpus (cache-first, then network)
  const load = useCallback(async () => {
    try {
      setLoadFailed(false);
      const res = await loadVault((cached) => {
        setArticles(cached.articles);
        setCategories(cached.categories);
        setCacheBadge("From cache");
        setLoading(false);
      });
      setArticles(res.articles);
      setCategories(res.categories);
      setCacheBadge(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCacheBadge(`Offline: ${msg}`);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // Also fetch the Somatic Support Protocols catalog (Phase 14a).
    api
      .vaultProtocols()
      .then((r) => setProtocols(r.protocols))
      .catch(() => {});
  }, [load]);

  // Honor deep-link param ?article=<id>
  useFocusEffect(
    useCallback(() => {
      if (params.article) {
        const a =
          articles.length > 0
            ? findArticle({ articles, categories, version: "", fetched_at: 0 }, params.article)
            : null;
        if (a) {
          setActive(a);
          setPendingId(null);
        } else {
          // Corpus still loading (or this id is not in the cached copy yet):
          // hold the request so the effect below can honour it.
          setPendingId(params.article);
        }
        // Clear the param so the user can navigate back to the index
        router.setParams({ article: "" });
      }
    }, [params.article, articles, categories, router])
  );

  // The corpus arrived after a citation tap -- open what the user asked for.
  useEffect(() => {
    if (!pendingId || articles.length === 0) return;
    const a = findArticle({ articles, categories, version: "", fetched_at: 0 }, pendingId);
    if (a) {
      setActive(a);
      setPendingId(null);
    } else if (!loading) {
      // Corpus is loaded and simply has no such article -- stop waiting.
      setPendingId(null);
    }
  }, [pendingId, articles, categories, loading]);

  const { context: medCtx } = useMedicalContext();

  // Phase-Final — 90-day PDF export uses `expo-file-system` to download the
  // file with the X-User-Id auth header, then hands it to `expo-sharing`
  // so the user can save/share it (Files.app, Mail, AirDrop, etc.).
  // `Linking.openURL` was inadequate because it does not attach headers.
  const [exporting, setExporting] = useState(false);
  // Shared with Profile -- see src/lib/history-pdf.ts for why this must not
  // be re-implemented per screen.
  const exportHistoryPdf = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await sharedExportHistoryPdf();
    } finally {
      setExporting(false);
    }
  }, [exporting]);

  // Sprint F — debounced search query.  Re-render the list only every
  // ~120ms so the input stays responsive on lower-end devices.
  const [debouncedQuery, setDebouncedQuery] = useState<string>("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 120);
    return () => clearTimeout(t);
  }, [query]);

  // Sprint E — when atmospheric_mode is true, demote cycle-pathology
  // articles to the bottom of the feed.  We DO NOT hide them entirely so
  // returning users keep access via direct search, but the default surface
  // emphasises atmospheric / longevity content first.
  const _atmosphericScore = useCallback(
    (a: Article): number => {
      if (!medCtx.atmospheric_mode) return 0;
      const cat = (a.category || "").toLowerCase();
      if (cat.includes("pathological")) return 100;          // demote hard
      if (cat.includes("chronobiology") || cat.includes("circadian")) return -2;
      if (cat.includes("endocrine") || cat.includes("orthomolecular")) return -1;
      return 0;
    },
    [medCtx.atmospheric_mode],
  );

  // Sprint F — Score-ranked search via the dedicated vault-search engine.
  const filtered = useMemo<Article[]>(() => {
    const pool = activeCat ? articles.filter((a) => a.category === activeCat) : articles;
    if (!debouncedQuery.trim()) {
      return pool.slice().sort((a, b) => _atmosphericScore(a) - _atmosphericScore(b));
    }
    return searchVault(debouncedQuery, pool, { rerank: _atmosphericScore }).map((h) => h.article);
  }, [activeCat, articles, debouncedQuery, _atmosphericScore]);

  // The Vault rendered all 45 articles as a single flat list, so "the vault is
  // not organised" was literally true: the category chips filtered but never
  // grouped. Group by category while browsing; stay flat when the user is
  // searching (relevance order must survive) or has already picked one
  // category (a lone header would be noise).
  //
  // Insertion order follows `filtered`, which is already sorted by
  // `_atmosphericScore`, so a demoted category still sinks to the bottom.
  const sections = useMemo(() => {
    if (debouncedQuery.trim() || activeCat) return null;
    const byCat = new Map<string, Article[]>();
    for (const a of filtered) {
      const c = a.category || "Uncategorised";
      const bucket = byCat.get(c);
      if (bucket) bucket.push(a);
      else byCat.set(c, [a]);
    }
    return Array.from(byCat, ([category, items]) => ({ category, items }));
  }, [filtered, debouncedQuery, activeCat]);

  // Protocols answer the same search bar as everything else in the Vault:
  // a user looking for "dizziness" or "Brandt" should find the sequence, not
  // just the articles around it.
  const visibleProtocols = useMemo<VaultProtocol[]>(() => {
    if (protocols.length === 0) return [];
    const q = debouncedQuery.trim().toLowerCase();
    if (q) {
      return protocols.filter((p) =>
        [p.title, p.subtitle, p.description]
          .filter(Boolean)
          .some((f) => String(f).toLowerCase().includes(q)),
      );
    }
    // No query: only under "All" or the protocols chip itself.
    if (activeCat === null || activeCat === PROTOCOLS_CAT) return protocols;
    return [];
  }, [protocols, debouncedQuery, activeCat]);

  // Sprint F — null-result fallback only triggers on a non-trivial query.
  // With one search bar covering the whole Vault, "nothing found" is only true
  // when neither the articles NOR the authority registry matched. Keyed on
  // articles alone it would have told a user searching "Stacy Sims" that she is
  // not in the Vault, with her profile rendered further down the same screen.
  const [authorityMatches, setAuthorityMatches] = useState(0);
  const showFallback =
    debouncedQuery.trim().length >= 2 &&
    filtered.length === 0 &&
    authorityMatches === 0 &&
    visibleProtocols.length === 0;

  // Sprint F — Consult Solis deep-link helper.
  const consultSolis = useCallback(
    (prefill: string) => {
      router.push({ pathname: "/(tabs)/solis", params: { prefill } });
    },
    [router],
  );

  // A citation was tapped but the corpus is not here yet -- say so, and offer a
  // way out if it never arrives. Before this, the tap looked like it did
  // nothing at all.
  const renderCard = (a: Article, showCategory: boolean) => (
    <TouchableOpacity
      key={a.id}
      testID={`vault-article-${a.id}`}
      activeOpacity={0.85}
      onPress={() => setActive(a)}
      style={styles.card}
    >
      {showCategory && a.category ? (
        <Text style={styles.cardCat}>{a.category.toUpperCase()}</Text>
      ) : null}
      {sourceYear(a.profile?.proof) ? (
        <View style={styles.cardYear} testID={`vault-article-year-${a.id}`}>
          <Text style={styles.cardYearText}>{sourceYear(a.profile?.proof)}</Text>
        </View>
      ) : null}
      <Text style={styles.cardTitle}>{a.title}</Text>
      <Text style={styles.cardSummary}>{a.summary}</Text>
      <TouchableOpacity
        testID={`vault-card-consult-${a.id}`}
        activeOpacity={0.85}
        onPress={() => consultSolis(buildPrefillPrompt(a))}
        style={styles.cardConsult}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Consult Solis about ${a.title}`}
      >
        <Ionicons name="chatbubble-ellipses-outline" size={14} color={colors.primaryDeep} />
        <Text style={styles.cardConsultLabel}>{t("vault.consultSolis")}</Text>
      </TouchableOpacity>
    </TouchableOpacity>
  );

  if (pendingId && !active) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={[styles.center, { padding: 32 }]} testID="vault-opening-citation">
          {loadFailed ? (
            <>
              <Ionicons name="cloud-offline-outline" size={28} color={colors.textMuted} />
              <Text style={styles.pendingTitle}>{t("vault.offlineTitle")}</Text>
              <Text style={styles.pendingBody}>{t("vault.offlineBody")}</Text>
              <TouchableOpacity
                testID="vault-citation-retry"
                style={styles.pendingBtn}
                onPress={() => {
                  setLoading(true);
                  load();
                }}
              >
                <Text style={styles.pendingBtnText}>{t("common.retry")}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="vault-citation-cancel" onPress={() => setPendingId(null)}>
                <Text style={styles.pendingLink}>{t("vault.browseInstead")}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.pendingTitle}>{t("vault.opening")}</Text>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  if (loading && articles.length === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  const detail = active ? (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 140 }} testID="vault-detail">
          <TouchableOpacity testID="vault-back" onPress={() => setActive(null)} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={18} color={colors.textMuted} />
            <Text style={styles.backText}>{t("vault.title")}</Text>
          </TouchableOpacity>
          <VaultProfileCard
            testID={`vault-article-card-${active.id}`}
            tierLabel={active.profile?.tier_label ?? `Foundational Block · ${active.category}`}
            pill={active.profile?.pill ?? "academic"}
            title={active.title}
            fields={{
              philosophy: active.profile?.philosophy ?? active.summary,
              mechanisms: active.profile?.mechanisms ?? active.body,
              interventions: active.profile?.interventions ?? "",
              cross_links: active.profile?.cross_links ?? (active.tags || []).join(", "),
            }}
            proof={active.profile?.proof ?? null}
            onConsult={() => consultSolis(buildPrefillPrompt(active))}
            consultLabel={t("vault.consultSolis")}
          />
          <Text style={styles.consultFootnote}>{t("vault.sendContext")}</Text>
        </ScrollView>
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      {detail}
      <View style={[styles.listWrap, active ? styles.hidden : null]}>
      <ScrollView
        ref={listRef}
        testID="vault-list"
        contentContainerStyle={{ padding: 20, paddingBottom: 140 }}
        onScroll={(e) => {
          if (!active) listY.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}
      >
        {/* Phase 14d-Final Master Directive — permanent legal banner */}
        <LegalDisclaimerBanner />

        <Text style={styles.overline}>{t("vault.title")}</Text>
        <Text style={styles.h1}>{t("vault.showProof")}</Text>
        <Text style={styles.lede}>{t("vault.protocols")}</Text>
        <View style={styles.metaRow}>
          <Text style={styles.metaText}>
            {articles.length} articles
            {cacheBadge ? ` · ${cacheBadge}` : " · live"}
          </Text>
        </View>

        {/* Phase 14d-Final Master Directive — Vault search bar */}
        <View style={styles.searchRow} testID="vault-search">
          <Ionicons name="search-outline" size={16} color={colors.textMuted} />
          <TextInput
            testID="vault-search-input"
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
            <TouchableOpacity testID="vault-search-clear" onPress={() => setQuery("")} style={styles.searchClear}>
              <Ionicons name="close-circle" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Doctor Yourself indicator */}
        <View style={styles.dyIndicator} testID="doctor-yourself-indicator">
          <Ionicons name="library-outline" size={14} color={colors.primaryDeep} />
          <Text style={styles.dyText}>{t("vault.doctorYourself")}</Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
          <TouchableOpacity
            testID="cat-all"
            onPress={() => setActiveCat(null)}
            style={[styles.catChip, !activeCat && styles.catChipActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: !activeCat }}
          >
            <Text style={[styles.catText, !activeCat && styles.catTextActive]}>All</Text>
          </TouchableOpacity>
          {categories.map((c) => {
            const active = activeCat === c;
            return (
              <TouchableOpacity
                key={c}
                testID={`cat-${c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`}
                onPress={() => setActiveCat(c)}
                style={[styles.catChip, active && styles.catChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.catText, active && styles.catTextActive]}>{c}</Text>
              </TouchableOpacity>
            );
          })}
          {protocols.length > 0 ? (
            <TouchableOpacity
              testID="cat-protocols"
              onPress={() => setActiveCat(activeCat === PROTOCOLS_CAT ? null : PROTOCOLS_CAT)}
              style={[styles.catChip, activeCat === PROTOCOLS_CAT && styles.catChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: activeCat === PROTOCOLS_CAT }}
            >
              <Text style={[styles.catText, activeCat === PROTOCOLS_CAT && styles.catTextActive]}>
                {t("vault.somaticProtocols")}
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>

        {/* Phase 14a — Somatic Support Protocols, rendered as a peer of the
            article categories rather than pinned above the chip row. */}
        {visibleProtocols.length > 0 ? (
          <View testID="vault-protocols-section">
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t("vault.somaticProtocols").toUpperCase()}</Text>
              <Text style={styles.sectionCount}>{visibleProtocols.length}</Text>
            </View>
            <Text style={styles.protocolLede}>{t("vault.vestibular")}</Text>
            {visibleProtocols.map((p) => (
              <TouchableOpacity
                key={p.id}
                testID={`vault-protocol-card-${p.id}`}
                activeOpacity={0.85}
                onPress={() => router.push(`/vault/protocol/${p.id}`)}
                style={styles.protocolCard}
              >
                <View style={styles.protocolIcon}>
                  <Ionicons name="body-outline" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.protocolTitle}>{p.title}</Text>
                  <Text style={styles.protocolSubtitle}>{p.subtitle}</Text>
                  <Text style={styles.protocolDesc} numberOfLines={2}>
                    {p.description}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {sections
          ? sections.map((sec) => (
              <View key={sec.category} testID={`vault-section-${sec.category}`}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>{(sec.category || "").toUpperCase()}</Text>
                  <Text style={styles.sectionCount}>{sec.items.length}</Text>
                </View>
                {/* The header already names the category, so the per-card tag
                    would just repeat it. */}
                {sec.items.map((a) => renderCard(a, false))}
              </View>
            ))
          : filtered.map((a) => renderCard(a, true))}

        {showFallback ? (
          <View style={styles.fallbackCard} testID="vault-null-fallback">
            <View style={styles.fallbackHeader}>
              <Ionicons name="sparkles-outline" size={16} color={colors.primaryDeep} />
              <Text style={styles.fallbackOverline}>{t("vault.notYet")}</Text>
            </View>
            <Text style={styles.fallbackTitle}>
              Nothing in our corpus matches “{debouncedQuery.trim()}”.
            </Text>
            <Text style={styles.fallbackBody}>{t("vault.curated")}</Text>
            <TouchableOpacity
              testID="vault-null-fallback-cta"
              activeOpacity={0.85}
              onPress={() => consultSolis(buildFallbackPrompt(debouncedQuery))}
              style={styles.consultBtn}
              accessibilityRole="button"
              accessibilityLabel="Ask Solis about this topic"
            >
              <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.surface} />
              <Text style={styles.consultLabel}>{t("vault.askDirectly")}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Phase 2C · Batch 4 — Healthcare Professional export block MIGRATED
            here from the Profile tab. Vault is now the single hub for data
            export actions so Profile stays minimalist. */}
        {/* Always mounted (only hidden with the list) so its loaded pages and
            expanded cards survive opening an article. */}
        {true ? (
          <View style={{ marginTop: 22, gap: 10 }}>
            <Text style={styles.hcpSectionLabel}>{t("vault.hcpShort")}</Text>
            <TouchableOpacity
              testID="vault-export-history-pdf"
              onPress={exportHistoryPdf}
              disabled={exporting}
              style={[styles.hcpBtn, exporting && { opacity: 0.6 }]}
              activeOpacity={0.85}
            >
              <Ionicons name="document-text-outline" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.hcpTitle}>
                  {exporting ? "Preparing your 90-day PDF…" : "Produce Summary for Health Professional"}
                </Text>
                <Text style={styles.hcpDesc}>{t("vault.pdfHint")}</Text>
              </View>
              {exporting ? (
                <ActivityIndicator color={colors.textMuted} />
              ) : (
                <Ionicons name="download-outline" size={16} color={colors.textMuted} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="vault-hcp-info"
              onPress={() => router.push("/hcp-info")}
              style={styles.hcpBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="medkit-outline" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.hcpTitle}>{t("hcp.title")}</Text>
                <Text style={styles.hcpDesc}>{t("vault.hcpHint")}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
            </TouchableOpacity>

            {/* Phase-Final — 510 Health Professionals catalog */}
            {/* One search bar for the whole Vault: this same query filters
                the articles above and the authority registry here. The section
                used to carry its own box, so a user hunting for a doctor had to
                scroll past the articles and discover a second field. */}
            <HealthProfessionalsSection
              externalQuery={debouncedQuery}
              onResultCount={setAuthorityMatches}
            />
          </View>
        ) : null}
      </ScrollView>
      <MedicalDisclaimerFooter inset={80} testID="vault-disclaimer-footer" />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  listWrap: { flex: 1 },
  hidden: { display: "none" },
  cardYear: {
    alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 6,
    backgroundColor: colors.surfaceWarm, borderWidth: 1, borderColor: colors.border,
  },
  cardYearText: { fontSize: 10.5, fontWeight: "600", color: colors.textMuted, letterSpacing: 0.4 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  pendingTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "500",
    marginTop: 14,
    textAlign: "center",
  },
  pendingBody: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
    textAlign: "center",
  },
  pendingBtn: {
    marginTop: 18,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  pendingBtnText: { color: colors.bg, fontSize: 14, fontWeight: "600" },
  pendingLink: { color: colors.textMuted, fontSize: 13, marginTop: 14 },
  overline: { color: colors.primary, fontSize: 11, letterSpacing: 3, fontWeight: "600" },
  h1: { color: colors.textPrimary, fontSize: 28, fontWeight: "300", marginTop: 8, letterSpacing: -0.5 },
  lede: { color: colors.textMuted, fontSize: 14, lineHeight: 21, marginTop: 8 },
  metaRow: { marginTop: 4, marginBottom: 16 },
  metaText: { color: colors.textFaint, fontSize: 11, letterSpacing: 1 },
  catRow: { gap: 8, paddingRight: 12, marginBottom: 16 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 18,
    marginBottom: 8,
  },
  sectionTitle: {
    color: colors.primaryDeep,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 2.4,
    flex: 1,
  },
  sectionCount: { color: colors.textFaint, fontSize: 11, fontWeight: "600", marginLeft: 8 },

  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  catChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  catText: { color: colors.textMuted, fontSize: 12 },
  catTextActive: { color: colors.bg, fontWeight: "600" },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    marginBottom: 12,
  },
  cardCat: {
    color: colors.primary,
    fontSize: 10,
    letterSpacing: 1.6,
    fontWeight: "600",
    marginBottom: 8,
  },
  cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: "500", letterSpacing: -0.2, marginBottom: 6 },
  cardSummary: { color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  backBtn: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 18 },
  backText: { color: colors.textMuted, fontSize: 14 },
  tag: { color: colors.primary, fontSize: 10, letterSpacing: 2, fontWeight: "600", marginBottom: 10 },
  articleTitle: { color: colors.textPrimary, fontSize: 26, fontWeight: "300", letterSpacing: -0.3, lineHeight: 32 },
  articleSummary: { color: colors.textMuted, fontSize: 15, lineHeight: 22, marginTop: 12, fontStyle: "italic" },
  articleBody: { color: colors.textPrimary, fontSize: 14, lineHeight: 24, marginTop: 18, fontWeight: "300" },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 22 },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tagText: { color: colors.textFaint, fontSize: 10, letterSpacing: 0.5 },
  proof: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    marginTop: 28,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: "rgba(212,175,55,0.06)",
  },
  proofText: { color: colors.textMuted, fontSize: 12, flex: 1, marginLeft: 6 },

  // Sprint F — per-article Consult Solis CTA.
  cardConsult: {
    marginTop: 10,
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
  cardConsultLabel: { color: colors.primaryDeep, fontSize: 12, fontWeight: "700" },
  consultBtn: {
    marginTop: 22,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  consultLabel: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  // Phase 2C · Batch 4 — Healthcare Professional export block moved from Profile.
  hcpSectionLabel: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 2.4,
    textTransform: "uppercase",
    marginTop: 8,
    marginBottom: 4,
  },
  hcpBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  hcpTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.textPrimary,
    marginBottom: 2,
  },
  hcpDesc: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
  },
  consultFootnote: {
    color: colors.textFaint,
    fontSize: 11,
    textAlign: "center",
    marginTop: 8,
    fontStyle: "italic",
    lineHeight: 16,
  },

  // Sprint F — null-result curated fallback card.
  fallbackCard: {
    marginTop: 8,
    marginBottom: 8,
    backgroundColor: colors.surfaceWarm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
  },
  fallbackHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  fallbackOverline: {
    color: colors.primaryDeep,
    fontSize: 10,
    letterSpacing: 1.8,
    fontWeight: "700",
  },
  fallbackTitle: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: "500",
    letterSpacing: -0.2,
    marginBottom: 8,
  },
  fallbackBody: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 6,
  },
  // Phase 14a — Somatic Support Protocols
  protocolLede: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  protocolCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: colors.bg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  protocolIcon: {
    width: 36,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  protocolTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: "600", letterSpacing: 0.2 },
  protocolSubtitle: { color: colors.primaryDeep, fontSize: 10.5, letterSpacing: 1.2, textTransform: "uppercase", marginTop: 2 },
  protocolDesc: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 6 },
  // Phase 14d-Final Master Directive — Vault search + Doctor Yourself indicator
  searchRow: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 999,
    backgroundColor: colors.surface, marginBottom: 12, minHeight: 44,
  },
  searchInput: { flex: 1, color: colors.textPrimary, fontSize: 14, padding: 0 },
  searchClear: { padding: 4 },
  dyIndicator: {
    flexDirection: "row", alignItems: "flex-start", gap: 8,
    padding: 12, marginBottom: 14, borderRadius: 12,
    borderWidth: 1, borderColor: colors.primary,
    backgroundColor: "rgba(212,175,55,0.06)",
  },
  dyText: { flex: 1, color: colors.primaryDeep, fontSize: 11.5, lineHeight: 16.5 },
});
