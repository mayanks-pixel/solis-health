"""Phase 2a — Core data matrix.

Consolidates the Phase-2a additions in one auditable module:
  * KINETIC_SYNERGIES + ABSORPTION_LOCKS  -> Solis prompt context
  * CONTRACEPTION_NUTRIENT_DEPLETION       -> oral pill / IUD nutrient advisories
  * PERIMENOPAUSE_DIALOGUE_TAGS            -> hot flash / night sweat tag set
  * EXPANDED_CONDITIONS                    -> T2D / HTN / HCH / Obesity entries
  * EXPANDED_PATHOLOGIES                   -> back / sciatica / tension headache
  * EXPANDED_VITAMINS                      -> EPO, Ashwagandha, Vitex, etc.
  * HOUSEHOLD_STRUCTURE + DAILY_RHYTHM     -> Sanctuary Foundation arrays
  * GLOBAL_VAULT_AUTHORS                   -> author directory rows
"""
from __future__ import annotations
from typing import Any, Dict, List

# -------------------------------------------------------------------- 1) Synergy matrix
KINETIC_SYNERGIES: List[Dict[str, Any]] = [
    {"pair": ["magnesium-malate", "vitamin-b6"], "effect": "potentiates cellular ATP cycling; B6 acts as the magnesium cofactor for ~300 metabolic enzymes"},
    {"pair": ["vitamin-d3", "vitamin-k2"], "effect": "D3 absorbs calcium; K2 directs it into bone matrix rather than soft tissue"},
    {"pair": ["vitamin-c", "iron"], "effect": "ascorbate converts ferric to ferrous, lifting non-heme iron uptake 2-3x"},
    {"pair": ["curcumin", "black-pepper"], "effect": "piperine raises curcumin bioavailability ~2000%"},
    {"pair": ["omega-3", "vitamin-e"], "effect": "vitamin E protects EPA/DHA from oxidative degradation in circulation"},
    {"pair": ["chasteberry", "evening-primrose-oil"], "effect": "GLA + dopaminergic prolactin modulation synergise on luteal-phase PMS"},
    {"pair": ["ashwagandha", "magnesium-glycinate"], "effect": "HPA-axis cortisol attenuation paired with parasympathetic magnesium relaxation"},
]
ABSORPTION_LOCKS: List[Dict[str, Any]] = [
    {"pair": ["zinc", "copper"], "rule": "long-term zinc above 40 mg/day depletes copper; ideal Zn:Cu ratio ~8:1 to 12:1"},
    {"pair": ["calcium", "iron"], "rule": "calcium blocks non-heme iron absorption; separate dosing by 2 hours"},
    {"pair": ["calcium", "magnesium"], "rule": "high-dose calcium competes with magnesium for transporters; keep Ca:Mg ≤ 2:1"},
    {"pair": ["alkaline-foods", "acidic-mucus"], "rule": "alkaline cellular food state thins acidic mucus burden; supports endocrine drainage"},
    {"pair": ["coffee", "iron"], "rule": "tannins inhibit iron uptake — buffer 60 min from supplementation"},
    {"pair": ["green-tea", "non-heme-iron"], "rule": "EGCG chelates iron — separate by 2 hours"},
]

# -------------------------------------------------------------------- 5) Contraception
CONTRACEPTION_NUTRIENT_DEPLETION: Dict[str, List[str]] = {
    "oral-pill": ["B6", "B12", "Folate", "Magnesium", "Zinc", "Vitamin C", "Selenium", "CoQ10"],
    "implant":   ["B6", "Magnesium", "Zinc"],
    "hormonal-iud": ["B6", "Magnesium"],
    "copper-iud":   ["Zinc", "Iron (if heavy flow)"],
    "ring":      ["B6", "B12", "Folate", "Magnesium", "Zinc"],
    "patch":     ["B6", "B12", "Folate", "Magnesium", "Zinc"],
    "injection": ["Calcium", "Vitamin D", "B6", "Folate"],
}
CONTRACEPTION_ADVISORY = (
    "Lifestyle-only nutritional context. Solis MUST NOT generate contraceptive timing, "
    "dosing schedules, missed-pill guidance, or any clinical prescriptive advice. "
    "Limit to gentle food / supplement suggestions for the depleted micronutrients above."
)

# -------------------------------------------------------------------- 5b) Perimenopause / menopause
PERIMENOPAUSE_DIALOGUE_TAGS = [
    "hot flashes", "vasomotor surges", "night sweats", "irregular cycles",
    "cycle skip", "sleep fragmentation", "cognitive fog", "bone-density baseline",
    "mood lability", "oestradiol oscillation", "FSH variability",
]
MENOPAUSE_UI_CONTRACT = "hide the active circular cycle wheel; longevity mode only"

# -------------------------------------------------------------------- 4) Expanded conditions / 8) Pathologies / Vitamins

# -------------------------------------------------------------------- 6) Sanctuary Foundation

# -------------------------------------------------------------------- 2) Global Vault Author Directory

# -------------------------------------------------------------------- 7) PDF privacy contract


def solis_prompt_appendix() -> str:
    """Compact Phase-2a appendix folded into the Solis system prompt."""
    lines = [
        "=== Phase 2a · biochemical synergy ===",
        *(f"• {' + '.join(s['pair'])}: {s['effect']}" for s in KINETIC_SYNERGIES),
        "=== Phase 2a · absorption locks ===",
        *(f"• {' + '.join(a['pair'])}: {a['rule']}" for a in ABSORPTION_LOCKS),
        "=== Phase 2a · contraception nutrient advisory ===",
        CONTRACEPTION_ADVISORY,
        *(f"• {k}: depletes {', '.join(v)}" for k, v in CONTRACEPTION_NUTRIENT_DEPLETION.items()),
        "=== Phase 2a · perimenopause dialogue tags ===",
        ", ".join(PERIMENOPAUSE_DIALOGUE_TAGS),
        f"Menopause UI rule: {MENOPAUSE_UI_CONTRACT}.",
    ]
    return "\n".join(lines)
