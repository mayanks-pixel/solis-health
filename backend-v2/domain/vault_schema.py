"""Vault display schema: one 4-phase profile shape for every Vault card
(Foundational Block articles + the professional matrix), plus the
consultative-language pass that removes imperative / dosing directives.

Applied at serve time only; the source corpora (also used to ground the AI)
are not modified."""
from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List, Optional

# Sentence start: beginning of text, after . ! ? ; : or a newline / bullet.
_S = r"(^|(?<=[.!?;:])\s+|\n\s*|[•·]\s*|(?<=\s)-\s+)"

_GERUND = {
    "take": "taking", "track": "tracking", "pair": "pairing", "discuss": "discussing",
    "start": "starting", "do": "doing", "combine": "combining", "order": "ordering",
    "notice": "noticing", "re-test": "re-testing", "retest": "re-testing",
    "refrigerate": "refrigerating", "continue": "continuing", "eat": "eating",
    "re-evaluate": "re-evaluating", "maintain": "maintaining", "watch": "watching",
    "log": "logging", "switch": "switching", "look": "looking", "use": "using",
    "add": "adding", "avoid": "limiting", "drink": "drinking", "keep": "keeping",
    "try": "trying", "get": "getting", "aim": "aiming", "limit": "limiting",
    "check": "checking", "ask": "asking", "test": "testing", "measure": "measuring",
    "begin": "beginning", "stop": "stopping", "prioritise": "prioritising",
    "prioritize": "prioritizing", "choose": "choosing", "increase": "increasing",
    "reduce": "reducing", "supplement": "supplementing", "apply": "applying",
    "spend": "spending", "go": "going", "walk": "walking", "sleep": "sleeping",
    "consider": "considering", "include": "including", "replace": "replacing",
    "dose": "dosing", "administer": "administering", "prescribe": "prescribing",
}
_VERB_ALT = "|".join(sorted((re.escape(v) for v in _GERUND), key=len, reverse=True))
_LEAD = re.compile(_S + r"(?:Always\s+|Then\s+|Also\s+)?(" + _VERB_ALT + r")\b", re.M | re.I)


def _lead_sub(m: "re.Match[str]") -> str:
    verb = m.group(2)
    if not verb[0].isupper():
        return m.group(0)  # lowercase mid-sentence word, not a directive
    v = verb.lower()
    if v in ("prescribe", "prescribing"):
        return m.group(1) + "Focusing on"
    if v == "take":
        return m.group(1) + "Research evaluates taking"
    return m.group(1) + "Research examines " + _GERUND[v]


_RULES: List[tuple] = [
    (_S + r"Prescribing\b", r"\1Focusing on"),
    (_S + r"Administering\b", r"\1Research evaluates"),
    (_S + r"Dosing\b", r"\1Studied amounts of"),
    (r"\bprescrib(?:es|ed|ing)\b", "studies"),
    (r"\bprescriptions?\b", "studied protocols"),
    (r"\badminister(?:s|ed|ing)?\b", "studied"),
    (r"\byou should\b", "research suggests one may"),
    (r"\byou must\b", "research suggests one may"),
    (r"\b(?:you are|you're)\b", "one is"),
    (r"\byou have\b", "one has"),
    (r"\byour\b", "the"),
    (r"\bYour\b", "The"),
    (r"\byou\b", "one"),
    (r"\bYou\b", "One"),
]
_COMPILED = [(re.compile(p, re.M), r) for p, r in _RULES]

_URL = re.compile(r"\[(?:https?://[^\]]*)\]\((?:[^)]*)\)|\(?https?://\S+\)?")

# Per-body-weight amounts read as a ratio, not as a fixed dose.
_PER_KG = re.compile(
    r"\b\d+(?:[.,]\d+)*(?:\s?(?:–|-|to)\s?\d+(?:[.,]\d+)*)?\s?(?:g|grams?|mg|kcal|calories)\s?(?:/|per)\s?kg"
    r"(?:\s+of)?(?:\s+(?:body\s?weight|bodyweight))?", re.I)

