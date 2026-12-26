"""Solis Safety Filter — contraindication matrix.

Every nutritional, lifestyle, and supplement recommendation passes through
this filter BEFORE it reaches the user. The filter rewrites unsafe phrases
into safer alternatives and emits explicit safety flags that the UI can show
inline. The filter is deterministic, fast, and runs on every protocol /
chat reply.
"""
from __future__ import annotations

import re
from typing import Dict, List, Tuple

# (Pattern, replacement, reason, applies_when_lambda)
# applies_when receives the ContextDict and returns True/False.

CTX_KEYS = {
    "endo_inflammatory",   # endometriosis OR adenomyosis active
    "anticoagulant",       # blood thinner active
    "vegan",
    "vegetarian",
    "pescatarian",
    "keto",
    "thyroid",             # thyroid dysfunction OR thyroid med
    "pcos",
    "pmdd",
    "ha",                  # hypothalamic amenorrhea
    "soy_free",
    "dairy_free",
    "gluten_free",
    "nut_free",
}

# Each rule: (regex pattern, replacement, reason tag, predicate)
RULES: List[Tuple[re.Pattern, str, str, str]] = [
    # Endo / Adeno — high iodine and pro-inflammatory swaps
    (re.compile(r"\bsea moss\b", re.I),
     "flaxseed and chia",
     "Sea moss is high-iodine and can overstimulate thyroid feedback in inflammatory profiles.",
     "endo_inflammatory"),
    (re.compile(r"\bkelp\b", re.I),
     "low-iodine sea greens (nori in moderation)",
     "Kelp is high-iodine and inappropriate in adeno/endo inflammatory states.",
     "endo_inflammatory"),
    (re.compile(r"\bdulse\b", re.I),
     "small-portion nori",
     "Dulse is high-iodine — moderate to a lower-iodine alternative.",
     "endo_inflammatory"),

    # Anticoagulant — restrict heavy Vit-K rotations
    (re.compile(r"\b(heavy|daily|unmonitored)\s+(spinach|kale|collard|chard)\b", re.I),
     r"consistent (not heavy) portions of \2",
     "Anticoagulants require stable, not surging, vitamin K intake — keep portions steady.",
     "anticoagulant"),
    (re.compile(r"\bkale rotation\b", re.I),
     "a steady, consistent leafy-green portion",
     "Heavy kale rotations destabilize INR on anticoagulants.",
     "anticoagulant"),

    # Vegan — animal-meat swaps
    (re.compile(r"\b(grass-fed )?(beef|steak|lamb|chicken|turkey|pork)\b", re.I),
     "tempeh or lentils with vitamin C (lemon, peppers) to enhance non-heme iron absorption",
     "Vegan profile — animal protein swapped for high-bioavailability plant alternatives.",
     "vegan"),
    (re.compile(r"\b(salmon|sardines?|mackerel|anchov(?:y|ies)|tuna)\b", re.I),
     "algae-based omega-3 (DHA+EPA) with chia or flax",
     "Vegan profile — fish swapped for algae-derived EPA/DHA.",
     "vegan"),
    (re.compile(r"\b(eggs?|yogurt|cheese|milk|whey)\b", re.I),
     "fortified soy or pea-protein equivalents",
     "Vegan profile — dairy/eggs replaced with fortified plant equivalents.",
     "vegan"),

    # Vegetarian (excluding meat & fish, allows eggs/dairy)
    (re.compile(r"\b(grass-fed )?(beef|steak|lamb|chicken|turkey|pork)\b", re.I),
     "lentils, eggs, or Greek yogurt with vitamin C to enhance iron absorption",
     "Vegetarian profile — meat swapped for high-iron plant + dairy/egg sources.",
     "vegetarian"),
    (re.compile(r"\b(salmon|sardines?|mackerel|anchov(?:y|ies)|tuna)\b", re.I),
     "algae-based omega-3 or flax/chia (with vitamin E)",
     "Vegetarian profile — fish swapped for algae or seed-based omega-3.",
     "vegetarian"),

    # Pescatarian — only swap red meat
    (re.compile(r"\b(grass-fed )?(beef|steak|lamb|pork)\b", re.I),
     "wild salmon, sardines, or eggs",
     "Pescatarian profile — red meat swapped for fish/eggs.",
     "pescatarian"),

    # Dairy-free
    (re.compile(r"\b(yogurt|cheese|milk|whey)\b", re.I),
     "fortified almond, oat, or soy alternative",
     "Dairy-free sensitivity — dairy item swapped.",
     "dairy_free"),

    # Soy-free
    (re.compile(r"\b(tofu|tempeh|edamame|soy(?:beans?)?|miso)\b", re.I),
     "lentils or chickpeas",
     "Soy-free sensitivity — soy item swapped.",
     "soy_free"),

    # Gluten-free
    (re.compile(r"\b(whole wheat|wheat bread|barley|rye|couscous|farro)\b", re.I),
     "quinoa, buckwheat, or certified-GF oats",
     "Gluten-free sensitivity — gluten grain swapped.",
     "gluten_free"),

    # Nut-free
    (re.compile(r"\b(almonds?|walnuts?|cashews?|hazelnuts?|pecans?|pistachios?|peanut(?:s|\sbutter)?)\b", re.I),
     "sunflower or pumpkin seeds",
     "Nut-free sensitivity — nuts swapped for safe seeds.",
     "nut_free"),

    # Thyroid — moderate iodine surges
    (re.compile(r"\bhigh-iodine\b", re.I),
     "moderate-iodine",
     "Thyroid profile — moderate iodine intake to avoid feedback overshoot.",
     "thyroid"),

    # HA — restore-energy framing, no caloric restriction language
    (re.compile(r"\b(caloric deficit|cut calories|restrict calories|eat less)\b", re.I),
     "eat to fullness with energy-dense foods (HA recovery requires adequate intake, not restriction)",
     "Hypothalamic amenorrhea — restriction language is contraindicated.",
     "ha"),
    (re.compile(r"\b(fasted (training|cardio)|fasting)\b", re.I),
     "fueled training and fed states",
     "HA recovery requires consistent fueling — fasted protocols are contraindicated.",
     "ha"),
]


