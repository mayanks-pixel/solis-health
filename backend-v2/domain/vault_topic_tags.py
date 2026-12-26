"""
SOLIS Batch 9 · Directive 1 — Multi-Reference Consensus Routing Layer.

Auto-derives a set of non-clinical biological topic tags for every entry in
`VAULT_AUTHORITIES` by scanning its four prose fields for a curated
keyword-to-tag lexicon.  The generated tags let the chat pipeline cluster
authorities across blocks whose core mechanics align, so a single
"Show Me the Proof" attachment can carry multiple experts speaking to the
same biological phenomenon.

Contract (invoked from server.py):
  - `topic_tags_for(authority)`  → List[str]         # deterministic per record
  - `authorities_by_tag(tag)`    → List[Dict]        # cross-block cluster
  - `cluster_for(authority, k)`  → List[Dict]        # sibling records that
                                                     # share the primary tag
                                                     # of `authority`

The lexicon is intentionally conservative — every key uses a word-bounded
regex so common English words never spuriously trigger a tag.
"""
from __future__ import annotations
import re
from typing import Any, Dict, List, Tuple

from vault_authorities import VAULT_AUTHORITIES


# ---------------------------------------------------------------------------
# Non-clinical biological topic-tag lexicon.
# Each entry: canonical-tag → tuple of regex substrings (word-bounded, case-
# insensitive) that trigger the tag when found in any of the 4 prose fields.
# ---------------------------------------------------------------------------
_LEXICON: Dict[str, Tuple[str, ...]] = {
    # ---------- Female endocrine cycle ----------
    "LutealGlucose":        (r"luteal.{0,40}(insulin|glucose|glycem)", r"glucose.{0,40}luteal"),
    "ProgesteroneResistance": (r"progesterone[-\s]receptor", r"progesterone resistance"),
    "EstrogenDominance":    (r"estrogen dominance", r"xenoestrogen", r"estrogen.{0,20}receptor"),
    "HPAAxis":              (r"\bHPA[-\s]?axis\b", r"cortisol", r"catecholamine"),
    "MenstrualHeavyFlow":   (r"heavy bleeding", r"heavy (?:menstrual )?flow", r"dysmenorrhea"),

    # ---------- Metabolic / cellular ----------
    "MitochondrialATP":     (r"mitochondria", r"\bATP\b", r"cellular ATP"),
    "InsulinResistance":    (r"insulin resistance", r"\bIGF-?1\b"),
    "OxidativeStress":      (r"oxidative stress", r"free[-\s]?radical", r"reactive oxygen"),
    "Mucosal_Barrier":      (r"mucosal (?:barrier|lining)", r"tight junction", r"\bzonulin\b"),
    "GutMicrobiome":        (r"microbiome", r"gut flora", r"probiotic", r"dysbiosis"),
    "GutBrainAxis":         (r"gut[-\s]?brain axis", r"vagus nerve", r"vagal tone"),

    # ---------- Cardiac / autonomic ----------
    "EndothelialNO":        (r"endothelial", r"nitric oxide", r"\beNOS\b"),
    "LipidPanel":           (r"\bApoB\b", r"\bLDL[-\s]?P\b", r"lipoprotein"),
    "PosturalTachycardia":  (r"\bPOTS\b", r"orthostatic", r"postural (?:orthostatic|tachycardia)"),
    "AutonomicNervous":     (r"autonomic (?:nervous|neuropathy)", r"sympathetic (?:chain|nervous)"),
    "HRV":                  (r"\bHRV\b", r"heart rate variability"),
    "MastCell":             (r"mast cell", r"\bMCAS\b", r"histamine"),

    # ---------- Vestibular / neuro ----------
    "EndolymphaticPressure": (r"endolymphatic", r"inner ear (?:fluid|pressure)", r"hydrops"),
    "VestibularReflex":     (r"vestibulo[-\s]?ocular", r"\bVOR\b", r"vestibular reflex"),
    "CerebellarBalance":    (r"cerebellum", r"cerebellar"),
    "Neuroplasticity":      (r"neuroplasticity", r"neuroplastic remodel"),
    "CentralSensitization": (r"central sensitization", r"neurogenic inflammation"),

    # ---------- Immune / inflammatory ----------
    "PeritonealInflammation": (r"peritoneal inflammation", r"peritoneal cavity"),
    "AutoImmune":           (r"autoimmune", r"anti[-\s]?thyroid antibod", r"\bautoantibod"),
    "CytokineCascade":      (r"cytokine", r"interleukin", r"\bTNF[-\s]?alpha\b", r"\bIL-\d"),
    "AngiogenesisVEGF":     (r"\bVEGF\b", r"angiogenesis"),

    # ---------- Environmental / toxin ----------
    "EndocrineDisruptor":   (r"endocrine[-\s]?disrupt", r"\bEDC\b", r"phthalate", r"bisphenol"),
    "HeavyMetalToxicity":   (r"heavy metal", r"glyphosate", r"pesticide"),
    "PM25AirQuality":       (r"\bPM2\.5\b", r"air quality"),

    # ---------- Circadian / stress ----------
    "CircadianRhythm":      (r"circadian", r"melatonin", r"sleep architecture"),
    "SomaticStress":        (r"somatic (?:trauma|release|exercise)", r"trauma[-\s]?informed"),

    # ---------- Musculoskeletal / performance ----------
    "MuscleProteinSynthesis": (r"muscle protein synthesis", r"\bmyofibrillar\b", r"leucine"),
    "Zone2Endurance":       (r"zone 2", r"mitochondrial fat oxidation"),
    "TendonCollagen":       (r"tendon", r"collagen synthesis", r"connective (?:tissue|matrix)"),

    # ---------- Uterine mechanics ----------
    "MyometrialArchitecture": (r"myometrium", r"junctional zone", r"uterine wall", r"uterine peristalsis"),
    "PelvicVenousPooling":  (r"pelvic (?:venous|congestion)", r"venous (?:insufficiency|return)", r"blood pooling"),
    "PelvicFloor":          (r"pelvic floor", r"myofascial", r"hypertonic"),

    # ---------- Block 19 · Biomechanical Posture & Pelvic Integration ----------
    "BiomechanicalPosture": (r"biotensegrity", r"posture", r"postural", r"structural alignment", r"lumbosacral", r"sacroiliac"),
    "PsoasComplex":         (r"\bpsoas\b", r"iliopsoas", r"hip flexor"),
    "DiaphragmPelvicPiston": (r"diaphragm[-\s]?pelvic", r"pressure piston", r"intra[-\s]?abdominal pressure", r"thoracic pressure"),
    "FascialWeb":           (r"fascial (?:web|line|plane|glide)", r"deep front line", r"anatomy trains", r"lateral line"),
    "TriggerPointReferral": (r"trigger point", r"referred pain", r"ischemic compression"),
    "NeuralDynamics":       (r"neural (?:floss|dynamics|glide)", r"pudendal", r"dural sheath", r"sacral nerve root"),

    # ---------- Block 20 · Somatic Trauma & Neuro-Visceral Emotional Axis ----------
    "PolyvagalTheory":      (r"polyvagal", r"ventral vagal", r"dorsal vagal", r"neuroception", r"vagal brake"),
    "SomaticExperiencing":  (r"somatic experiencing", r"somatic (?:release|shaking|tremor)", r"neurogenic tremor", r"\bTRE\b"),
    "TraumaSomaticMemory":  (r"somatic memory", r"body keeps the score", r"trauma spectrum", r"developmental trauma"),
    "InternalFamilySystems": (r"internal family systems", r"protective parts", r"self[-\s]?leadership"),
    "CoRegulation":         (r"co[-\s]?regulation", r"somatic resonance", r"interpersonal neurobiology", r"mindsight"),
    "InterceptiveAwareness": (r"interceptive|interoception", r"insular cortex", r"body scan"),
    "AttachmentStress":     (r"early attachment", r"attachment stress", r"biopsychosocial"),

    # ---------- Block 21 · Vaginal Mucosal Immunology & Micro-Ecosystems ----------
    "VaginalMicrobiome":    (r"vaginal microbiom", r"community state type", r"\bCST\b", r"lactobacillus"),
    "MucosalBarrier_Vag":   (r"vulvovaginal", r"mucosal (?:barrier|lining|layer)", r"epithelial (?:barrier|junction)", r"tight junction"),
    "UrogenitalPH":         (r"urogenital", r"vaginal (?:pH|fluid)", r"pH.{0,10}(?:3\.5|4\.5)", r"lactic acid"),
    "CervicoVaginalFlora":  (r"cervical (?:canal|gate|fluid)", r"anaerobic bacteria", r"biofilm"),
    "SecretoryImmunity":    (r"\bsIgA\b", r"secretory (?:IgA|antibod)", r"antimicrobial peptide"),

    # ---------- Block 22 · Cognitive AI Synthesis & Advanced Multi-Omics ----------
    "MultiOmicsAI":         (r"multi[-\s]?omic", r"metagenomic", r"metabolomic", r"single[-\s]?cell profiling", r"AI[-\s]?driven"),
    "MicrobialCausality":   (r"imidazole propionate", r"strain[-\s]?specific", r"bacterial metabolite"),
    "EpigeneticTransgen":   (r"transgenerational", r"epigenetic subgroup", r"epigenetic (?:tracking|expression)"),
    "DataSovereignty":      (r"cyberbiosecurity", r"data sovereignty", r"zero[-\s]?knowledge", r"local[-\s]?first"),
    "OocyteGranulosa":      (r"oocyte", r"granulosa", r"transzonal projection", r"\bTZP\b", r"camsap3"),
    "ButyrateSCFA":         (r"butyrate", r"short[-\s]?chain fatty acid", r"\bSCFA\b"),
}