# Specific dose amounts ("300–400 mg", "2 g/day", "5,000 IU") are replaced with
# a neutral phrase so no card reads as a personal dosing instruction.
_DOSE = re.compile(
    r"\b\d+(?:[.,]\d+)*(?:\s?(?:–|-|to)\s?\d+(?:[.,]\d+)*)?\s?"
    r"(?:mg|mcg|µg|g|IU|iu|ml|mL|grams?|milligrams?|micrograms?|units?)\b"
    r"(?:\s?(?:/|per)\s?(?:day|d|kg|dose))?")


def consultative(text: Optional[str]) -> str:
    """3rd-person, evidence-based phrasing; never a directive."""
    if not isinstance(text, str) or not text:
        return text or ""
    out = _URL.sub("", text)
    out = _PER_KG.sub("a studied ratio relative to body weight", out)
    out = _DOSE.sub("a studied amount", out)
    out = _LEAD.sub(_lead_sub, out)
    for pat, rep in _COMPILED:
        out = pat.sub(rep, out)
    return re.sub(r"[ \t]{2,}", " ", out).strip()


_LUNAR = ("lunar", "chrono", "circadian", "light")
_CLINICAL = ("medicine", "pathological", "endocrine", "clinical", "symptom",
             "gastro", "inflammation", "metabolic", "neurochemical", "cycle systems")


def pill_for(category: str) -> str:
    c = (category or "").lower()
    if any(k in c for k in _LUNAR):
        return "lunar"
    if any(k in c for k in _CLINICAL):
        return "clinical"
    return "academic"


_SENT = re.compile(r"(?<=[.!?])\s+")

# ---------------------------------------------------------------------------
# Verified proof citations (built by scripts/build_vault_citations.py; every
# record passed the 3-point check). Entries without a record are flagged in
# vault_citation_audit.json and show "verification pending", never a link.
# ---------------------------------------------------------------------------
_CIT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "vault_citations.json")
_CIT_CACHE: Dict[str, Any] = {"mtime": None, "data": {}}
_COMMUNITY = re.compile(r"\b(community|education|educator|advoca|teach)", re.I)


def citations() -> Dict[str, Dict[str, Any]]:
    try:
        m = os.path.getmtime(_CIT_PATH)
    except OSError:
        return {}
    if m != _CIT_CACHE["mtime"]:
        with open(_CIT_PATH, encoding="utf-8") as fh:
            _CIT_CACHE["data"] = json.load(fh)
        _CIT_CACHE["mtime"] = m
    return _CIT_CACHE["data"]


def authority_pill(a: Dict[str, Any]) -> str:
    if a.get("category") == "traditional":
        return "community" if _COMMUNITY.search((a.get("philosophy") or "")[:200]) else "traditional"
    return pill_for(a.get("block_title", ""))


def entry_pill(key: str, default: str) -> str:
    c = citations().get(key)
    if c:
        return c["pill"]
    return _PILL_OVERRIDES.get(key, default)


# Owner-assigned pills for entries still awaiting a verifiable source.
_PILL_OVERRIDES: Dict[str, str] = {
    "Dr. Shefali Kalyani": "clinical", "Dr. Julie Wiebe (Diaphragm-Pelvic Piston Focus)": "clinical",
    "Dr. Prudence Hall (Adenomyosis)": "clinical", "Dr. Padmaja Patel": "clinical",
    "Dr. Xavier de Radiguès (International Reproductive Health Focus)": "clinical",
    "Dr. Sally Moorcroft": "clinical", "Dr. Gerard Dunne (Endometriosis)": "clinical",
    "Dr. David Jacka": "clinical", "Dr. Geetha Venkatesh": "traditional", "Dr. Sarita Shrestha": "traditional",
}


def source_type(c: Dict[str, Any]) -> str:
    """Provenance label shown at the top of the proof popup."""
    src, pill = c.get("source"), c.get("pill")
    if src == "pubmed":
        return "Peer-Reviewed Journal Study"
    if src == "ema" or pill == "traditional":
        return "Traditional Text / Botanical Monograph"
    if pill == "clinical":
        return "Published Clinical Practice / Textbook"
    return "Published Book / Primary Resource"