def build_context(profile_dict: Dict) -> Dict[str, bool]:
    p = profile_dict.get("pathology", {}) or {}
    ph = profile_dict.get("pharma", {}) or {}
    s = profile_dict.get("sensitivities", {}) or {}
    diet = profile_dict.get("diet", "omnivore")
    ctx = {
        "endo_inflammatory": bool(p.get("endometriosis") or p.get("adenomyosis")),
        "anticoagulant": bool(ph.get("anticoagulants")),
        "vegan": diet == "vegan",
        "vegetarian": diet == "vegetarian",
        "pescatarian": diet == "pescatarian",
        "keto": diet == "keto",
        "thyroid": bool(p.get("thyroid_dysfunction") or ph.get("thyroid_medication")),
        "pcos": bool(p.get("pcos")),
        "pmdd": bool(p.get("pmdd")),
        "ha": bool(p.get("hypothalamic_amenorrhea")),
        "soy_free": bool(s.get("soy_free")),
        "dairy_free": bool(s.get("dairy_free")),
        "gluten_free": bool(s.get("gluten_free")),
        "nut_free": bool(s.get("nut_free")),
    }
    return ctx


# Anticoagulant — anything that adds bleeding risk on top of a blood thinner.
# A word swap cannot make "take a daily aspirin" safe, so the whole sentence
# is replaced with one referral line (once per reply; later matching
# sentences are dropped).
BLEEDING_RISK = re.compile(
    r"\b(aspirin|ibuprofen|naproxen|nsaids?|ginkgo(?:\s+biloba)?|fish[\s-]oil|krill[\s-]oil"
    r"|omega-3\s+(?:supplements?|capsules?|pills?)|curcumin"
    r"|turmeric\s+(?:supplements?|capsules?|extract|pills?)|vitamin\s+e"
    r"|garlic\s+(?:supplements?|capsules?|extract|pills?)|dong\s+quai|feverfew"
    r"|thin(?:s|ning)?\s+(?:the|your)\s+blood)\b",
    re.I,
)
BLEEDING_RISK_LINE = (
    "Because you take a blood thinner, please check with your doctor or pharmacist before "
    "taking any supplement or pain reliever, including aspirin, ibuprofen, fish oil, ginkgo, "
    "turmeric or vitamin E, as these can raise bleeding risk."
)
BLEEDING_RISK_REASON = (
    "Anticoagulants — supplements and pain relievers that add bleeding risk were replaced "
    "with a check-with-your-prescriber line."
)
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def _replace_bleeding_risk(text: str) -> Tuple[str, bool]:
    parts = _SENTENCE_SPLIT.split(text)
    out: List[str] = []
    fired = False
    for s in parts:
        if BLEEDING_RISK.search(s):
            if not fired:
                out.append(BLEEDING_RISK_LINE)
            fired = True
            continue
        out.append(s)
    return (" ".join(out), True) if fired else (text, False)


