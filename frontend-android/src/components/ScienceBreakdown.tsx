/**
 * Resonance-only "Deep Clinical Science Breakdown" behind SHOW ME THE SCIENCE:
 * the cited Vault papers, matching 510-matrix authorities and Vault
 * protocols, plus a "Consult Solis on this Research" button.
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { api, ArticleStub, VaultAuthorityT, VaultProtocol } from "@/src/lib/api";
import { ConsultChartButton } from "@/src/components/ConsultChartButton";
import { colors } from "@/src/theme";
import { useVaultCount } from "@/src/lib/vault-count";

export default function ScienceBreakdown({ articles }: { articles: ArticleStub[] }) {
  const vaultCount = useVaultCount();
  const [auths, setAuths] = useState<VaultAuthorityT[] | null>(null);
  const [protos, setProtos] = useState<VaultProtocol[]>([]);

  useEffect(() => {
    let alive = true;
    // Search the 510-matrix by topic words from the paper titles (the
    // category labels like "Circadian / Light Mechanics" match nobody).
    const stop = new Set(["about", "their", "which", "these", "between", "during", "within", "women", "female", "cycle", "health", "phase"]);
    const words = Array.from(
      new Set(
        articles
          .flatMap((a) => a.title.split(/[^A-Za-z-]+/))
          .filter((w) => w.length > 4 && !stop.has(w.toLowerCase())),
      ),
    ).slice(0, 6);
    (async () => {
      const found: VaultAuthorityT[] = [];
      for (const w of words) {
        if (found.length >= 3) break;
        try {
          const r = await api.vaultAuthorities({ q: w, limit: 3 });
          for (const a of r.items || []) {
            if (found.length < 3 && !found.some((f) => f.name === a.name)) found.push(a);
          }
        } catch {
          /* try the next word */
        }
      }
      if (alive) setAuths(found);
    })();
    api
      .vaultProtocols()
      .then((r) => {
        if (!alive) return;
        // Only protocols whose category matches a cited paper -- never an
        // unrelated fallback list.
        const cats = new Set(articles.map((a) => a.category.toLowerCase()));
        setProtos((r.protocols || []).filter((p) => cats.has(p.category.toLowerCase())).slice(0, 2));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [articles]);

  const prompt =
    "Hi Solis, I opened the science breakdown. Papers: " +
    articles.map((a) => `"${a.title}" (${a.category})`).join("; ") +
    (auths?.length ? `. Authorities: ${auths.map((a) => `${a.name} (Block ${a.block} · ${a.block_title})`).join("; ")}` : "") +
    (protos.length ? `. Vault protocols: ${protos.map((p) => p.title).join("; ")}` : "") +
    ". Can you walk me through what this research means for me?";

  return (
    <View style={styles.box} testID="science-breakdown">
      <Text style={styles.h}>DEEP CLINICAL SCIENCE BREAKDOWN</Text>
      <Text style={styles.sub}>Papers</Text>
      {articles.map((a) => (
        <Text key={a.id} style={styles.item}>• {a.title} — {a.category}</Text>
      ))}
      <Text style={styles.sub}>{vaultCount}-specialist matrix authorities</Text>
      {auths === null ? (
        <ActivityIndicator color={colors.primary} size="small" />
      ) : auths.length ? (
        auths.map((a) => (
          <Text key={a.name} style={styles.item}>• {a.name} — Block {a.block} · {a.block_title}</Text>
        ))
      ) : (
        <Text style={styles.item}>No matching authority for this topic.</Text>
      )}
      {protos.length ? (
        <>
          <Text style={styles.sub}>Vault protocols</Text>
          {protos.map((p) => (
            <Text key={p.id} style={styles.item}>• {p.title}</Text>
          ))}
        </>
      ) : null}
      <ConsultChartButton testID="science-consult" label="Consult Solis on this Research" prompt={prompt} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, gap: 4 },
  h: { color: colors.primary, fontSize: 10, letterSpacing: 1.6, fontWeight: "700", marginBottom: 4 },
  sub: { color: colors.textMuted, fontSize: 11, fontWeight: "700", marginTop: 6 },
  item: { color: colors.textPrimary, fontSize: 12.5, lineHeight: 18 },
});