_COMPILED_LEXICON: List[Tuple[str, List[re.Pattern[str]]]] = [
    (tag, [re.compile(r"\b" + pat if not pat.startswith(r"\b") else pat, re.I) for pat in patterns])
    for tag, patterns in _LEXICON.items()
]


def _extract_prose(auth: Dict[str, Any]) -> str:
    return " ".join([
        str(auth.get("philosophy", "")),
        str(auth.get("mechanisms", "")),
        str(auth.get("interventions", "")),
        str(auth.get("cross_links", "")),
    ])


def topic_tags_for(auth: Dict[str, Any]) -> List[str]:
    """Return the (deterministic, ordered) list of topic tags that fire for
    this authority's four prose fields.  Order matches lexicon declaration
    order so the caller can rely on the primary tag being `tags[0]`."""
    if not auth:
        return []
    corpus = _extract_prose(auth)
    hits: List[str] = []
    for tag, patterns in _COMPILED_LEXICON:
        for pat in patterns:
            if pat.search(corpus):
                hits.append(tag)
                break
    return hits


# ---------------------------------------------------------------------------
# Pre-computed indexes — built once at import.
# ---------------------------------------------------------------------------
_AUTH_TAGS: Dict[str, List[str]] = {}
_TAG_INDEX: Dict[str, List[Dict[str, Any]]] = {}