def filter_text(text: str, ctx: Dict[str, bool]) -> Tuple[str, List[str]]:
    """Run the contraindication matrix over `text` and return the rewritten
    text plus the list of safety reasons that fired."""
    if not text:
        return text, []
    out = text
    fired: List[str] = []
    if ctx.get("anticoagulant"):
        out, hit = _replace_bleeding_risk(out)
        if hit:
            fired.append(BLEEDING_RISK_REASON)
    for pattern, replacement, reason, predicate in RULES:
        if not ctx.get(predicate):
            continue
        new_out, n = pattern.subn(replacement, out)
        if n > 0 and reason not in fired:
            fired.append(reason)
        out = new_out
    return out, fired


def filter_protocol(protocol: Dict[str, str], ctx: Dict[str, bool]) -> Tuple[Dict[str, str], List[str]]:
    """Apply filter_text across each pillar of a protocol dict."""
    filtered: Dict[str, str] = {}
    all_reasons: List[str] = []
    for key, val in protocol.items():
        new_val, reasons = filter_text(val, ctx)
        filtered[key] = new_val
        for r in reasons:
            if r not in all_reasons:
                all_reasons.append(r)
    return filtered, all_reasons


def safety_system_addendum(ctx: Dict[str, bool]) -> str:
    """Hard-rules block injected into the Solis chat system prompt so the LLM
    is constrained BEFORE generation. The filter still runs after generation
    as a final guarantee."""
    lines: List[str] = ["\nCRITICAL SAFETY RULES — never violate:"]
    if ctx.get("endo_inflammatory"):
        lines.append("- DO NOT recommend sea moss, kelp, dulse, or other high-iodine superfoods. Use anti-inflammatory plant-based omega pathways (flax, chia, hemp, algae).")
    if ctx.get("anticoagulant"):
        lines.append("- DO NOT recommend heavy or rotating high-vitamin-K greens (spinach, kale, collards, chard). Steady, consistent portions only.")
        lines.append("- She takes a blood thinner. NEVER suggest aspirin, ibuprofen or other NSAIDs, fish oil or omega-3 supplements, ginkgo, turmeric/curcumin supplements, vitamin E, garlic supplements, dong quai or feverfew; for any supplement or pain relief, tell her to check with her doctor or pharmacist first.")
    if ctx.get("vegan"):
        lines.append("- DO NOT recommend any animal products: no meat, no fish, no dairy, no eggs, no whey. Use plant-based, fortified, or algae alternatives only.")
    if ctx.get("vegetarian"):
        lines.append("- DO NOT recommend meat or fish. Eggs and dairy are permitted.")
    if ctx.get("pescatarian"):
        lines.append("- DO NOT recommend land animal meats (beef, pork, lamb, poultry). Fish, eggs, and dairy are permitted.")
    if ctx.get("dairy_free"):
        lines.append("- DO NOT recommend dairy products (milk, cheese, yogurt, whey). Use fortified plant alternatives.")
    if ctx.get("soy_free"):
        lines.append("- DO NOT recommend soy products (tofu, tempeh, edamame, soy, miso).")
    if ctx.get("gluten_free"):
        lines.append("- DO NOT recommend wheat, barley, rye, couscous, farro. Use quinoa, buckwheat, or certified-GF oats.")
    if ctx.get("nut_free"):
        lines.append("- DO NOT recommend tree nuts or peanuts. Use sunflower or pumpkin seeds.")
    if ctx.get("thyroid"):
        lines.append("- AVOID high-iodine surges. Moderate iodine intake only.")
    if ctx.get("ha"):
        lines.append("- DO NOT suggest caloric restriction, fasting, or fasted training. HA recovery requires sustained, generous fueling.")
    if ctx.get("pmdd"):
        lines.append("- For PMDD, prioritize SSRIs/serotonergic conversation only as a CLINICIAN-LEVEL topic; do not advise medication. Focus on validated lifestyle levers (sleep, magnesium, CBT framing).")
    if len(lines) == 1:
        return ""
    return "\n".join(lines) + "\n"