def verified_proof(key: str) -> Dict[str, Any]:
    c = citations().get(key)
    if not c:
        return {
            "label": "Source verification pending",
            "citation": "No source has passed Solis's 3-point citation check for this entry yet, "
                        "so no link is shown. It is listed in the citation audit for review.",
            "url": None,
            "verified": False,
        }
    line = ". ".join(x.rstrip(".") for x in (c.get("authors"), c.get("title", ""),
                                              c.get("journal"), c.get("year")) if x) + "."
    label = c["label"]
    if c.get("source") != "pubmed" and "peer-reviewed" in label.lower():
        label = source_type(c)  # a book is never labelled peer-reviewed
    return {
        "label": label, "citation": line, "url": c["url"], "title": c.get("title"),
        "authors": c.get("authors"), "journal": c.get("journal"), "year": c.get("year"),
        "source_type": source_type(c), "note": _public_note(c.get("note")),
        "verified": True,
    }


# Audit bookkeeping stays in vault_citations.json; it is not shown to users.
_INTERNAL_NOTE = ("topic audit", "owner-audit", "year corrected")


def _public_note(note: Optional[str]) -> Optional[str]:
    if note and note.strip().lower().startswith(_INTERNAL_NOTE):
        return None
    return note


_INTERVENTION_HINT = re.compile(
    r"\b(\d+\s?(?:mg|mcg|g|iu|ml|min|minutes|hours?)|daily|supplement|intake|protocol|"
    r"exposure|training|diet|dose|dosing|ratio|timing)\b", re.I)


def _load_section_overrides() -> Dict[str, Dict[str, str]]:
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "vault_section_overrides.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return {k: v for k, v in json.load(fh).items() if not k.startswith("_")}
    except (OSError, ValueError):
        return {}


# Hand-written Section 2/3 for cards whose generated text repeated Section 2
# or used a placeholder. Ids are unchanged; only the displayed text differs.
_SECTION_OVERRIDES = _load_section_overrides()


def article_profile(a: Dict[str, Any]) -> Dict[str, Any]:
    """Foundational Block article -> the same 4-phase profile as the matrix."""
    prof = _article_profile_base(a)
    ov = _SECTION_OVERRIDES.get(a["id"])
    if ov:
        for field in ("mechanisms", "interventions"):
            if ov.get(field):
                prof[field] = consultative(ov[field])
    return prof


def _article_profile_base(a: Dict[str, Any]) -> Dict[str, Any]:
    pf = a.get("profile_fields")
    if pf:  # entry already authored in the 4-phase schema
        return {
            "tier_label": f"Foundational Block · {a.get('category', '')}",
            "pill": entry_pill(a["id"], pf.get("pill") or pill_for(a.get("category", ""))),
            "philosophy": consultative(pf["philosophy"]),
            "mechanisms": consultative(pf["mechanisms"]),
            "interventions": consultative(pf["interventions"]),
            "cross_links": consultative(pf["cross_links"]),
            "proof": verified_proof(a["id"]),
        }
    body = consultative(a.get("body") or "")
    sentences = [s for s in _SENT.split(body) if s.strip()]
    philosophy = consultative(a.get("summary") or (sentences[0] if sentences else ""))
    steps = a.get("what_now") or []
    if steps:
        interventions = " ".join(consultative(s).rstrip(".") + "." for s in steps)
    else:
        hits = [s for s in sentences if _INTERVENTION_HINT.search(s)][:2]
        interventions = " ".join(hits) if hits else (
            "Published work in this area centres on observational tracking and "
            "lifestyle factors rather than a single studied intervention.")
    tags = [t for t in (a.get("tags") or []) if t]
    cross = ("Related Vault topics: " + ", ".join(tags) + ".") if tags else (
        f"Connects with other entries in {a.get('category', 'the Vault')}.")
    return {
        "tier_label": f"Foundational Block · {a.get('category', '')}",
        "pill": entry_pill(a["id"], pill_for(a.get("category", ""))),
        "philosophy": philosophy,
        "mechanisms": body,
        "interventions": interventions,
        "cross_links": cross,
        "proof": verified_proof(a["id"]),
    }


def article_out(a: Dict[str, Any]) -> Dict[str, Any]:
    """API shape for an article: no WHAT NOW steps, no raw citation fields in
    the body; the source lives only in profile.proof."""
    out = {k: v for k, v in a.items()
           if k not in ("what_now", "raw_extract", "profile_fields", "citation", "citation_url", "source_label")}
    out["summary"] = consultative(a.get("summary") or "")
    out["body"] = consultative(a.get("body") or "")
    out["profile"] = article_profile(a)
    return out
