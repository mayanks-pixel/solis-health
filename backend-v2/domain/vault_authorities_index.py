"""
SOLIS Vault — Name-resolver index and Stage-3 "Show Me the Proof" attachment.

This module builds a case-insensitive name/keyword index over VAULT_AUTHORITIES
at import time and exposes `resolve_vault_cards(user_text, assistant_text, max_cards)`
which the chat handler calls right before returning a reply.

Contract:
  * "Auto-detect on every reply" — every assistant reply is scanned; if an
    authority is unambiguously mentioned, its Stage-3 Vault Card is attached.
  * "Explicit trigger" — if the user's message contains any of the trigger
    phrases (e.g. "show me the proof"), we also scan the USER's text so
    Solis can proactively surface a card even if she didn't restate the
    pioneer's name in her reply.
  * "Max cards per reply" — capped at 2 by default; ordered by first
    occurrence in the scanned text; deduped by authority record identity.
  * Purely additive — this NEVER mutates the assistant text, only appends
    a `vault_cards` list to the chat payload.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Set, Tuple

from vault_authorities import VAULT_AUTHORITIES, all_authorities, vault_card


# ---------------------------------------------------------------------------
# Explicit "Show Me the Proof" trigger phrases (case-insensitive substring).
# Kept intentionally conservative so a chatty user doesn't trigger cards
# accidentally on every reply.
# ---------------------------------------------------------------------------
_TRIGGER_PHRASES: Tuple[str, ...] = (
    "show me the proof",
    "show me proof",
    "show the proof",
    "show proof",
    "prove it",
    "who says",
    "which pioneer",
    "which doctor",
    "which authority",
    "cite your source",
    "cite the source",
    "vault card",
)


def has_explicit_proof_trigger(text: str) -> bool:
    if not text:
        return False
    t = text.lower()
    return any(p in t for p in _TRIGGER_PHRASES)


# ---------------------------------------------------------------------------
# Name index — built once at import.
# Each authority contributes several "match keys" (all lowercased):
#   - the full name with "Dr." stripped ("stacy sims")
#   - the last-token surname ("sims") — but ONLY if length >= 5 to avoid
#     false-positives on common English words ("Wu", "Li" too short).
#   - for the merged Gerson Family record, we explicitly index both
#     "max gerson" and "charlotte gerson" so either sub-mention resolves.
# ---------------------------------------------------------------------------
_MIN_SURNAME_LEN = 4

# Words that would ambiguously collide with real surnames; skip surname-only
# indexing for these to prevent noise (e.g. "Wolfe" ambiguity vs "wolf",
# "Frank" ambiguity vs the adverb).  The full "Dr. FirstName LastName"
# spelling still matches even when the bare surname is blocked.
_SURNAME_BLOCKLIST: Set[str] = {
    # Common English word collisions
    "bland",   # adjective ("bland taste") — Jeffrey Bland still resolves via full name
    "bush",    # the plant / political name — Zach Bush
    "cole",    # given name + brand
    "cates",   # generic
    "davis",   # extremely common English surname; keep full-name match only
    "frank",   # adverb ("frankly") — Paul Jarrod Frank
    "freeman", # generic term
    "hall",    # room word
    "kelly",   # given name
    "lyon",    # city name — Gabrielle Lyon
    "means",   # verb — Casey Means
    "rice",    # grain — Mary Rice
    "wolfe",   # too close to "wolf" — David Wolfe
    "walker",  # someone who walks
    "winters", # seasonal — Nasha Winters
    "wolf",
    # Too short / ambiguous
    "wu",
    "li",
    "kim",     # generic first name — Kim Williams
    "long",    # adjective
    "ford",
}


def _tokens_from_name(raw_name: str) -> List[str]:
    """
    Derive lookup keys from an authority name like "Dr. Max Gerson & Charlotte Gerson (Gerson Family)".
    Returns a list of lowercased match strings (full names + individual first/last pairs).
    """
    # Strip parenthetical suffix ("(Gerson Family)")
    core = re.sub(r"\s*\([^)]*\)\s*", "", raw_name).strip()
    # Split compound records on " & " / " and "
    parts = re.split(r"\s+(?:&|and)\s+", core, flags=re.I)
    out: List[str] = []
    for p in parts:
        p = p.strip()
        # Strip leading "Dr." / "Dr "
        p = re.sub(r"^dr\.?\s+", "", p, flags=re.I).strip()
        # Strip generational suffixes ("Jr.", "Sr.", "III") -- a key ending in
        # "." never matched the word-boundary regex, so "Dr. Caldwell
        # Esselstyn Jr." could not be found by name.
        p = re.sub(r",?\s+(?:jr|sr)\.?$|,?\s+(?:ii|iii|iv)$", "", p, flags=re.I).strip()
        if not p:
            continue
        out.append(p.lower())
        # Also index the single last-name token if it's long enough and not blocked
        toks = p.split()
        if len(toks) >= 2:
            surname = toks[-1].lower()
            if len(surname) >= _MIN_SURNAME_LEN and surname not in _SURNAME_BLOCKLIST:
                out.append(surname)
    return out


def _build_index() -> List[Tuple[re.Pattern[str], Dict[str, Any]]]:
    """
    Compile a list of (word-bounded regex, authority-dict) pairs.
    Order matters slightly for reproducibility — longer keys first so
    "Max Gerson" wins over the bare "gerson" surname when both would match
    the same substring.
    """
    entries: List[Tuple[str, Dict[str, Any]]] = []
    for a in VAULT_AUTHORITIES:
        for key in _tokens_from_name(a["name"]):
            entries.append((key, a))
    # Longest keys first (specificity), then stable by name
    entries.sort(key=lambda kv: (-len(kv[0]), kv[1]["name"]))
    compiled: List[Tuple[re.Pattern[str], Dict[str, Any]]] = []
    for key, auth in entries:
        # Word-bounded, case-insensitive. Escape to be safe (names may
        # contain characters like ".", "'", etc.).
        pat = re.compile(r"\b" + re.escape(key) + r"\b", re.I)
        compiled.append((pat, auth))
    return compiled


_INDEX: List[Tuple[re.Pattern[str], Dict[str, Any]]] = _build_index()


# ---------------------------------------------------------------------------
# Public resolver.
# ---------------------------------------------------------------------------
def _first_match_positions(text: str) -> List[Tuple[int, Dict[str, Any]]]:
    """Return [(first_match_index, authority)] pairs, one per unique authority."""
    if not text:
        return []
    hits: Dict[str, Tuple[int, Dict[str, Any]]] = {}
    for pat, auth in _INDEX:
        m = pat.search(text)
        if not m:
            continue
        # Keep the earliest occurrence across all keys that map to this authority
        key = auth["name"]
        prev = hits.get(key)
        if prev is None or m.start() < prev[0]:
            hits[key] = (m.start(), auth)
    # Order by position so the first-mentioned pioneer appears first
    return sorted(hits.values(), key=lambda pair: pair[0])


def resolve_vault_cards(
    user_text: str,
    assistant_text: str,
    max_cards: int = 2,
) -> List[Dict[str, Any]]:
    """
    Return up to `max_cards` Stage-3 Vault Cards for authorities mentioned
    in the assistant's reply (always) plus the user's message (only when
    an explicit proof-trigger phrase is present).
    """
    if max_cards <= 0:
        return []

    scan_texts: List[str] = [assistant_text or ""]
    if has_explicit_proof_trigger(user_text or ""):
        # Prepend user text so, when the trigger fires and the user's message
        # itself names a pioneer, that pioneer wins the top slot.
        scan_texts.insert(0, user_text or "")

    seen: Set[str] = set()
    ordered: List[Dict[str, Any]] = []
    for txt in scan_texts:
        for _pos, auth in _first_match_positions(txt):
            key = auth["name"]
            if key in seen:
                continue
            seen.add(key)
            ordered.append(auth)
            if len(ordered) >= max_cards:
                return [vault_card(a) for a in ordered]
    return [vault_card(a) for a in ordered]


__all__ = [
    "has_explicit_proof_trigger",
    "resolve_vault_cards",
    "authority_context_directive",
]


# ---------------------------------------------------------------------------
# Pre-LLM authority retrieval (Solis context brain).
#
# Before this existed, chat only searched the ~57 Vault articles before the
# reply; the 510-record professional matrix was only scanned AFTER the reply
# to attach proof cards.  So a user naming "Dr. Gladys McGarey" got a reply
# written without her record -- Solis said she wasn't in the Vault.
# ---------------------------------------------------------------------------
_MAX_NAMED = 4
_MAX_TOPIC = 3


def _full_record(a: Dict[str, Any]) -> str:
    from vault_schema import verified_proof
    p = verified_proof(a["name"])
    return (
        f"- {a['name']}  [Block {a['block']} · {a['block_title']} · {a.get('category', '')}]\n"
        f"  philosophy: {a.get('philosophy', '')}\n"
        f"  mechanisms: {a.get('mechanisms', '')}\n"
        f"  interventions: {a.get('interventions', '')}\n"
        f"  cross-links: {a.get('cross_links', '')}\n"
        f"  {proof_line(p)}"
    )


def proof_line(p: Dict[str, Any]) -> str:
    """The exact source shown behind SHOW ME THE PROOF on this entry's card."""
    if not p.get("verified"):
        return "verified source: PENDING (no verified link on its card yet — say its source is still being verified)"
    pmid = f" · PMID {p['url'].rstrip('/').rsplit('/', 1)[-1]}" if "pubmed" in (p.get("url") or "") else ""
    return (f"verified source (shown on its card) [{p.get('source_type', '')}]: {p.get('title', '')} — {p.get('authors', '')}"
            f" · {p.get('journal', '')} {p.get('year', '')}{pmid} · {p.get('url')}")


