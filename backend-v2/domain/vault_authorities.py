"""
SOLIS Vault — Master Authority Database (Phase 2C · Batch 8).

Structural ingestion per master directive:
  * Two categories:
      - 'academic'    : Blocks 1-16 (Academic, Clinical, and Peer-Reviewed Literature)
      - 'traditional' : Block 17    (Traditional Community Advocates & Experiential
                                     Ancestral Systems)
  * Four-field schema per profile:
      - philosophy   : Core Clinical / Traditional Philosophy
      - mechanisms   : Key Mechanisms & Pathways
      - interventions: Studied Interventions
      - cross_links  : Cross-Functional Links
  * Duplicate elimination:
      - Charlotte Gerson entries merged under the "Gerson Family" primary profile
        so cross-functional data lives on a single record (see Block 17).
  * Three-stage retrieval interface (Surface Chat / Authority / Vault card) is
    provided by the helpers at the bottom of this module.  Solis's chat pipeline
    calls `retrieve_authority(topic_or_name)` to power the "Show Me the Proof"
    interaction contract:
        Stage 1 (Surface)   : warm, supportive lifestyle suggestion (rendered
                              upstream by the LLM; no direct medical prescribing).
        Stage 2 (Authority) : Solis names the specific pioneer + core concept.
        Stage 3 (Vault Card): raw, verbatim four-field record surfaced to the user
                              as absolute proof of science and lineage.

Ingestion progress (Batch 8 · COMPLETE):
  * Blocks 1-17 fully stored verbatim across four files (vault_authorities.py,
    vault_authorities_p1.py, _p2.py, _p3.py, _p4.py).
  * Charlotte Gerson entries deduplicated: her standalone Block 17 record is
    merged into the joint "Dr. Max Gerson & Charlotte Gerson (Gerson Family)"
    entry so no source clinical language is lost.
  * Total profiles ingested = 266 unique authorities (20 raw Block-17 rows
    minus 1 Charlotte Gerson duplicate).
"""
from __future__ import annotations
import re
import unicodedata
from typing import Any, Dict, List, Optional


# ---------------------------------------------------------------------------
# Category + block registry (populated as batches land).
# ---------------------------------------------------------------------------
BLOCK_TITLES: Dict[int, str] = {
    1: "Advanced Female Endocrinology & Cycle Health",
    2: "Reproductive Health, Fertility, and Perinatal Medicine",
    3: "Cultural, Ancestral, and Peer-Reviewed Eastern/Indigenous Systems",
    4: "Cellular Longevity, Epigenetics, and Genetics",
    5: "Neuroplasticity, Neurobiology, and Nutritional Psychiatry",
    6: "Chronobiology, Circadian Biology, and Sleep Architecture",
    7: "Advanced Gastroenterology, Mucosal Biology, and the Microbiome",
    8: "Metabolic Health, Neuroendocrinology, and Nutrition Science",
    9: "Functional Medicine, Immunology, and Autoimmunity",
    10: "Preventative Cardiology and Endothelial Mechanics",
    11: "Environmental Medicine, Toxicology, and Science Policy",
    12: "Lifestyle Medicine, Behaviour Change, and Public Health",
    13: "Precision Endocrinology, Thyroidology, and Bone Metabolism",
    14: "Sports Endocrinology, Human Performance, and Bioenergetics",
    15: "Dermatological Science and the Skin-Gut-Brain Axis",
    16: "Mind-Body Medicine and Holistic Psychology",
    17: "Traditional Community Advocates & Experiential Ancestral Systems",
    18: "Specialized Pathologies & Vestibular Mechanics (Endometriosis, Adenomyosis, H. Pylori, Vertigo, Autonomic)",
    19: "Biomechanical Posture & Pelvic Integration",
    20: "Somatic Trauma & The Neuro-Visceral Emotional Axis",
    21: "Vaginal Mucosal Immunology & Micro-Ecosystems",
    22: "Cognitive AI Synthesis & Advanced Multi-Omics",
}


def _a(name: str, block: int, phil: str, mech: str, inter: str, links: str) -> Dict[str, Any]:
    """Compact builder — every Blocks 1-16 record is 'academic', Block 17 is 'traditional'."""
    return {
        "name": name,
        "category": "traditional" if block == 17 else "academic",
        "block": block,
        "block_title": BLOCK_TITLES.get(block, ""),
        "philosophy": phil,
        "mechanisms": mech,
        "interventions": inter,
        "cross_links": links,
    }


