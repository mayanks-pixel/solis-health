"""Layperson -> clinical synonym map for Vault search.

Each everyday term expands to clinical terms. A term ending in "*" is a stem
and matches at the start of a word ("menstrua*" -> menstrual, menstruation);
every other term must match as a whole word (optional plural "s"), so "flow"
never hits "flower" and "iron" never hits "ironic". Mirrored in
frontend/src/lib/vault-search.ts (keep both in sync).
"""
from __future__ import annotations

import re
from functools import lru_cache
from typing import List, Tuple

SYNONYMS = {
    "womb": ["uterus", "uterine", "endometri*", "adenomyosis", "cervix", "pelvic", "pelvic floor"],
    "eggs": ["oocyte", "ovarian", "ovary", "ovarian reserve", "follicle", "follicular", "ovulat*"],
    "blood": ["menses", "menstrua*", "flow", "clot", "iron", "anemi*", "anaemi*", "spotting", "bleed*"],
    "bones": ["bone density", "osteopor*", "skeletal", "calcium", "estrogen balance", "bone"],
    "period": ["menses", "menstrua*", "luteal", "amenorrh*", "dysmenorrh*", "menstrual cycle"],
}
SYNONYMS["egg"] = SYNONYMS["eggs"]
SYNONYMS["bone"] = SYNONYMS["bones"]
SYNONYMS["periods"] = SYNONYMS["period"]

# Everyday words that also have a non-medical meaning ("a period of time",
# "blood pressure"): the typed word itself counts for little, so the clinical
# equivalents decide the ranking.
AMBIGUOUS = {"period", "periods", "blood"}


def term_regex(term: str) -> str:
    if term.endswith("*"):
        return rf"\b{re.escape(term[:-1])}"
    return rf"\b{re.escape(term)}s?\b"


def expand(token: str) -> List[str]:
    """The token itself plus its clinical equivalents (stems without '*')."""
    t = token.lower()
    return [t] + [s.rstrip("*") for s in SYNONYMS.get(t, [])]


@lru_cache(maxsize=256)
def _patterns(token: str) -> Tuple[Tuple["re.Pattern[str]", int], ...]:
    """Word-boundary patterns with weights. Earlier terms in the list are the
    closer equivalents (uterus before pelvic), so they weigh more."""
    t = token.lower()
    syn = SYNONYMS.get(t, [])
    self_w = 1 if t in AMBIGUOUS else len(syn) + 2
    out = [(re.compile(term_regex(t)), self_w)]
    out += [(re.compile(term_regex(s)), len(syn) - i) for i, s in enumerate(syn)]
    return tuple(out)


def synonym_score(text: str, tokens: List[str]) -> int:
    """0 unless every token (or one of its synonyms) appears; else a weight."""
    total = 0
    for t in tokens:
        pats = _patterns(t)
        hit = sum(w for p, w in pats if p.search(text))
        # an ambiguous word alone ("a period of time") is not a match
        clinical = t.lower() not in AMBIGUOUS or any(p.search(text) for p, _ in pats[1:])
        if not hit or not clinical:
            return 0
        total += hit
    return total


def has_synonyms(tokens: List[str]) -> bool:
    return any(t.lower() in SYNONYMS for t in tokens)
