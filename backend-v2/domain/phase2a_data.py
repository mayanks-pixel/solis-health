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
EXPANDED_CONDITIONS = [
    {"id": "type_2_diabetes",   "label": "Type 2 Diabetes / Insulin Resistance"},
    {"id": "hypertension",      "label": "Hypertension (High Blood Pressure)"},
    {"id": "hypercholesterolemia", "label": "Hypercholesterolemia (High Cholesterol)"},
    {"id": "obesity_metabolic", "label": "Obesity / Metabolic Weight Management"},
]
EXPANDED_PATHOLOGIES = [
    {"id": "lower_back_pain", "label": "Lower Back Pain"},
    {"id": "upper_back_pain", "label": "Upper Back Pain"},
    {"id": "pelvic_girdle_pain", "label": "Pelvic Girdle Pain"},
    {"id": "sciatica", "label": "Sciatica"},
    {"id": "tension_headache", "label": "Tension Headaches"},
]
EXPANDED_VITAMINS = [
    "Evening Primrose Oil", "Dandelion Root", "Ashwagandha",
    "Chasteberry (Vitex)", "Black Cohosh", "Maca Root",
]
# Phase 2a item 8 — retire the legacy field name. Kept as a sentinel so the
# server can verify it is no longer being written.
RETIRED_PROFILE_FIELDS = ["sensitivities_and_exclusions"]

# -------------------------------------------------------------------- 6) Sanctuary Foundation
HOUSEHOLD_STRUCTURE = [
    {"id": "living_alone", "label": "Living Alone"},
    {"id": "shared_flatmates", "label": "Shared Accommodation / Flatmates"},
    {"id": "with_partner", "label": "Living with Partner"},
    {"id": "nuclear_family", "label": "Nuclear Family"},
    {"id": "multigen", "label": "Multi-Generational Household"},
    {"id": "with_parents", "label": "Living with Parents"},
    {"id": "caregiver", "label": "Caregiver Responsibilities"},
]
DAILY_RHYTHM = [
    {"id": "sedentary", "label": "Sedentary / Desk-Based"},
    {"id": "physical_labor", "label": "High-Physical Labor / Trades"},
    {"id": "active_services", "label": "Active Services / On-Your-Feet"},
    {"id": "shift_work", "label": "Shift Work / Irregular Hours"},
    {"id": "high_stress_corp", "label": "High-Stress / Corporate"},
    {"id": "entrepreneur", "label": "Entrepreneur / Solo Business"},
    {"id": "domestic", "label": "Full-Time Parenting / Domestic Management"},
    {"id": "student", "label": "Student / Academic"},
]

# -------------------------------------------------------------------- 2) Global Vault Author Directory
GLOBAL_VAULT_AUTHORS: List[Dict[str, Any]] = [
    {"id": "queen-afua", "name": "Queen Afua", "focus": "Sacred Womb Wellness & Holistic Feminine Healing", "citation": "Queen Afua · Sacred Woman (One World/Ballantine, 2000)"},
    {"id": "andrew-saul", "name": "Dr. Andrew Saul, PhD", "focus": "Doctor Yourself Database", "citation": "doctoryourself.com archive · Orthomolecular News Service"},
    {"id": "linus-pauling", "name": "Dr. Linus Pauling", "focus": "Micronutrient archives", "citation": "Linus Pauling Institute, Oregon State University"},
    {"id": "abram-hoffer", "name": "Dr. Abram Hoffer, MD, PhD", "focus": "Orthomolecular neurochemical baselines", "citation": "Journal of Orthomolecular Medicine archives"},
    {"id": "isom-omns", "name": "International Society for Orthomolecular Medicine", "focus": "OMNS / ISOM public archive", "citation": "orthomolecular.org/resources/omns"},
    {"id": "vasant-lad", "name": "Dr. Vasant Lad", "focus": "Ayurveda", "citation": "The Ayurvedic Institute, Albuquerque"},
    {"id": "maya-tiwari", "name": "Maya Tiwari", "focus": "Ayurveda / Wise Earth Monastery", "citation": "Wise Earth Ayurveda lineage"},
    {"id": "angela-wu", "name": "Dr. Angela Wu", "focus": "Traditional Chinese Medicine", "citation": "Fertility Wisdom (Hay House, 2006)"},
    {"id": "maoshing-ni", "name": "Dr. Maoshing Ni", "focus": "Traditional Chinese Medicine longevity", "citation": "Secrets of Self-Healing (Avery, 2008)"},
    {"id": "bibiano-sablan", "name": "Dr. Bibiano Sablan", "focus": "Filipino Hilot / Herbal Systems", "citation": "Philippine Institute of Traditional and Alternative Health Care (PITAHC)"},
    {"id": "hildegard-bingen", "name": "St. Hildegard von Bingen", "focus": "European phytotherapy", "citation": "Physica & Causae et Curae (c. 1150)"},
    {"id": "jean-valnet", "name": "Dr. Jean Valnet", "focus": "European phytotherapy / aromatherapy", "citation": "The Practice of Aromatherapy (Healing Arts Press, 1980)"},
    {"id": "llaila-afrika", "name": "Dr. Llaila Afrika", "focus": "Ancestral nutrition", "citation": "African Holistic Health (Seaburn, 1989)"},
    {"id": "aviva-romm", "name": "Dr. Aviva Romm", "focus": "Functional endocrinology / herbalism", "citation": "avivaromm.com clinical archive"},
    {"id": "barbara-oneill", "name": "Dr. Barbara O'Neill", "focus": "Natural lifestyle medicine", "citation": "Self Heal by Design lecture series"},
    {"id": "jolene-brighten", "name": "Dr. Jolene Brighten", "focus": "Hormonal / post-pill recovery", "citation": "Beyond the Pill (HarperOne, 2019)"},
    {"id": "christiane-northrup", "name": "Dr. Christiane Northrup", "focus": "Women's wisdom", "citation": "Women's Bodies, Women's Wisdom (Bantam, 1994; revised 2020)"},
    {"id": "sara-gottfried", "name": "Dr. Sara Gottfried", "focus": "Hormone cure / precision medicine", "citation": "The Hormone Cure (Scribner, 2013)"},
    {"id": "izabella-wentz", "name": "Dr. Izabella Wentz", "focus": "Hashimoto's / autoimmune thyroid", "citation": "thyroidpharmacist.com clinical archive"},
    {"id": "neal-barnard", "name": "Dr. Neal Barnard / PCRM", "focus": "Plant-based reversal of T2D, HTN, HCH, obesity", "citation": "Physicians Committee for Responsible Medicine · pcrm.org"},
    {"id": "dr-sally", "name": "Dr. Sally", "focus": "Chronic-condition lifestyle reversal protocols", "citation": "Dr. Sally clinical archive (internal reference)"},
]

# -------------------------------------------------------------------- 7) PDF privacy contract
PDF_PRIVACY_RULES = {
    "chat_transcripts_included": False,        # absolute exclusion
    "high_stress_aggregation_only": True,      # count, never prose
    "auto_purge_minutes": 60,                  # local cache lifetime
}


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