# ---------------------------------------------------------------------------
# BLOCK 1 — Advanced Female Endocrinology & Cycle Health (25 profiles)
# ---------------------------------------------------------------------------
_BLOCK_1: List[Dict[str, Any]] = [
    _a("Dr. Stacy Sims", 1,
        "\"Women are not small men.\" Exercise physiology, athletic performance, and metabolic recovery must be structurally tailored around the shifting hormonal realities of the menstrual cycle, perimenopause, and menopause, rather than relying on male-dominated clinical baselines.",
        "High-hormone phase (luteal) vs. low-hormone phase (follicular) metabolic shifts. Progesterone-driven protein catabolism, estrogen-mediated glycogen sparing, central nervous system fatigue via elevated core temperature, and down-regulation of anabolic pathways during the luteal drop.",
        "Utilizing heavy resistance training and plyometrics during the low-hormone follicular phase to maximize neuromuscular power. Shifting to steady-state cardiovascular work and introducing targeted branched-chain amino acid (BCAA) supplementation pre-workout during the luteal phase to counter progesterone-induced muscle breakdown. Adding 30-40g of high-quality protein within 30 minutes post-exercise for optimal recovery.",
        "Direct biochemical connections to Block 14 (Sports Performance and Bioenergetics) and Block 8 (Metabolic Health and Energy Balance)."),
    _a("Dr. Jolene Brighten", 1,
        "Resolving \"Post-Birth Control Syndrome\" by proactively identifying and treating the systemic endocrine, metabolic, and neurological disruptions that occur following the discontinuation of hormonal contraceptives.",
        "Hypothalamic-pituitary-ovary (HPO) axis suppression, hepatic sex hormone-binding globulin (SHBG) overproduction, intestinal dysbiosis, nutrient depletion (specifically vitamins B6, B12, folate, magnesium, and zinc), and temporary insulin resistance following synthetic hormone clearance.",
        "Implementing target hepatic clearance protocols using cruciferous vegetable extracts (DIM and Calcium D-Glucarate) to support Phase II liver detoxification. Rebuilding the gut mucosal barrier with therapeutic zinc carnosine, L-glutamine, and targeted spore-based probiotics. Supplementing with methylated B-complex vitamins to restore depleted cellular cofactors.",
        "Direct biochemical connections to Block 7 (Advanced Gastroenterology and Microbiome) and Block 9 (Functional Medicine and Autoimmunity)."),
    _a("Dr. Lara Briden", 1,
        "The menstrual cycle is a critical alternative vital sign for overall female health and longevity. Ovulation is not merely a mechanism for reproduction, but a fundamental requirements for producing the hormones needed to protect metabolic, bone, and brain health.",
        "Ovulatory health metrics, luteal phase defect pathways, hyperandrogenism driven by insulin-stimulated ovarian cell production, and inflammatory cytokine disruption of the HPO axis.",
        "Utilizing therapeutic doses of magnesium (300-400mg daily) to calm the nervous system and stabilize insulin sensitivity. Introducing Myo-inositol (2-4g daily) to improve ovarian follicular sensitivity and regulate ovulation. Eliminating standard A1 dairy and industrial seed oils to reduce systemic cellular inflammation disrupting LH/FSH balance.",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 13 (Precision Endocrinology)."),
    _a("Dr. Felice Gersh", 1,
        "Integrated gynecology anchored in circadian biology. The female reproductive system and endocrine outputs are structurally synced to the master clock of the suprachiasmatic nucleus and peripheral cellular clocks.",
        "Estrogen receptor alpha and beta distribution in peripheral tissues, circadian control of luteinizing hormone (LH) surges, melatonin-mediated ovarian follicle protection, and the inflammatory pathways of Polycystic Ovary Syndrome (PCOS).",
        "Enforcing strict sleep-wake hygiene to optimize nocturnal melatonin surges for ovarian health. Implementing early time-restricted feeding (eating a substantial breakfast and finishing meals by 6:00 PM) to align insulin sensitivity with natural circadian pathways. Utilizing targeted supplemental melatonin and morning bright-light exposure to regulate cycle timing.",
        "Direct biochemical connections to Block 6 (Chronobiology and Sleep Architecture) and Block 10 (Preventative Cardiology)."),
    _a("Dr. Louise Newson", 1,
        "Evidence-based perimenopause and menopause management centered on treating systemic hormone deficiency as a long-term cardiovascular, metabolic, and neuro-inflammatory health risk rather than an isolated aging transition.",
        "Estrogen withdrawal pathways in endothelial tissues, down-regulation of brain glucose metabolism due to loss of estradiol protection, osteoclast overactivity in bone matrices, and systemic macrophage polarization into pro-inflammatory states.",
        "Utilizing transdermal bioidentical estradiol to bypass first-pass hepatic metabolism and protect vascular endothelial integrity. Introducing oral micronized progesterone to provide neuroprotection, support deep sleep architecture, and ensure endometrial safety. Implementing resistance training to counter the accelerated sarcopenia that follows midlife estrogen drops.",
        "Direct biochemical connections to Block 4 (Cellular Longevity) and Block 5 (Neuroplasticity and Brain Health)."),
    _a("Dr. Jerilynn Prior", 1,
        "Ovulation and progesterone production are non-negotiable health requirements for long-term systemic inflammation reduction, bone density preservation, and cardiovascular health throughout a woman's reproductive life.",
        "Progesterone-mediated osteoblast differentiation (bone formation), counter-regulation of estrogen-driven cellular proliferation in breast and uterine tissue, and GABA-A receptor modulation in the central nervous system.",
        "Clinical monitoring of basal body temperature charts to verify true luteal phase duration (aiming for a stable 10-14 days). Therapeutic use of bioidentical micronized progesterone (100-300mg at bedtime) to resolve luteal phase deficiencies, lower systemic night-time cortisol, and reduce cardiovascular flushing.",
        "Direct biochemical connections to Block 5 (Neurobiology) and Block 14 (Sports Endocrinology and Performance)."),
    _a("Dr. Shefali Kalyani", 1,
        "Sex-specific differences in endocrinology dictate that insulin resistance, visceral adipose accumulation, and metabolic syndrome present differently in women, requiring distinct diagnostic and lifestyle protocols.",
        "Post-menopausal reduction of subcutaneous fat storage capability, shifting lipid accumulation into visceral depots, estrogen-loss-induced down-regulation of glucose transporter 4 (GLUT4) expression in skeletal muscle, and hepatic glucose overproduction.",
        "Prescribing specific muscle-mass retention protocols to preserve GLUT4 pathways for insulin-independent glucose disposal. Shifting dietary compositions to low-glycemic, anti-inflammatory structures immediately during the perimenopausal transition. Utilizing detailed fasting lipid subfraction tracking to monitor shifting cardiovascular risk profiles.",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 10 (Preventative Cardiology)."),
    _a("Dr. Nicole Avena", 1,
        "Prenatal, gestational, and postnatal nutrition act as primary epigenetic drivers that physically program fetal brain development, neurotransmitter receptor density, and lifelong metabolic baselines.",
        "Placental transport of glucose and fatty acids, maternal sugar-consumption-induced dopamine and opioid receptor down-regulation in the developing fetus, and neuro-inflammatory cytokine production via maternal gut dysbiosis.",
        "Structural elimination of hyper-palatable, ultra-processed foods during pregnancy to prevent down-regulation of fetal dopamine circuitry. Prescribing targeted DHA/EPA omega-3 essential fatty acid matrices (minimum 300mg DHA daily) to optimize fetal cortical and retinal development. Ensuring adequate maternal choline intake (450-550mg daily) for hippocampal development.",
        "Direct biochemical connections to Block 2 (Fertility and Perinatal Medicine) and Block 5 (Neuroplasticity and Nutritional Psychiatry)."),
    _a("Dr. Alyson McGregor", 1,
        "Clinical, emergency, and pharmaceutical medicine must be fundamentally overhauled to account for cellular sex differences, as women react differently to diagnostic criteria and pharmaceutical compounds due to distinct baseline biology.",
        "Sex-based differences in hepatic cytochrome P450 enzyme clearance rates, cardiac repolarization differences (QT interval variations), blood-brain barrier permeability fluctuations during cycle phases, and atypical presentation pathways of female myocardial infarctions.",
        "Adjusting pharmaceutical dosage timings and quantities based on the phase of the menstrual cycle or menopausal status to avoid toxicity. Utilizing female-specific diagnostic parameters (such as tracking microvascular dysfunction rather than solely looking for large obstructive coronary blockages) during cardiovascular workups.",
        "Direct biochemical connections to Block 10 (Preventative Cardiology) and Block 11 (Environmental Medicine and Toxicology)."),
    _a("Dr. Cynthia Thurlow", 1,
        "Intermittent fasting protocols cannot be applied uniformly across genders. Fasting windows must be dynamically modified to protect the sensitive female hypothalamic-pituitary-gonadal (HPG) axis and thyroid function.",
        "Kisspeptin neuron sensitivity to caloric deprivation, upregulation of reverse T3 (rT3) during prolonged stress, down-regulation of gonadotropin-releasing hormone (GnRH), and cortisol-mediated suppression of progesterone synthesis.",
        "Restricting fasting protocols strictly to the low-hormone follicular phase (days 1-10 of the cycle). Completely avoiding extended fasting windows (keeping to a conservative 12-14 hour structural break) during the one week prior to menstruation (luteal phase) to preserve the nutrients and energy needed for progesterone production. Maintaining high micronutrient and protein density during eating windows.",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 13 (Precision Endocrinology)."),
    _a("Dr. Susan Susan", 1,
        "Breast health optimization through structural lifestyle modifications, systemic environmental detoxification, and the precise optimization of protective endogenous hormone metabolites.",
        "Hepatic 2-hydroxyestrone (protective) vs. 16-alpha-hydroxyestrone (pro-proliferative) metabolic pathways, extracellular matrix health in breast tissue, lymphatic drainage pathways, and the activation of estrogen receptors via environmental xenoestrogens.",
        "Enhancing the protective 2-hydroxyestrone pathway by incorporating high-potency cruciferous inputs (glucoraphanin and I3C). Promoting structural lymphatic clearing via daily movement, dry brushing, and avoiding tight, restrictive underwire clothing. Eliminating commercial personal care products containing parabens and phthalates to reduce environmental estrogen loading.",
        "Direct biochemical connections to Block 11 (Environmental Medicine and Toxicology) and Block 9 (Functional Medicine)."),
    _a("Dr. Fatima Cody Stanford", 1,
        "Obesity is a complex, brain-centered neuroendocrine disease where the hypothalamus fundamentally alters the metabolic setpoint. Treatment requires targeting hormone-driven weight resistance patterns rather than relying on simplistic willpower or calorie calculations.",
        "Hypothalamic pro-opiomelanocortin (POMC) neuron activation, neuropeptide Y (NPY) and agouti-related peptide (AgRP) pathways, chronic leptin resistance, and sex-hormone-induced changes in fat-storage regulation.",
        "Implementing medical and nutritional strategies specifically designed to lower the hypothalamic metabolic setpoint. Using anti-inflammatory dietary architectures to reduce neuro-inflammation in the hypothalamus. Customizing weight management protocols to account for a woman's specific reproductive life stage (e.g., postpartum, post-menopausal hormone shifts).",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 5 (Neurobiology)."),
    _a("Dr. Anna Cabeca", 1,
        "Managing the major transitions of perimenopause and menopause requires pairing an alkaline-rich, low-glycemic nutritional framework with conscious stress management to balance the opposing relationship between cortisol and oxytocin.",
        "Cortisol-induced progesterone depletion (\"progesterone steal\"), oxytocin-mediated down-regulation of the sympathetic nervous system, cellular acidosis driven by metabolic stress, and its subsequent impact on insulin efficiency.",
        "Consuming high-alkaline green vegetables and mineral infusions to optimize urine pH before introducing low-carbohydrate ketogenic macronutrient ratios. Utilizing targeted botanicals like Maca to support adrenal health and stabilize DHEA levels. Prioritizing daily connection and touch practices to systematically drive oxytocin production, helping to counter the cortisol patterns that disrupt midlife sleep and metabolism.",
        "Direct biochemical connections to Block 9 (Functional Medicine) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Mindy Pelz", 1,
        "Structurally syncing intermittent fasting durations, carbohydrate profiles, and protein loads to the shifting weekly demands of estrogen and progesterone across the menstrual cycle.",
        "Estrogen's compatibility with low insulin states and cortisol output vs. progesterone's requirement for higher insulin availability (carbohydrate building blocks) and low-stress, low-cortisol conditions.",
        "Utilizing fasting windows of 13-15+ hours and low-carbohydrate ketogenic targets during days 1-12 of the cycle (when estrogen is dominant and building). Completely breaking all fasting practices on Day 13-15 (ovulation) and from Day 21 through menstruation (luteal phase), shifting food intake to clean complex carbohydrates (squashes, root vegetables) to supply the raw building blocks required for progesterone synthesis.",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 14 (Sports Endocrinology)."),
    _a("Dr. Carrie Jones", 1,
        "Precision endocrine monitoring using advanced urinary metabolite mapping. True hormonal health cannot be assessed by looking at absolute serum levels; we must track how hormones are actively broken down through metabolic pathways.",
        "Phase I and Phase II hepatic detoxification of estrogen, methylation pathways via the COMT gene, 5-alpha reductase vs. 5-beta reductase pathways in androgen processing, and salivary cortisol/cortisone rhythms across the HPA axis.",
        "Utilizing dried urine testing (DUTCH method) to accurately track estrogen clearance patterns. Introducing methylated donors (such as methylcobalamin and trimethylglycine) if the COMT pathway is sluggish, preventing the buildup of toxic 4-hydroxyestrogen metabolites. Using targeted adaptogens (like Ashwagandha or Holy Basil) to smooth out abnormal cortisol curves causing daytime fatigue and night-time waking.",
        "Direct biochemical connections to Block 9 (Functional Medicine) and Block 13 (Precision Endocrinology)."),
    _a("Dr. Stephanie Estima", 1,
        "Syncing specific heavy lifting modalities, progressive overload phases, and carbohydrate loading strategies to the distinct physiological demands and tissue recovery rates of the female hormonal cycle.",
        "High estrogen-mediated collagen synthesis and ligament laxity during ovulation, follicular muscle glycogen efficiency, and the luteal shift toward lipid oxidation and lowered anaerobic performance capacity.",
        "Scheduling intense, heavy hypertrophy lifting protocols and high-intensity interval training (HIIT) during the follicular phase when the body is highly efficient at utilizing carbohydrates for fuel. Shifting to deliberate eccentric focus, mobility work, and steady-state recovery protocols during the late luteal phase when joint laxity increases and glycogen accessibility drops.",
        "Direct biochemical connections to Block 14 (Sports Performance) and Block 5 (Neuroplasticity and Neurology)."),
    _a("Dr. Christiane Northrup", 1,
        "A foundational pioneer of the mind-body hormone connection, asserting that emotional well-being, intuition, and processing life transitions are physically mirrored in the neuroendocrine networks of the female pelvic floor and reproductive organs.",
        "Autonomic nervous system regulation of pelvic blood flow, nitric oxide release in reproductive tissues, the impact of emotional trauma on HPA-axis setpoints, and thyroid-ovarian interaction loops.",
        "Integrating somatic stress-release exercises, journal processing, and pelvic mindfulness practices into daily routines to actively lower sympathetic dominance. Using whole-food, plant-enriched nutritional frameworks to improve vascular elasticity and support natural pelvic circulatory flow. Encouraging active documentation of the cycle to identify recurring emotional and physical patterns.",
        "Direct biochemical connections to Block 16 (Mind-Body Medicine) and Block 9 (Functional Medicine)."),
    _a("Dr. Mary Claire Haver", 1,
        "Rewriting the clinical standard for menopause care by replacing outdated low-fat restrictions with targeted anti-inflammatory nutritional science to combat midlife visceral fat buildup, hot flashes, and accelerated sarcopenia.",
        "Interleukin-6 (IL-6) and Tumor Necrosis Factor-alpha (TNF-a) upregulation due to estrogen drops, down-regulation of lean muscle protein synthesis, insulin sensitivity shifts, and the disruption of vascular endothelial integrity.",
        "Structuring macronutrients to favor healthy anti-inflammatory fats (extra virgin olive oil, avocados, wild seafood) while keeping daily added sugars below 25 grams. Ensuring a minimum intake of 25-35 grams of prebiotic fiber daily to stabilize the gut-hormone axis. Incorporating systematic resistance training to preserve bone matrix minerals and maintain lean mass.",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 10 (Preventative Cardiology)."),
    _a("Dr. Anita Mitra", 1,
        "Bridging classical hospital gynaecology with practical, evidence-based lifestyle modifications to support common reproductive pathologies, pelvic screening safety, and general cervical health.",
        "Vaginal microbiome stability (Lactobacillus dominance), local immune mucosal defense systems in the cervix, endometrial tissue proliferation mechanics, and pelvic inflammatory pathways.",
        "Eliminating douches, commercial soaps, and synthetic personal care products to preserve a low, protective vaginal pH and maintain healthy Lactobacillus colonies. Consuming a diverse array of prebiotic plant fibers to support the systemic gut-mucosal immune balance that helps clear common cervical viral pathogens. Encouraging regular, precise pelvic screening protocols combined with anti-inflammatory lifestyle strategies.",
        "Direct biochemical connections to Block 7 (Advanced Gastroenterology and Microbiome) and Block 2 (Reproductive Health and Fertility)."),
    _a("Dr. Mariza Snyder", 1,
        "Protecting perimenopausal and menopausal women from hormone disruption by implementing low-tox lifestyle protocols and utilizing concentrated botanical chemistry to balance the neuroendocrine network.",
        "Xenoestrogen competitive binding at receptor sites, hepatic congestion limiting hormone clearance, olfactory pathway activation of the limbic system, and sympathetic nervous system overdrive.",
        "Systematically replacing plastic food storage containers and toxic household cleaners with glass alternative structures to eliminate daily BPA and phthalate loading. Using targeted volatile organic compounds from pure plant extracts (essential oil chemistry like lavender or clary sage) to stimulate the limbic system, lower heart rate variability, and naturally reduce immediate cortisol production.",
        "Direct biochemical connections to Block 11 (Environmental Medicine and Toxicology) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Hazel Wallace", 1,
        "Clinical medicine and diagnostic frameworks must integrate targeted exercise science and functional nutrition as foundational therapies to stabilize the menstrual cycle, prevent lifestyle diseases, and protect bone density.",
        "Hypothalamic-pituitary activation via caloric availability, glucose disposal mechanics in muscle tissue during distinct cycle phases, and the relationship between physical loading and bone mineral density retention.",
        "Ensuring total daily energy availability never drops below 30 kcal/kg of fat-free mass per day to prevent functional hypothalamic amenorrhea. Adjusting macronutrient profiles to provide sufficient complex carbohydrates on workout days to support the high metabolic demands of the follicular phase. Using resistance training as a primary clinical prescription for long-term skeleton preservation.",
        "Direct biochemical connections to Block 8 (Metabolic Health) and Block 12 (Lifestyle Medicine)."),
    _a("Dr. Brooke Kalanick", 1,
        "Naturopathic endocrinology focused on treating overlapping hormonal issues (such as simultaneous thyroid stagnation, adrenal fatigue, and PCOS) by fixing the foundational HPA-axis first.",
        "Cortisol-mediated down-regulation of the conversion of thyroxine (T4) to triiodothyronine (T3), insulin-induced elevation of free testosterone, and sympathetic nervous system depletion of progesterone.",
        "Modifying workout intensities to completely avoid overtraining syndromes that spike evening cortisol and suppress thyroid function. Implementing a individualized carbohydrate tolerance test to find the exact daily intake that supports energy without triggering insulin-driven ovarian androgen surges. Utilizing targeted botanicals like Licorice and Ashwagandha to balance unstable cortisol curves.",
        "Direct biochemical connections to Block 13 (Precision Endocrinology) and Block 9 (Functional Medicine)."),
    _a("Dr. Suzanne Gilberg-Lenz", 1,
        "Integrative gynecology that blends Western medical tools with Ayurvedic lifestyle medicine to help women navigate midlife transitions with systemic ease and optimal longevity.",
        "The autonomic nervous system's effect on hot flash severity, the relationship between metabolic health and menopausal transitions, and tissue lubrication mechanics via systemic hydration and lipid intake.",
        "Utilizing cooling pranayama (breathing exercises) and targeted nervous system regulation techniques to reduce the frequency and severity of hot flashes. Incorporating healthy, warming fats (such as ghee or sesame oil) and specific Ayurvedic herbs (like Shatavari) to manage tissue dryness and support endocrine health. Using conventional lab testing alongside holistic evaluations to customize midlife care.",
        "Direct biochemical connections to Block 3 (Cultural and Ancestral Systems) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Shawn Tassone", 1,
        "Medical informatics paired with integrative gynecology, mapping women's unique hormonal imbalances into distinct, recognizable profiles to customize medical, botanical, and lifestyle therapies.",
        "The balance between estrogen and progesterone, thyroid hormone conversion efficiency, cortisol synthesis rhythms across the HPA axis, and androgen processing pathways.",
        "Mapping specific symptom patterns and lab biomarkers into personalized hormone profiles. Utilizing targeted, bioidentical hormone replacement therapy when clinically needed, always combining it with foundational lifestyle shifts, liver clearance protocols, and stress reduction strategies to support long-term safety.",
        "Direct biochemical connections to Block 13 (Precision Endocrinology) and Block 9 (Functional Medicine)."),
    _a("Dr. Alyssa Dweck", 1,
        "Clinical gynecology focused on addressing female sexual health and dysfunction by identifying and treating underlying hormonal, vascular, and neurological imbalances across the entire lifecycle.",
        "Estrogen-dependent vaginal tissue elasticity and blood flow, nitric oxide pathways in pelvic circulation, androgen-mediated libido regulation in the brain, and neurovascular health in reproductive tissues.",
        "Using targeted, non-hormonal or localized estrogen therapies to restore tissue elasticity and vascular comfort. Supplementing with specific botanical extracts (such as panax ginseng or tribulus terrestris) to naturally support pelvic circulation and support libido. Addressing systemic endothelial health through diet and exercise to optimize pelvic vascular response.",
        "Direct biochemical connections to Block 10 (Preventative Cardiology) and Block 15 (Dermatological and Tissue Science)."),
]


# ---------------------------------------------------------------------------
# BLOCK 2 — Reproductive Health, Fertility, Perinatal Medicine (10 profiles)
# ---------------------------------------------------------------------------
_BLOCK_2: List[Dict[str, Any]] = [
    _a("Dr. Cleopatra Abdou (Kamperveen)", 2,
        "The \"Primesemester\" method — ovarian egg quality and sperm epigenetic expression are highly modifiable in the 120 days leading up to conception through targeted cellular nutrition and stress management.",
        "Primordial follicle maturation pathways, methylation of fetal DNA, mitochondrial energy production within the oocyte, and maternal cortisol suppression of embryonic implantation factors.",
        "Implementing a strict 120-day pre-conception chronobiological reset, removing microplastics and endocrine-disrupting plastics, and ensuring optimal trace mineral and antioxidant levels to prevent oxidative stress in early follicular development.",
        "Connects to Block 1 (Female Cycle Health) and Block 11 (Environmental Medicine and Toxicology)."),
    _a("Dr. Paul Turek", 2,
        "Modern male fertility is a critical indicator of systemic male longevity and metabolic stability, requiring specialized microsurgical and evidence-based lifestyle approaches to optimize sperm DNA integrity.",
        "Sperm DNA fragmentation index (DFI), testicular oxidative stress, blood-testis barrier dynamics, and the impact of systemic metabolic syndrome on spermatogenesis.",
        "Prescribing high-dose targeted antioxidant therapy (including CoQ10 and Lycopene) to systematically lower sperm DNA fragmentation scores. Implementing lifestyle interventions to lower scrotal temperature (avoiding laptops, saunas, and restrictive clothing) and treating clinical varicoceles to restore endogenous testosterone-to-estrogen balance.",
        "Connects to Block 8 (Metabolic Health) and Block 4 (Cellular Longevity)."),
    _a("Dr. Marc Sklar", 2,
        "Integrative fertility management that bridges advanced functional lab testing with classical natural reproductive medicine to optimize uterine environment and ovarian response.",
        "Pelvic blood flow dynamics, advanced endometrial receptivity analysis (ERA), ovarian reserve markers (AMH and FSH ratios), and subclinical autoimmune responses affecting implantation.",
        "Utilizing specific natural anti-inflammatory diets to normalize active immune markers in the uterine lining. Prescribing targeted botanical formulas to maximize pelvic blood flow during the follicular phase, and using high-potency CoQ10 (Ubiquinol) to support cellular energy pathways within mature follicles.",
        "Connects to Block 3 (Cultural and Ancestral Systems) and Block 9 (Functional Medicine)."),
    _a("Dr. Natalie Crawford", 2,
        "Demystifying reproductive endocrinology through evidence-based medicine, proving that early lifestyle, insulin regulation, and plant-enriched nutrition directly dictate long-term IVF success and natural fertility.",
        "Ovarian follicular steroidogenesis, the carbohydrate-insulin axis's direct stimulation of ovarian androgen production, and advanced tubal transport mechanics.",
        "Implementing a low-glycemic, plant-forward nutritional template to lower circulating fasting insulin, which directly reduces follicular androgen toxicity in PCOS patients. Restricting alcohol and smoking to completely safeguard egg quality, and timing clinical ovulation induction alongside optimal lifestyle metrics.",
        "Connects to Block 1 (Female Cycle Health) and Block 8 (Metabolic Health)."),
    _a("Dr. Lora Shahine", 2,
        "Recurrent pregnancy loss (RPL) requires a deeply empathetic, multi-system clinical investigation into genetic, anatomical, endocrine, and immunological root causes to safeguard early pregnancy.",
        "Balanced chromosomal translocations, anti-phospholipid syndrome (APS) clotting cascades, progesterone-mediated luteal phase support, and uterine septal vascularization.",
        "Screening for parental genetic karyotyping and underlying clotting factors. Administering early targeted low-dose aspirin or low-molecular-weight heparin protocols alongside natural bioidentical micronized progesterone immediately following verified ovulation to sustain early uterine vascular integrity.",
        "Connects to Block 9 (Functional Medicine and Immunology) and Block 1 (Female Cycle Health)."),
    _a("Dr. Aimée Eyvazzadeh", 2,
        "The \"Egg Whisperer\" methodology — proactive, early assessment of individual fertility metrics (the \"TUSHY\" method: Tubes, Uterus, Sperm, Hormones, Your genetic profile) to empower women before entering advanced age brackets.",
        "Age-related oocyte aneuploidy rates, Anti-Müllerian Hormone (AMH) decline kinetics, and antral follicle count (AFC) alignment with biological vs. chronological aging.",
        "Implementing early AMH and genetic screens to map out a clear timeline for freezing eggs or embryos. Recommending high-dose CoQ10, NAD+ precursors, and PQQ to slow down cellular mitochondrial decline in the ovaries, and organizing personalized lifestyle timelines.",
        "Connects to Block 4 (Cellular Longevity and Genetics) and Block 13 (Precision Endocrinology)."),
    _a("Dr. Shuva De Frias", 2,
        "Comprehensive perinatal medicine that treats maternal mental, physical, and nutritional stability as a singular continuum directly shaping long-term postpartum recovery and infant development.",
        "Maternal-fetal nutrient transfer, HPA-axis shifts during immediate third-trimester-to-postpartum transition, and systemic inflammatory cytokines in pelvic floor tissue healing.",
        "Implementing deep postpartum recovery templates emphasizing nutrient-dense, easily digestible foods rich in collagen and amino acids (glycine, proline). Structuring targeted iron and fat-soluble vitamin restoration protocols to counteract blood loss and support early lactation.",
        "Connects to Block 12 (Lifestyle Medicine) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Stephanie Beall", 2,
        "Tailoring highly specialized, gentle stimulation IVF protocols for women presenting with severe Diminished Ovarian Reserve (DOR) to capture quality over quantity.",
        "Ovarian tissue sensitivity to exogenous gonadotropins, premature luteinization pathways, and follicle-stimulating hormone (FSH) receptor expression.",
        "Implementing low-dose mini-IVF stimulation tracks to prevent receptor burnout. Utilizing adjuvant growth hormone therapies or DHEA supplementation under strict lab control to enhance the ovarian microenvironment and increase follicular recruitment rates.",
        "Connects to Block 1 (Female Cycle Health) and Block 13 (Precision Endocrinology)."),
    _a("Dr. Thomas Price", 2,
        "Advanced reproductive surgery and endocrinology must work in tandem to resolve structural pelvic barriers while maintaining the delicate systemic hormonal balance required for successful implantation.",
        "Endometriotic lesion proliferation, pelvic adhesion formation, endometrial receptive matrices, and hyperprolactinemia pathways disrupting GnRH.",
        "Utilizing advanced, minimally invasive microsurgery to excise pelvic endometriosis while protecting surrounding ovarian tissue. Implementing post-operative endocrine suppression protocols combined with natural anti-inflammatory diets to systematically halt the recurrence of pelvic scar tissue.",
        "Connects to Block 1 (Female Cycle Health) and Block 9 (Functional Medicine)."),
    _a("Dr. Kristin Bendikson", 2,
        "Education regarding reproductive aging and the early optimization of assisted reproductive technologies to maximize positive outcomes for patients facing advanced maternal age.",
        "Spindle formation defects in aging oocytes, mitochondrial DNA mutations, and endometrial thinning driven by vascular senescence.",
        "Administering targeted mitochondrial cofactors to support chromosomal spindle alignment during meiosis. Utilizing customized transdermal estrogen protocols to build up thin endometrial linings, and timing blastocyst transfers using pre-implantation genetic testing (PGT-A) parameters.",
        "Connects to Block 4 (Cellular Longevity) and Block 14 (Sports Endocrinology and Bioenergetics)."),
]


# ---------------------------------------------------------------------------
# BLOCK 3 — Cultural, Ancestral, Eastern/Indigenous Systems (24 profiles)
# ---------------------------------------------------------------------------
_BLOCK_3: List[Dict[str, Any]] = [
    _a("Dr. Llaila Afrika", 3,
        "Ancestral African holistic health and nutrition; validating how traditional, unaltered, non-hybridized foods and specific herbal formulations match the unique genetic and physiological baseline requirements of historical communities.",
        "Melanin-biochemical interactions, cellular mineral assimilation, systemic lymphatic congestion driven by hyper-processed modern diets, and mucosal membrane protection.",
        "Eliminating synthetic chemicals, bleached flours, and hybrid sugars from the diet. Implementing traditional whole-food nutrition featuring indigenous African grains, heavy root vegetables, and complex bitter herbs to cleanse the lymphatic channels and support baseline endocrine function.",
        "Connects to Block 8 (Metabolic Health and Nutrition) and Block 11 (Environmental Toxicology)."),
    _a("Dr. Vasant Lad", 3,
        "Classical Ayurvedic medicine, analyzing the dynamic state of human health through the balancing of individual constitutional biology (Doshas: Vata, Pitta, Kapha) and syncing life with natural cosmic and seasonal cycles.",
        "Agni (metabolic fire and digestive capacity), Ama (toxic metabolic accumulation disrupting tissue cellular structures), and Artava Dhatu (the female reproductive tissue network).",
        "Prescribing constitutional warm, easily assimilable foods (like Kitchari) alongside specific Ayurvedic herbs (Shatavari for the female reproductive tract, Ashwagandha for nervous system stability). Utilizing traditional sensory therapies (oil pulling, warm sesame oil self-massage) to calm the nervous system and clear cellular toxicity.",
        "Connects to Block 7 (Advanced Gastroenterology) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Sally Moorcroft", 3,
        "Integrating classical medical training with peer-reviewed medical phytotherapy and functional medicine to resolve complex gynecological and gut disorders.",
        "The gut-hormone axis, hepatic clearance of circulating inflammatory molecules, and botanical modulation of pelvic blood flow and uterine smooth muscle spasms.",
        "Prescribing clinical-grade herbal tinctures (such as Vitex Agnus-Castus and Cramp Bark) alongside targeted dietary alterations. Utilizing personalized gut repair protocols to improve the clearance of spent estrogen and reduce pelvic inflammatory pathways.",
        "Connects to Block 1 (Female Cycle Health) and Block 7 (Advanced Gastroenterology)."),
    _a("Dr. Sarika Arora", 3,
        "Merging modern functional medicine with traditional holistic healing systems to restore HPA-axis health and manage complex hormonal transitions without early reliance on synthetic pharmaceuticals.",
        "Cortisol-DHEA balance, bioidentical progesterone support, and the down-regulation of stress-induced sympathetic nervous system cascades.",
        "Implementing personalized stress-mitigation protocols alongside targeted whole-food nutrition. Using bioidentical progesterone therapies when necessary, paired with traditional adaptogenic herbs to naturally support the adrenal glands and restore standard ovulatory cycles.",
        "Connects to Block 1 (Female Cycle Health) and Block 13 (Precision Endocrinology)."),
    _a("Dr. Tieraona Low Dog", 3,
        "Blending the deep wisdom of Native American herbalism and traditional botanical practices with modern, peer-reviewed clinical safety data to deliver effective integrative care for women's lifecycle phases.",
        "Hepatic Phase I/II enzyme interactions with botanical compounds, central nervous system calming via GABA-ergic herbs, and immunomodulatory pathways of plant polysaccharides.",
        "Implementing evidence-based botanical protocols using Black Cohosh or Chasteberry for cycle and menopausal symptoms, ensuring no negative drug-herb interactions occur. Utilizing traditional botanical teas and extracts to gently regulate sleep architecture and manage chronic low-grade stress pathways.",
        "Connects to Block 1 (Female Cycle Health) and Block 9 (Functional Medicine and Immunology)."),
    _a("Dr. Tasneem Bhatia", 3,
        "East-West multi-system medicine, integrating the diagnostic precision of Western blood work and functional testing with the constitutional frameworks of Ayurveda and Traditional Chinese Medicine.",
        "Comprehensive lab tracking (complete thyroid, nutrients, gut mapping) linked to Eastern energy channel balances, hepatic detoxification capability, and systemic gut microbiome health.",
        "Personalizing nutrition templates based on a patient's metabolic profile and Ayurvedic dosha. Utilizing acupuncture meridian logic alongside functional supplements (like methylated folate or specific digestive enzymes) to resolve chronic gut dysbiosis and reverse unexplained fatigue loops.",
        "Connects to Block 7 (Advanced Gastroenterology) and Block 9 (Functional Medicine)."),
    _a("Dr. Angela Wu", 3,
        "Optimizing female fertility and reproductive cellular health using Traditional Chinese Medicine, centering on pulse diagnosis, meridian therapy, and maximizing vital energy flow to the pelvic organs.",
        "Pelvic artery blood flow index, endometrial thickness regulation via qi and blood movement, and the reduction of sympathetic-driven uterine arterial spasms.",
        "Utilizing precise acupuncture protocols to selectively increase blood flow to the uterine arteries during the follicular phase. Prescribing targeted traditional Chinese warming herbal formulas, and enforcing structural lifestyle habits that protect the body from internal dampness and cold stress.",
        "Connects to Block 2 (Reproductive Health and Fertility) and Block 15 (Dermatological and Tissue Science)."),
    _a("Dr. Claudia Welch", 3,
        "Hormonal balance achieved by understanding how modern biochemical stress pathways (cortisol, adrenaline) directly impact and deplete Eastern energetic matrices (Yin, Yang, Prana).",
        "The HPA and HPG axes interaction loop, stress-induced autonomic dysregulation, liver qi stagnation affecting estrogen clearance, and thyroid hormone preservation.",
        "Restructuring the daily schedule to prioritize yin-building activities (rest, quiet, steady pacing) over yang-dominant stress patterns. Implementing gentle, whole-food dietary parameters that support liver function and avoid overloading the nervous system with caffeine and refined sugars.",
        "Connects to Block 1 (Female Cycle Health) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Geetha Venkatesh", 3,
        "Clinical Ayurvedic gynecology (Prasuti Tantra), validating classical holistic postpartum recovery systems and cyclical pain management strategies through modern research.",
        "Pelvic tissue tone restoration, lactation biochemistries, and vata-dusha regulation within the lower abdominal cavity post-birth.",
        "Prescribing specific herbal formulations (like Dashamula) to manage postpartum inflammation and tone pelvic matrices. Utilizing traditional herbal steam therapies and customized internal warm oil setups to calm the nervous system and help the uterus return to baseline size.",
        "Connects to Block 2 (Reproductive Health and Fertility) and Block 3 (Cultural Systems)."),
    _a("Dr. Pratima Raichur", 3,
        "Ayurvedic botanical chemistry applied to skin and cellular aging, identifying chronic internal inflammation, gut stagnation, and hormonal shifts as the root causes of all outer tissue changes.",
        "Sebaceous gland inflammation via excess blood toxins (Rakta), collagen matrix degradation driven by elevated stress hormones, and the gut-skin axis.",
        "Utilizing clinical-grade, pure botanical oil extracts containing neem, turmeric, and sandalwood to regulate topical inflammation. Implementing specific internal detoxification diets to clear the intestinal lining, which directly reduces toxic load formatting on the facial skin matrix.",
        "Connects to Block 15 (Dermatological Science) and Block 7 (Advanced Gastroenterology)."),
    _a("Dr. Helen Nuñez", 3,
        "Preserving and utilizing Mesoamerican traditional medicine (Curanderismo), applying specialized external non-invasive manual manipulation and thermal botanical therapies to optimize pelvic circulation.",
        "Uterine alignment and positioning, pelvic blood congestion relief, lymphatic clearance in the lower pelvic bowl, and autonomic relaxation responses.",
        "Utilizing traditional Mesoamerican abdominal massage techniques to resolve pelvic congestion and support optimal uterine alignment. Administering targeted thermal herbal hip baths (using specific warming herbs like calendula and rosemary) to improve local capillary circulation and ease cycle irregularity.",
        "Connects to Block 1 (Female Cycle Health) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Karen Coffee", 3,
        "Ethnopharmacology and global reproductive botany, investigating how isolated native plants from traditional Pacific and African communities interact with the human neuroendocrine network.",
        "Phytoestrogen receptor binding profiles, hypothalamic feedback loops, and natural alkaloid regulation of smooth muscle tissue.",
        "Extracting and utilizing validated botanical matrices to support lifecycle transitions. Using standardized traditional plant preparations to safely modulate hormonal signaling pathways, ensuring complete identity and dose consistency.",
        "Connects to Block 11 (Environmental Toxicology) and Block 1 (Female Cycle Health)."),
    _a("Dr. Chiti Parikh", 3,
        "Co-founding elite hospital integrative health systems to translate ancient mind-body chronobiology, traditional meditation, and holistic breathing into verifiable vagus nerve and neuroendocrine data.",
        "Vagal nerve stimulation index, sympathetic suppression, downregulation of salivary cortisol levels, and the stabilization of inflammatory interleukins via somatic regulation.",
        "Prescribing structured, clinically validated pranayama and mindfulness sequences to immediately lower a patient's acute stress response. Interlocking these mind-body habits with conventional internal medicine diagnostics to track reductions in inflammatory biomarkers over time.",
        "Connects to Block 6 (Chronobiology) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Gail Harrison", 3,
        "Nutritional anthropology and community epidemiology, documenting how historical dietary shifts and the loss of ancestral food preparation methods directly cause metabolic decline and poor maternal outcomes in developing communities.",
        "Epigenetic adaptions to traditional diets, micronutrient bioavailability from ancestral food processing techniques (like nixtamalization), and transgenerational metabolic programming.",
        "Restoring traditional food sourcing and processing strategies within community health structures. Eliminating processed Western food inputs to reverse rising community diabetes rates, and utilizing ancestral food maps to maximize maternal nutrient density.",
        "Connects to Block 8 (Metabolic Health and Nutrition) and Block 12 (Lifestyle Medicine)."),
    _a("Dr. Lowella Caluza", 3,
        "Standardizing traditional Southeast Asian neuromuscular and massage modalities (Hilot) to integrate them into modern medical models for postpartum stress recovery and metabolic rebalancing.",
        "Neurovascular decompression, parasympathetic nervous system activation, local lymphatic clearance, and systemic oxytocin release.",
        "Implementing structured postpartum massage protocols utilizing traditional warm banana leaf scanning and herbal oil friction to reduce muscular tension and lower cortisol. Using these manual modalities to assist tissue realignment and ease systemic lymphatic stagnation after childbirth.",
        "Connects to Block 2 (Reproductive Health and Fertility) and Block 15 (Dermatological and Tissue Science)."),
    _a("Dr. Lixin Huang", 3,
        "Standardizing traditional Chinese medical education and herbal formulations globally to ensure ironclad clinical trial safety, quality control, and consistency in treating chronic endocrine conditions.",
        "Heavy metal validation testing in plant matrices, standardized extraction ratios of active compounds, and the pharmacological safety profiles of complex herbal formulas.",
        "Implementing strict laboratory verification and quality control frameworks for all incoming botanical raw materials. Creating standardized, clinical-grade TCM formulas for widespread medical integration, helping to treat chronic female conditions like endometriosis and adenomyosis with zero contamination risk.",
        "Connects to Block 11 (Environmental Toxicology) and Block 1 (Female Cycle Health)."),
    _a("Dr. Sally El-Sadek", 3,
        "Middle Eastern ethnobotanical research, investigating the specific molecular mechanisms of historical North African and Desert plant therapies used to regulate metabolic pathways and menstrual flow.",
        "Insulin-sensitizing pathways of traditional seeds, anti-inflammatory actions of desert resins, and liver enzyme modulation for hormone clearance.",
        "Utilizing precise, evidence-backed extracts of black seed oil (Nigella sativa) and specific regional botanicals to support insulin sensitivity and stabilize erratic cycles in metabolic syndrome patients.",
        "Connects to Block 8 (Metabolic Health) and Block 1 (Female Cycle Health)."),
    _a("Dr. Gladys McGarey", 3,
        "Widely recognized as a co-founder of the American Holistic Medical Association; her foundational work integrates natural, lifestyle-based birthing and cyclical mind-body alignment into conventional clinical practice.",
        "Structural autonomic regulation during natural labor, the innate self-healing mechanics of living tissues, and the physiological impact of connection on birth outcomes.",
        "Restructuring the birthing environment to minimize unnecessary medical stress triggers, maximizing the mother's natural oxytocin output. Utilizing gentle, lifestyle-first primary care protocols that respect the natural intelligence of the human healing response.",
        "Connects to Block 2 (Reproductive Health and Fertility) and Block 16 (Mind-Body Medicine)."),
    _a("Dr. Beverley Chalmers", 3,
        "Comprehensive perinatal research and nutritional anthropology, documenting the profound impact that diverse cultural environments and traditional childbirth practices have on global maternal health outcomes.",
        "Psychological and physiological health links in distinct birth environments, maternal stress impacts on early lactation, and transgenerational health transmission.",
        "Adapting clinical maternal environments to incorporate supportive, culturally relevant ancestral birth models, which lowers delivery intervention rates and optimizes early maternal-infant bonding metrics.",
        "Connects to Block 2 (Reproductive Health and Perinatal Medicine) and Block 12 (Lifestyle Medicine)."),
    _a("Dr. Sarita Shrestha", 3,
        "Classical Ayurvedic gynecology (Stri Roga) modernized; bridging classical South Asian herbal medicines for deep reproductive and menstrual disorders with advanced modern gynecological diagnostics.",
        "Ovarian follicular health, endometrial lining regeneration using tissue-targeted rasayanas, and the regulation of lower abdominal nervous system pathways (Apana Vayu).",
        "Utilizing detailed blood tests and pelvic ultrasound metrics alongside traditional pulse reads to monitor treatment progress. Prescribing customized Ayurvedic herbal formulas to treat ovarian cysts, regulate bleeding, and manage chronic pelvic inflammation safely.",
        "Connects to Block 1 (Female Cycle Health) and Block 13 (Precision Endocrinology)."),
    _a("Sally Fallon Morell", 3,
        "Ancestral nutrition and the complete restoration of traditional fats, pasture-raised animal proteins, and historical food preparation methods (like fermentation and soaking) to counter modern degenerative diseases.",
        "Fat-soluble vitamin synergy (Vitamins A, D, and K2 active interactions), phytic acid breakdown in grains through fermentation, and cellular membrane stability via saturated fat intake.",
        "Incorporating traditional nutrient-dense fats (butter, tallow, lard from pasture-raised sources) into daily nutrition. Implementing strict soaking and slow-fermentation techniques for all grains, seeds, and legumes to deactivate digestive inhibitors, and prioritizing traditional homemade bone broths to support gut-mucosal matrixes.",
        "Connects to Block 7 (Advanced Gastroenterology) and Block 8 (Nutrition Science)."),
    _a("Dr. Weston A. Price", 3,
        "Dental health and facial architecture are structural reflections of full-body nutrition. Isolated indigenous populations consuming non-industrialized, nutrient-dense diets display perfect dental arches and complete immunity to chronic disease.",
        "Activator X (Vitamin K2) regulation of calcium deposition, bone matrix mineralization, and dental pulp immunity driven by fat-soluble vitamin concentrations.",
        "Structurally eliminating all refined sugars, white flours, and industrial vegetable oils from the diet. Maximizing foods containing exceptionally high concentrations of fat-soluble vitamins (organ meats, wild fish eggs, and high-vitamin grass-fed butter) to preserve the dental arch and protect systemic bone matrices.",
        "Connects to Block 16 (Biological Dentistry) and Block 8 (Nutrition Science)."),
    _a("Dr. Royal Lee", 3,
        "Whole-food concentrates carry an intricate, naturally occurring trace mineral and enzyme matrix that cannot be replicated by isolated synthetic USP vitamins, which act as pharmacological drugs rather than true cellular replacement nutrients.",
        "Organic mineral-vitamin functional complexes, cellular enzyme reactivation, and glandular tissue nutrition via cold-vacuum food processing.",
        "Utilizing dense whole-food concentrates (such as dehydrated organic organ concentrates, wheat germ, and raw juice extracts) rather than synthetic multi-vitamins to resolve deep nutritional deficiencies, ensuring all trace cofactors are present for optimal cellular uptake.",
        "Connects to Block 8 (Nutritional Biochemistry) and Block 13 (Precision Endocrinology)."),
    _a("Dr. David Jacka", 3,
        "Traditional whole foods and targeted nutrient extraction, evaluating the exact biochemical mechanics of how historically prepared food matrices optimize immune cell pathways and cellular respiration.",
        "Phytochemical bioavailability, extraction efficiency via traditional slow-cooking methods, and systemic anti-inflammatory actions of traditional spice combinations.",
        "Utilizing low-temperature, extended-extraction slow cooking techniques to maximize the nutrient density and assimilation of minerals from bone and plant matrices. Incorporating traditional synergistic spices (like black pepper with turmeric) to maximize cellular absorption.",
        "Connects to Block 8 (Nutrition Science) and Block 9 (Functional Medicine)."),
]


# Blocks 4-6 continue in a companion file to preserve the module's readability
# and keep this file under the interpreter's soft-limit for single-module
# constants.  The orchestrator below stitches them all together at import time.
from vault_authorities_p1 import _BLOCK_4, _BLOCK_5, _BLOCK_6  # noqa: E402
from vault_authorities_p2 import _BLOCK_7, _BLOCK_8, _BLOCK_9  # noqa: E402
from vault_authorities_p3 import _BLOCK_10, _BLOCK_11, _BLOCK_12, _BLOCK_13  # noqa: E402
from vault_authorities_p4 import _BLOCK_14, _BLOCK_15, _BLOCK_16, _BLOCK_17  # noqa: E402
from vault_authorities_p5 import _BLOCK_18_P5  # noqa: E402  Block 18 Parts 1+2 (Endo + Adeno)
from vault_authorities_p6 import _BLOCK_18_P6  # noqa: E402  Block 18 Parts 3+4+5 (H. Pylori + Vertigo + Tachy)
from vault_authorities_p7 import _BLOCK_19    # noqa: E402  Block 19 (Biomech · 36)
from vault_authorities_p8 import _BLOCK_20    # noqa: E402  Block 20 (Somatic · 36)
from vault_authorities_p9 import _BLOCK_21    # noqa: E402  Block 21 (Mucosa  · 36)
from vault_authorities_p10 import _BLOCK_22   # noqa: E402  Block 22 (Elite  · 10)


# ---------------------------------------------------------------------------
# Master registry (Batch 9 · Complete — Blocks 1-22 ingested verbatim).
# Block 18 spans two files (p5 + p6) so its 125 profiles can be audited by
# sub-pathology without any single file becoming unwieldy.  Blocks 19-22
# are the FINAL DEPLOYMENT DIRECTIVE expansion (118 new profiles).
# ---------------------------------------------------------------------------
VAULT_AUTHORITIES: List[Dict[str, Any]] = (
    _BLOCK_1 + _BLOCK_2 + _BLOCK_3 + _BLOCK_4 + _BLOCK_5 + _BLOCK_6
    + _BLOCK_7 + _BLOCK_8 + _BLOCK_9 + _BLOCK_10 + _BLOCK_11 + _BLOCK_12
    + _BLOCK_13 + _BLOCK_14 + _BLOCK_15 + _BLOCK_16 + _BLOCK_17
    + _BLOCK_18_P5 + _BLOCK_18_P6
    + _BLOCK_19 + _BLOCK_20 + _BLOCK_21 + _BLOCK_22
)

# Untraceable profiles (no indexed paper, published book or documented record
# for the named person — see vault_purge.json / vault_citation_report.md) are
# removed from the served registry.
def _load_purged() -> set:
    import json as _json
    import os as _os
    p = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "vault_purge.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return set(_json.load(fh))
    except (OSError, ValueError):
        return set()


def _load_imported() -> List[Dict[str, Any]]:
    """Profiles added by scripts/import_vault_batch.py (already 3-point verified)."""
    import json as _json
    import os as _os
    p = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "vault_authorities_imported.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return _json.load(fh)
    except (OSError, ValueError):
        return []


VAULT_AUTHORITIES = VAULT_AUTHORITIES + _load_imported()


def _load_pending() -> set:
    """Profiles still awaiting a verified source (vault_citation_audit.json).
    Owner decision: hide them until verified; they reappear automatically once
    their source is moved into vault_citations.json."""
    import json as _json
    import os as _os
    p = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "vault_citation_audit.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return set(_json.load(fh))
    except (OSError, ValueError):
        return set()


PURGED_AUTHORITIES = _load_purged()
HIDDEN_PENDING = _load_pending()
VAULT_AUTHORITIES_RAW = VAULT_AUTHORITIES  # as ingested, before the purge (audit/tests)
VAULT_AUTHORITIES = [a for a in VAULT_AUTHORITIES
                     if a["name"] not in PURGED_AUTHORITIES and a["name"] not in HIDDEN_PENDING]


# ---------------------------------------------------------------------------
# Three-stage retrieval interface — helpers consumed by the RAG pipeline.
# ---------------------------------------------------------------------------
def all_authorities() -> List[Dict[str, Any]]:
    """Return the full ingested registry (both categories, all blocks)."""
    return list(VAULT_AUTHORITIES)


def authorities_by_category(category: str) -> List[Dict[str, Any]]:
    """category ∈ {'academic', 'traditional'}."""
    return [a for a in VAULT_AUTHORITIES if a["category"] == category]


def authorities_by_block(block_number: int) -> List[Dict[str, Any]]:
    return [a for a in VAULT_AUTHORITIES if a["block"] == block_number]


# Longest-first and anchored both sides -- see the matching note in
# HealthProfessionalsSection.tsx. These two must stay identical: the client
# filters the loaded page and the server filters everything else, so a
# divergence shows up as results that appear and vanish while scrolling.
_TITLE_RE = re.compile(r"\b(professor|prof|mrs|dr|mr|ms)\b\.?\s*")


def _name_tokens(value: str) -> List[str]:
    """Lowercase word tokens with accents folded and punctuation removed.

    Accents are folded FIRST: twelve records carry them (Aimee, Nunez, Mate,
    Meniere) and nobody types an accent, so without folding the punctuation
    strip turned "Meniere" into "m ni re" and the name became unreachable.
    Apostrophes are deleted rather than spaced so "D'Agostino" reads as
    "dagostino"; everything else becomes a space, which keeps hyphenated names
    reachable as separate tokens.
    """
    v = unicodedata.normalize("NFD", value or "")
    v = "".join(c for c in v if not unicodedata.combining(c)).lower()
    v = _TITLE_RE.sub(" ", v)
    v = re.sub(r"['\u2019]", "", v)
    v = re.sub(r"[^a-z0-9\s]", " ", v)
    return [t for t in v.split() if t]


def find_authority(query: str) -> Optional[Dict[str, Any]]:
    """
    Stage 2 lookup — resolve a query to a single authority by exact or
    substring name match.  Case-insensitive, drops the "Dr." prefix
    automatically so callers can pass either "Stacy Sims" or "Dr. Stacy Sims".
    """
    if not query:
        return None
    # `.replace("dr.", "")` only stripped the title when the caller typed the
    # dot, and substring matching needed the query to sit contiguously inside
    # the stored name. Both assumptions broke the most natural lookup there is:
    # every record reads "Dr. Andrew Huberman", so "dr huberman" matched
    # nothing -- no dot, and the first name sits between the two tokens.
    # Tokens make order and punctuation irrelevant.
    # Drop single characters from what the CALLER typed -- one letter is a
    # substring of almost every name, so "[a-z]+" tokenised to a/z and resolved
    # to a real doctor. The stored names keep theirs: 33 records carry a middle
    # initial or an "(H. Pylori)" tag, and "weston a price" still matches on
    # "weston" and "price".
    q_tokens = [t for t in _name_tokens(query) if len(t) > 1]
    if not q_tokens:
        return None
    for a in VAULT_AUTHORITIES:
        n_tokens = _name_tokens(a["name"])
        if all(any(t in nt for nt in n_tokens) for t in q_tokens):
            return a
    return None


def authorities_by_topic(topic_keywords: List[str]) -> List[Dict[str, Any]]:
    """
    Stage 2 broad-topic retrieval — matches any keyword across all four
    verbatim fields.  The caller ranks + trims the result set upstream.
    """
    hits: List[Dict[str, Any]] = []
    kws = [k.lower().strip() for k in topic_keywords if k and k.strip()]
    if not kws:
        return hits
    for a in VAULT_AUTHORITIES:
        blob = " ".join([a["philosophy"], a["mechanisms"], a["interventions"], a["cross_links"]]).lower()
        if any(k in blob for k in kws):
            hits.append(a)
    return hits


def vault_card(name_or_authority) -> Dict[str, Any]:
    """
    Stage 3 renderer — return the exact, verbatim four-field record used
    to power the 'View the Vault' data card on the client.  Accepts either
    a raw name string or a resolved authority dict so callers can pipe
    `find_authority()` output straight through.
    """
    a = name_or_authority if isinstance(name_or_authority, dict) else find_authority(name_or_authority)
    if not a:
        return {}
    return {
        "name": a["name"],
        "category": a["category"],
        "block": a["block"],
        "block_title": a["block_title"],
        "fields": {
            "Core Clinical/Traditional Philosophy": a["philosophy"],
            "Key Mechanisms & Pathways": a["mechanisms"],
            "Studied Interventions": a["interventions"],
            "Cross-Functional Links": a["cross_links"],
        },
    }


def ingestion_summary() -> Dict[str, Any]:
    """Diagnostic — how much of the Vault has been ingested so far."""
    by_block: Dict[int, int] = {}
    for a in VAULT_AUTHORITIES:
        by_block[a["block"]] = by_block.get(a["block"], 0) + 1
    return {
        "total": len(VAULT_AUTHORITIES),
        "academic": len(authorities_by_category("academic")),
        "traditional": len(authorities_by_category("traditional")),
        "by_block": dict(sorted(by_block.items())),
    }


# ---------------------------------------------------------------------------
# Search index + ranking.
#
# The client used to hold all 510 rows and filter them on every keystroke,
# rebuilding a joined lowercase blob per row each time -- roughly 470 KB of
# throwaway strings per press. The registry is static, so that blob is built
# once here, and the search runs server-side so a paginated client still
# searches the WHOLE registry rather than the page it happens to be holding.
#
# Ranking mirrors the client exactly: 0 = name matches and starts with the
# query, 1 = name matches, 2 = some other field matches. Ties keep registry
# order, which is what makes paging stable -- an unstable sort would let a row
# show up on two pages, or on neither.
# ---------------------------------------------------------------------------

_SEARCH_FIELDS = ("block_title", "philosophy", "mechanisms", "interventions", "cross_links")

_SEARCH_INDEX = None


def _search_index():
    """(block, name) -> (normalised name, lowercased prose haystack)."""
    global _SEARCH_INDEX
    if _SEARCH_INDEX is None:
        idx = {}
        for a in VAULT_AUTHORITIES:
            hay = " ".join(str(a.get(f) or "") for f in _SEARCH_FIELDS).lower()
            idx[(a.get("block"), a.get("name"))] = (
                " ".join(_name_tokens(a.get("name") or "")),
                hay,
            )
        _SEARCH_INDEX = idx
    return _SEARCH_INDEX


def search_authorities(rows, query: str) -> List[Dict[str, Any]]:
    """Rank `rows` against `query` across all six fields; drop non-matches.

    `rows` is whatever the caller already narrowed to (a category, a block, or
    the tier-permitted subset), so gating stays the caller's job and this can
    never widen it. An empty query returns the rows untouched, in registry
    order.
    """
    q_raw = (query or "").strip().lower()
    if not q_raw:
        return list(rows)

    q_norm = " ".join(_name_tokens(q_raw))
    q_tokens = [t for t in q_norm.split() if len(t) > 1]
    from vault_synonyms import has_synonyms, synonym_score
    raw_tokens = [t for t in q_raw.split() if len(t) > 1]
    use_syn = has_synonyms(raw_tokens)
    # Prose matches start at a word boundary: "period" must not match inside
    # "photoperiodic", and "egg" not inside "reggae".
    literal = re.compile(rf"\b{re.escape(q_raw)}")
    idx = _search_index()

    scored = []
    for pos, a in enumerate(rows):
        entry = idx.get((a.get("block"), a.get("name")))
        if entry is None:
            name = " ".join(_name_tokens(a.get("name") or ""))
            hay = " ".join(str(a.get(f) or "") for f in _SEARCH_FIELDS).lower()
            entry = (name, hay)
        name, hay = entry
        weight = 0
        if q_tokens and all(t in name for t in q_tokens):
            rank = 0 if name.startswith(q_norm) else 1
        elif use_syn:
            # Layperson term: whole-word hit or clinical synonyms, ranked by
            # how close and how many (a uterine specialist before "pelvic").
            weight = synonym_score(hay, raw_tokens)
            if not weight:
                continue
            rank = 2
        elif literal.search(hay):
            rank = 2
        else:
            continue
        # `pos` is the tiebreaker, so equal-rank rows keep registry order and
        # page boundaries stay put between requests.
        scored.append((rank, -weight, pos, a))

    scored.sort(key=lambda x: (x[0], x[1], x[2]))
    return [a for *_, a in scored]