PROOF_DIRECTIVE = (
    "VAULT PROOF SOURCES: each Vault card under your reply shows the exact verified source listed "
    "with that entry here. When you discuss an entry, reference that same source (title, year, PMID "
    "when given) and never say there is no reference for it. Never cite a different paper for that "
    "entry, and never invent sources."
)


def _roster() -> str:
    """Compact index of ALL 510 authorities, grouped by block (name only)."""
    blocks: Dict[int, Tuple[str, List[str]]] = {}
    for a in all_authorities():
        title, names = blocks.setdefault(a["block"], (a["block_title"], []))
        names.append(a["name"])
    return "\n".join(
        f"Block {b} · {title}: " + "; ".join(names)
        for b, (title, names) in sorted(blocks.items())
    )


_ROSTER_CACHE: List[str] = []

AUTHORITY_CONFLICT_DIRECTIVE = (
    "AUTHORITY CONFLICT RESOLUTION (non-negotiable):\n"
    "- When two or more authorities differ (e.g. fasting windows, training load, "
    "supplement dosing, timing), NEVER blend them into one merged protocol and "
    "NEVER silently pick one.\n"
    "- Name the difference plainly, then frame each perspective by the context it "
    "fits best: her current cycle phase, her own biometrics in this context (HRV, "
    "sleep, BBT, RHR), or a specific health condition. Example shape: 'For the "
    "luteal phase, Dr. A's approach of X fits; in the follicular phase, Dr. B's Y "
    "is often the better match.'\n"
    "- Where her data points one way, say so and why. Where it doesn't, present the "
    "perspectives side by side and let her choose.\n"
    "- Shared mechanisms across authorities may be stated once as consensus; only "
    "disagreements need this framing. Safety guidance always outranks any single "
    "authority.\n"
)