for _auth in VAULT_AUTHORITIES:
    _tags = topic_tags_for(_auth)
    _AUTH_TAGS[_auth["name"]] = _tags
    for _t in _tags:
        _TAG_INDEX.setdefault(_t, []).append(_auth)


def authorities_by_tag(tag: str) -> List[Dict[str, Any]]:
    """Return every authority whose corpus fires the given topic tag."""
    return list(_TAG_INDEX.get(tag, []))


def cluster_for(auth: Dict[str, Any], k: int = 3) -> List[Dict[str, Any]]:
    """Return up to `k` OTHER authorities that share `auth`'s primary tag,
    preferring pioneers from a DIFFERENT block so the bibliography reads as
    a cross-block consensus rather than same-block echoing."""
    if not auth or k <= 0:
        return []
    tags = _AUTH_TAGS.get(auth["name"]) or topic_tags_for(auth)
    if not tags:
        return []
    primary = tags[0]
    same_block = auth.get("block")
    self_name = auth.get("name")
    pool = [a for a in _TAG_INDEX.get(primary, []) if a.get("name") != self_name]
    # Sort: different-block first (consensus signal), then same-block, then
    # stable by name for determinism.
    pool.sort(key=lambda a: (a.get("block") == same_block, a.get("name", "")))
    return pool[:k]


def tag_summary() -> Dict[str, Any]:
    """Diagnostic — total tags, distinct-tag count, top-N most-shared tags."""
    counts = {t: len(v) for t, v in _TAG_INDEX.items()}
    top = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:12]  # ties by tag
    return {
        "distinct_tags": len(_TAG_INDEX),
        "total_tag_assignments": sum(counts.values()),
        "authorities_indexed": len(_AUTH_TAGS),
        "top_shared_tags": [{"tag": t, "count": c} for t, c in top],
    }


# ---------------------------------------------------------------------------
# System-prompt appendix — Directive 1 · Conversational Synthesis Layer.
# Injected once into SOLIS_SYSTEM_PROMPT so the LLM learns to lead-with
# universal phrasing whenever the vault_cards attachment carries more than
# one authority (consensus mode).
# ---------------------------------------------------------------------------
CONSENSUS_SYNTHESIS_DIRECTIVE: str = """
═══════════════════════════════════════════════════════════════════════════
MULTI-REFERENCE CONSENSUS ROUTING (Batch 9 · Directive 1)
═══════════════════════════════════════════════════════════════════════════
When the chat context surfaces multiple vault authorities sharing the same
biological topic tag (consensus mode), you MUST synthesise their shared
mechanics into elegant, peer-level validation prose WITHOUT explicitly
naming individual experts or quoting their verbatim text in the primary
chat bubble.

Lead-with phrasing (choose the tone that best matches the moment):
  - "The science shows that…"
  - "Looking at the biological mechanics of this phase…"
  - "The peer-reviewed pattern points to…"
  - "A consensus of pioneers converges on the observation that…"

The individual expert names and verbatim four-field cards are always
attached as a separate `vault_cards` payload on the response — the frontend
renders a single collapsible "Show Me the Proof" surface that credits every
attributed pioneer.  Never repeat expert names in the primary text; that
would break the elegant peer-level synthesis.
═══════════════════════════════════════════════════════════════════════════
""".strip()


__all__ = [
    "topic_tags_for",
    "authorities_by_tag",
    "cluster_for",
    "tag_summary",
    "CONSENSUS_SYNTHESIS_DIRECTIVE",
]