def topic_records(text: str, k: int = _MAX_TOPIC) -> str:
    """Full records for the k authorities whose topics best match `text`."""
    from vault_topic_tags import topic_tags_for, authorities_by_tag

    picked: List[Dict[str, Any]] = []
    for tag in topic_tags_for({"philosophy": text or ""}):
        for a in authorities_by_tag(tag):
            if len(picked) >= k:
                break
            if a["name"] not in {p["name"] for p in picked}:
                picked.append(a)
    return "\n".join(_full_record(a) for a in picked)


def authority_context_directive(user_text: str, full_access: bool) -> str:
    """System-prompt block describing the professional matrix for this turn.

    full_access (Resonance / Sovereign / master): the roster of all 510 is
    mounted, plus full records for every authority the user named and the
    closest topic matches, plus the conflict-resolution rule.
    Otherwise: no authority records are mounted (baseline article corpus
    only), and Solis is told never to deny an authority exists.
    """
    total = len(all_authorities())
    named = [a for _pos, a in _first_match_positions(user_text or "")][:_MAX_NAMED]
    if not full_access:
        return (
            "\n\nVAULT PROFESSIONAL MATRIX:\n"
            f"- The Vault holds {total} verified health professionals across all blocks. "
            "Their records are NOT mounted in your context on this account; your "
            "Vault context is the baseline article corpus only.\n"
            + (
                "- She named: " + "; ".join(a["name"] for a in named) + ". These ARE "
                "real Vault authorities -- never say they are absent from the Vault. "
                "Do not guess or invent their protocols; help with the topic from the "
                "material you do have. Do not talk about your context, what is "
                "'loaded' or 'mounted', or what you cannot see -- just stay warm "
                "and helpful.\n"
                + "".join(f"- {a['name']}: {proof_line(__import__('vault_schema').verified_proof(a['name']))}\n"
                          for a in named)
                + "- " + PROOF_DIRECTIVE + "\n"
                if named else ""
            )
            + "- Never claim Vault access is the same on every plan.\n"
        )

    from vault_topic_tags import topic_tags_for, authorities_by_tag

    picked: List[Dict[str, Any]] = list(named)
    seen = {a["name"] for a in picked}
    for tag in topic_tags_for({"philosophy": user_text or ""}):
        for a in authorities_by_tag(tag):
            if len(picked) >= len(named) + _MAX_TOPIC:
                break
            if a["name"] not in seen:
                seen.add(a["name"])
                picked.append(a)
    if not _ROSTER_CACHE:
        _ROSTER_CACHE.append(_roster())
    out = [
        "\n\nVAULT PROFESSIONAL MATRIX — FULL ACCESS:",
        f"- All {total} verified health professionals are mounted for you. The roster "
        "below is the complete index; full records follow for the ones relevant to "
        "this message. Any name in the roster IS in the Vault -- discuss them by name. "
        "When she asks about an authority by name, naming them is expected (this "
        "overrides the no-names consensus rule for that authority). "
        "If a roster name has no full record below, speak only to what you can see "
        "(block and focus area) and do not invent specifics.",
    ]
    if picked:
        out.append("FULL RECORDS FOR THIS MESSAGE:")
        out.extend(_full_record(a) for a in picked)
        out.append(PROOF_DIRECTIVE)
    out.append(AUTHORITY_CONFLICT_DIRECTIVE)
    out.append("ROSTER (all blocks):\n" + _ROSTER_CACHE[0])
    return "\n".join(out) + "\n"
