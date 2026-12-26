"""Solis Information Vault — peer-reviewed article corpus.

Each article carries category, summary, body, and tags used for the
deterministic citation matcher that powers in-app deep links.
"""
from __future__ import annotations

import re
from typing import List, Dict, Set, Optional

VAULT_VERSION = "2026.07.01.5"  # 4-phase profile cards, no WHAT NOW

CATEGORIES = [
    "Chronobiology & Lunar Science",
    "Circadian / Light Mechanics",
    "Endocrine Optimization",
    "Pathological Counterbalances",
    "Neurochemical & Mood Baselines",
    "Metabolic Recovery & Satiety",
    "Cellular Inflammation & Pain Mitigation",
    "Endocrine Optimization & Liver Clearance",
    "Orthomolecular Medicine · Doctor Yourself",
    # Sprint 7 — Vault Master Directive (Unified Biometric & Holistic Layer)
    "Plant-Based Endocrine Calibration",
    "Alkaline Cellular Cleansing",
    "Botanical Micro-Circulation",
    "Gastrointestinal · Endocrine Interferences",
    "Normal Endocrine Cascades",
]

# ---------------------------------------------------------------------------
# Phase 14d-Final Master Directive — Doctor Yourself orthomolecular archive.
# Each entry below is a Vault-Verified article carrying the full three-part
# scientific citation chain (exact reference, tappable URL, raw extract).
# Surface label: "Doctor Yourself Database (Andrew W. Saul, PhD)".
# ---------------------------------------------------------------------------
DOCTOR_YOURSELF_ARTICLES: List[Dict] = [
    {
        "id": "ortho-saul-01",
        "category": "Orthomolecular Medicine · Doctor Yourself",
        "title": "High-dose vitamin C and viral load reduction",
        "summary": "Saul / Cathcart's bowel-tolerance protocol for ascorbic acid in acute viral states.",
        "body": (
            "Cathcart's titration-to-tolerance method establishes that ascorbic acid intake is "
            "individually variable, scaling with the severity of acute viral illness. The orthomolecular "
            "literature documents a defined protocol where dosing rises until bowel tolerance, then "
            "stabilises at 75% of that ceiling. Solis surfaces this strictly for educational research — "
            "never as a personal protocol."
        ),
        "tags": ["vitamin c", "ascorbic acid", "viral", "saul", "cathcart", "orthomolecular"],
        "vault_verified": True,
        "source_label": "Doctor Yourself Database (Andrew W. Saul, PhD)",
        "citation": "Cathcart RF III. Vitamin C, titration to bowel tolerance, anascorbemia, and acute induced scurvy. Medical Hypotheses. 1981;7(11):1359-1376.",
        "citation_url": "https://doctoryourself.com/titration.html",
        "raw_extract": (
            "Cathcart documented over 25,000 patient titrations. Bowel tolerance scales with disease "
            "severity: mild colds 30-60 g/day, severe viral infections 200+ g/day. The titration window "
            "self-terminates at gastrointestinal threshold. Andrew Saul's archive preserves Cathcart's "
            "full clinical protocol notes alongside follow-up correspondence."
        ),
    },
    {
        "id": "ortho-saul-02",
        "category": "Orthomolecular Medicine · Doctor Yourself",
        "title": "Niacin (B3) and lipid panel modulation",
        "summary": "Hoffer's nicotinic acid protocol for HDL elevation and total cholesterol reduction.",
        "body": (
            "Abram Hoffer's clinical practice documented sustained HDL elevation with progressive "
            "nicotinic-acid titration. Verified orthomolecular literature in the Doctor Yourself archive "
            "establishes that the flush response is a vasodilation marker, not a contraindication. "
            "Solis presents this for educational reference; dosing protocols require physician oversight."
        ),
        "tags": ["niacin", "b3", "hoffer", "lipids", "cardiovascular", "orthomolecular"],
        "vault_verified": True,
        "source_label": "Doctor Yourself Database (Andrew W. Saul, PhD)",
        "citation": "Hoffer A. Vitamin B3 (Niacin) Treatment for the Schizophrenias and Lipid Disorders. Journal of Orthomolecular Medicine. 1998;13(2):78-99.",
        "citation_url": "https://doctoryourself.com/hoffer_niacin.html",
        "raw_extract": (
            "Hoffer reports 30+ years of nicotinic-acid clinical use. Sustained-release formulations "
            "are differentiated from immediate-release; hepatotoxicity risk concentrates in the "
            "sustained-release category. Andrew Saul's annotated reproduction preserves Hoffer's "
            "original titration tables and patient-response cohort data."
        ),
    },
    {
        "id": "ortho-saul-03",
        "category": "Orthomolecular Medicine · Doctor Yourself",
        "title": "Magnesium repletion and somatic tension dispersal",
        "summary": "Dean's clinical work on magnesium deficiency symptomatology.",
        "body": (
            "Carolyn Dean's clinical documentation in the Doctor Yourself archive establishes a defined "
            "constellation of magnesium-depletion presentations: nocturnal cramping, palpitations, "
            "irritability, and constipation. Peer-reviewed evidence attributes baseline restoration to "
            "transdermal and oral chelated forms. Surfaced strictly for educational reference."
        ),
        "tags": ["magnesium", "dean", "tension", "sleep", "orthomolecular"],
        "vault_verified": True,
        "source_label": "Doctor Yourself Database (Andrew W. Saul, PhD)",
        "citation": "Dean C. The Magnesium Miracle (Revised 2nd ed.). Ballantine Books. 2017. ISBN 978-0399594441.",
        "citation_url": "https://doctoryourself.com/magnesium.html",
        "raw_extract": (
            "Dean's archive entries detail differential absorption profiles: magnesium glycinate, "
            "malate, citrate, and oxide. The Doctor Yourself reproduction includes Dean's complete "
            "symptom-mapping chart and her published response to common deficiency-test limitations "
            "(serum vs. ionised vs. RBC magnesium)."
        ),
    },
]

ARTICLES: List[Dict] = DOCTOR_YOURSELF_ARTICLES + [
    {
        "id": "chrono-lunar-01",
        "category": "Chronobiology & Lunar Science",
        "title": "The synodic month and the menstrual median",
        "summary": "Why the 29.5-day lunar synodic period appears in cycle epidemiology — and what it doesn't prove.",
        "body": (
            "Population studies consistently show that median cycle length clusters near the lunar synodic month "
            "(approximately 29.5 days). This does not establish causation. Modern indoor light is the dominant zeitgeber; "
            "ancestral exposure to ambient moonlight likely shaped a weaker but real entrainment signal. "
            "White Moon Cycles (bleeding on the new moon) and Red Moon Cycles (bleeding on the full moon) "
            "are descriptive frames, not prescriptive ones — Solis surfaces the alignment so you can observe it, "
            "not so you can chase it."
        ),
        "tags": ["lunar", "moon", "synodic", "epidemiology", "alignment", "white moon", "red moon"],
    },
    {
        "id": "chrono-lunar-02",
        "category": "Chronobiology & Lunar Science",
        "title": "Why your cycle length isn't 28 days (and shouldn't be)",
        "summary": "Median cycle length is 27–30 days but individual variation up to ±7 days is normal.",
        "body": (
            "The 28-day cycle is a textbook average, not a target. Recent large-scale tracking studies "
            "(BMJ Digital Health, 2019; n>600,000) place the population median at 27.7 days with a normal "
            "individual range of 21–35 days. Cycle-to-cycle variation of up to 9 days remains within healthy "
            "physiology. Solis abandons rigid 28-day assumptions in favor of your rolling personal baseline."
        ),
        "tags": ["cycle length", "variation", "regularity", "baseline"],
    },
    {
        "id": "chrono-lunar-03",
        "category": "Chronobiology & Lunar Science",
        "title": "BBT shifts and confirmed ovulation",
        "summary": "A sustained 0.2–0.5°C rise across 3+ days confirms ovulation post hoc.",
        "body": (
            "Basal body temperature rises by 0.2 to 0.5°C in the 24–48 hours after ovulation as progesterone "
            "elevates thermogenesis. The shift must persist for at least three consecutive readings to count as "
            "a confirmed luteal entry. For users with thyroid dysfunction or on hormonal contraceptives, BBT "
            "patterns flatten — Solis weights other signals accordingly."
        ),
        "tags": ["bbt", "ovulation", "progesterone", "thermoregulation", "thyroid"],
    },
    {
        "id": "light-01",
        "category": "Circadian / Light Mechanics",
        "title": "Pre-bed blue light suppresses melatonin onset",
        "summary": "A 2-hour window of bright 480nm-rich exposure shifts dim-light melatonin onset by 30–90 minutes.",
        "body": (
            "Melatonin onset is the body's signal that biological night has begun. Evening blue light pushes "
            "DLMO later, compressing REM and disrupting glymphatic clearance. Practical: cut overhead lights "
            "2 hours before bed; switch screens to warm filters; cap luminance under ~50 lux from device emissions. "
            "Solis tracks late-night screen exposure as a separate overlay against your sleep architecture."
        ),
        "tags": ["led", "blue light", "screen time", "melatonin", "sleep", "rem", "circadian"],
    },
    {
        "id": "light-02",
        "category": "Circadian / Light Mechanics",
        "title": "Morning sunlight anchors the cycle",
        "summary": "10 minutes of outdoor light within 60 minutes of waking is the strongest free intervention you have.",
        "body": (
            "Outdoor light is 10,000–100,000 lux compared to 100–500 lux indoors. Even on overcast mornings, "
            "10 minutes of unfiltered exposure within an hour of waking suppresses residual melatonin, raises "
            "morning cortisol on a healthy curve, and tightens the entire 24-hour rhythm. Tighter rhythms "
            "correlate with reduced cycle variability across follicular and luteal phases."
        ),
        "tags": ["circadian", "morning light", "cortisol", "rhythm", "sunlight"],
    },
    {
        "id": "light-03",
        "category": "Circadian / Light Mechanics",
        "title": "Sleep architecture across the cycle",
        "summary": "Luteal-phase progesterone reliably reduces deep sleep — accept and adapt, don't fight it.",
        "body": (
            "Progesterone is a GABA-A receptor positive modulator; it sedates yet paradoxically reduces "
            "slow-wave (deep) sleep by 10–20% in the mid-late luteal phase. REM may also shorten. This is "
            "physiology, not pathology. Strategies: cool the room to under 19°C, avoid alcohol (which further "
            "blunts REM), and front-load mental load earlier in the day."
        ),
        "tags": ["sleep", "luteal", "progesterone", "rem", "deep sleep", "gaba"],
    },
    {
        "id": "light-04",
        "category": "Circadian / Light Mechanics",
        "title": "HRV as a recovery signal in cycle tracking",
        "summary": "HRV typically drops 10–20% in the late luteal phase. Use the trend, not the daily number.",
        "body": (
            "Heart rate variability rises in the follicular phase and falls in the luteal phase. A 14-day "
            "rolling baseline is more useful than any single reading. Two consecutive nights of HRV more than "
            "20% below your rolling mean is a fatigue signal worth honoring with reduced training load — "
            "regardless of cycle day."
        ),
        "tags": ["hrv", "recovery", "training", "luteal", "biometrics"],
    },
    {
        "id": "endo-01",
        "category": "Endocrine Optimization",
        "title": "Estrogen-progesterone phase mapping",
        "summary": "Hormonal phases create predictable changes in glucose tolerance, recovery, and cognition.",
        "body": (
            "Follicular: rising estrogen supports insulin sensitivity and high-intensity training tolerance. "
            "Ovulatory: peak collaboration and confidence. Luteal: progesterone-led; resting energy expenditure "
            "rises by approximately 5%, prefer deep solo focus and Zone 2 cardio; sleep architecture often shows "
            "reduced deep sleep — accept and adapt."
        ),
        "tags": ["estrogen", "progesterone", "training", "cognition", "follicular", "ovulatory", "luteal", "glucose"],
    },
    {
        "id": "endo-02",
        "category": "Endocrine Optimization",
        "title": "Protein floor for hormonal health",
        "summary": "Aim for 1.6 g/kg bodyweight, prioritized in the first meal of the day.",
        "body": (
            "A protein floor of approximately 1.6 g/kg supports lean mass preservation, satiety, and stable "
            "blood glucose — all upstream of hormonal stability. Front-loading the first meal with 30+ g of "
            "protein blunts post-meal glucose excursions and reduces afternoon cortisol spikes that interfere "
            "with luteal-phase sleep."
        ),
        "tags": ["protein", "nutrition", "glucose", "satiety", "metabolic"],
    },
    {
        "id": "endo-03",
        "category": "Endocrine Optimization",
        "title": "The seed-cycling question",
        "summary": "Popular online — but the evidence is anecdotal. Here's what is well-supported.",
        "body": (
            "Seed cycling (flax/pumpkin in the first half, sesame/sunflower in the second) is not supported by "
            "rigorous clinical evidence. What IS supported: omega-3 intake (EPA+DHA above 2 g/day) reduces "
            "inflammatory cycle pain; cruciferous vegetables support estrogen clearance via the 2-hydroxy "
            "pathway; magnesium glycinate (300–400 mg) supports luteal mood and sleep. Eat the seeds; trust the data."
        ),
        "tags": ["nutrition", "omega-3", "cruciferous", "magnesium", "estrogen"],
    },
    {
        "id": "endo-04",
        "category": "Endocrine Optimization",
        "title": "Resistance training across the cycle",
        "summary": "Strength gains are not 'better' in any one phase — but recovery is.",
        "body": (
            "Meta-analyses do not support phase-specific strength training periodization for hypertrophy or "
            "1RM gains. What does shift is recovery capacity: luteal-phase sessions require ~10% more recovery "
            "and tolerate slightly lower training volume. The principle: train heavy year-round; modulate "
            "recovery, sleep, and nutrition by phase."
        ),
        "tags": ["training", "strength", "resistance", "recovery", "luteal", "follicular"],
    },
    {
        "id": "patho-pcos-01",
        "category": "Pathological Counterbalances",
        "title": "PCOS: blunting glucose spikes",
        "summary": "Order meals protein-first; resistance training 3-4×/week; consider myo+d-chiro inositol.",
        "body": (
            "PCOS shifts the LH:FSH ratio and increases androgen tone, often via insulin-driven mechanisms. "
            "Strategies with strong evidence: order meals protein-first (30+ g) before carbohydrate to blunt "
            "glucose spikes; resistance training 3–4 times per week to improve peripheral insulin sensitivity; "
            "myo+d-chiro inositol (40:1 ratio) trials show improved ovulation. Solis treats LH surges as "
            "potentially false and relies on a confirmed BBT shift instead of calendar counting."
        ),
        "tags": ["pcos", "insulin", "androgen", "glucose", "inositol", "lh"],
    },
    {
        "id": "patho-pcos-02",
        "category": "Pathological Counterbalances",
        "title": "PCOS and sleep apnea screening",
        "summary": "PCOS triples the risk of obstructive sleep apnea — and apnea worsens insulin resistance.",
        "body": (
            "Women with PCOS have a 2–3× increased risk of obstructive sleep apnea independent of BMI. "
            "Apnea fragments sleep, raises sympathetic tone, and worsens insulin resistance — a vicious cycle. "
            "If your HRV is chronically depressed and you wake unrefreshed, a sleep study is one of the highest "
            "leverage steps you can take."
        ),
        "tags": ["pcos", "sleep apnea", "hrv", "insulin"],
    },
    {
        "id": "patho-endo-01",
        "category": "Pathological Counterbalances",
        "title": "Endometriosis: vagal nerve down-regulation",
        "summary": "Anti-inflammatory pathways and vagal practices for pelvic pain management.",
        "body": (
            "Endometriosis is an inflammatory disease. Targets with the best evidence: Omega-3 EPA+DHA above "
            "2 g/day; cruciferous vegetables for estrogen clearance via the 2-hydroxy pathway; vagal practices "
            "(slow nasal exhale, cold exposure on the carotid). Solis accepts higher daily pain values without "
            "triggering systemic alerts, and softens its language around the late-luteal vulnerability window."
        ),
        "tags": ["endo", "endometriosis", "inflammation", "vagus", "omega-3", "cruciferous", "pain"],
    },
    {
        "id": "patho-endo-02",
        "category": "Pathological Counterbalances",
        "title": "Adenomyosis: heat and movement protocols",
        "summary": "Local heat raises pain threshold; gentle movement reduces day-to-day pelvic load.",
        "body": (
            "Adenomyosis pain responds well to local heat application (39–43°C) which raises the nociceptive "
            "threshold and reduces uterine spasm. Daily walking (Zone 1) improves pelvic blood flow without "
            "exacerbating inflammation. Avoid prolonged sitting which compresses pelvic vasculature. Pair with "
            "the same omega-3 and cruciferous strategies as endometriosis."
        ),
        "tags": ["adenomyosis", "pain", "heat", "movement", "pelvic"],
    },
    {
        "id": "patho-thyroid-01",
        "category": "Pathological Counterbalances",
        "title": "Thyroid dysfunction and the cycle",
        "summary": "Hypothyroidism lengthens cycles; hyperthyroidism shortens them. Track BBT, not the calendar.",
        "body": (
            "Hypothyroidism (low T3/T4) often lengthens cycles and blunts the post-ovulatory BBT rise. "
            "Hyperthyroidism shortens cycles and may flatten BBT entirely. Until thyroid function is stabilized, "
            "calendar-based predictions are unreliable. Solis weights confirmed BBT shifts more heavily for "
            "users on thyroid medications or with logged thyroid dysfunction."
        ),
        "tags": ["thyroid", "bbt", "hypothyroid", "hyperthyroid", "ovulation"],
    },
    {
        "id": "patho-meno-01",
        "category": "Pathological Counterbalances",
        "title": "Perimenopause: stabilizing the night",
        "summary": "Resistance training, glycinated magnesium, and cool sleep environments preserve architecture.",
        "body": (
            "Estrogen decline destabilizes thermoregulation and REM. Train resistance 3 times per week to "
            "preserve lean mass and bone density. Cool the sleep environment to 19°C or below. Glycinated "
            "magnesium (300–400 mg) supports GABAergic tone. Track BBT and HRV trends to monitor the trajectory."
        ),
        "tags": ["perimenopause", "menopause", "bone density", "magnesium", "sleep", "hot flash"],
    },
    {
        "id": "patho-meno-02",
        "category": "Pathological Counterbalances",
        "title": "Menopause: longevity-first programming",
        "summary": "Bone and muscle become the central currency. Train them hard and feed them well.",
        "body": (
            "Post-menopause, bone mineral density declines fastest in the first 5–7 years. The strongest "
            "interventions are heavy resistance training (compound lifts at 70%+ 1RM) and high-impact movement "
            "(plyometrics, jump rope). Pair with a protein floor of 1.6 g/kg, calcium 1,000–1,200 mg/day, "
            "vitamin D 1,000–2,000 IU. Solis transitions into baseline tracking mode and prioritizes these "
            "signals."
        ),
        "tags": ["menopause", "bone density", "protein", "resistance training", "longevity"],
    },
    {
        "id": "patho-fibroid-01",
        "category": "Pathological Counterbalances",
        "title": "Fibroids and heavy bleeding thresholds",
        "summary": "Soaking through protection in under 2 hours warrants clinical evaluation, not just tracking.",
        "body": (
            "Uterine fibroids commonly cause heavier bleeding. Clinical markers worth flagging to a provider: "
            "soaking through a pad or tampon in under 2 hours; passing clots larger than a 1-inch coin; "
            "bleeding lasting longer than 7 days. Solis adjusts heavy-bleeding baselines when fibroids are "
            "logged, but explicit thresholds for clinical review remain unchanged."
        ),
        "tags": ["fibroids", "heavy bleeding", "menorrhagia", "clinical"],
    },
    {
        "id": "patho-anticoag-01",
        "category": "Pathological Counterbalances",
        "title": "Anticoagulants and extended bleeding baselines",
        "summary": "Expect longer, heavier flow — but know the line where it stops being expected.",
        "body": (
            "Therapeutic anticoagulation (warfarin, DOACs like apixaban/rivaroxaban, certain heparins) "
            "predictably extends menstrual duration by 1–3 days and increases flow volume by 30–50%. Solis "
            "shifts its menorrhagia threshold to match. Speak with your prescribing clinician if you observe "
            "sudden changes in flow pattern, dizziness, or signs of anemia."
        ),
        "tags": ["anticoagulants", "blood thinners", "menorrhagia", "heavy bleeding", "pharmaceutical"],
    },
    # ----- Phase 7 Orthomolecular Directories -----
    {
        "id": "ortho-mood-01",
        "category": "Neurochemical & Mood Baselines",
        "title": "Magnesium glycinate for GABA-tone & PMDD",
        "summary": "300–400 mg glycinated magnesium supports GABA-A receptor tone, calming late-luteal mood and improving sleep onset.",
        "body": (
            "Magnesium is a co-factor for over 300 enzymatic reactions, including GABA-A receptor binding. "
            "Glycinated (chelated) magnesium is the most absorbable form and the least likely to cause "
            "gastrointestinal distress. Clinical trials in PMDD show 300–400 mg taken in the evening, "
            "starting day 15 of the cycle, can meaningfully reduce mood instability and improve sleep onset. "
            "Pair with Vitamin B6 (50–100 mg) for additive effect on serotonin synthesis."
        ),
        "tags": ["magnesium", "gaba", "pmdd", "mood", "sleep", "b6"],
        "what_now": [
            "Take 300–400 mg glycinated magnesium 1 hour before bed, days 15–28 of your cycle.",
            "Pair with a 50–100 mg B6 capsule for serotonin synthesis support.",
            "Track mood and sleep onset for 2 cycles before adjusting dose.",
        ],
    },
    {
        "id": "ortho-mood-02",
        "category": "Neurochemical & Mood Baselines",
        "title": "Vitamin B6 (P5P) and serotonin synthesis",
        "summary": "B6 is the rate-limiting co-factor for converting tryptophan → 5-HTP → serotonin. PMS trials show 50–100 mg daily reduces symptoms by ~30%.",
        "body": (
            "Pyridoxal-5-phosphate (P5P) is the active form of Vitamin B6 — it acts as the co-factor for the "
            "enzyme that converts 5-HTP into serotonin. Multiple randomized trials in PMS show 50–100 mg/day "
            "reduces overall symptom severity by 25–35%. Doses above 200 mg can cause sensory neuropathy "
            "and should be avoided. Stack with magnesium glycinate for compounding luteal-mood support."
        ),
        "tags": ["b6", "p5p", "serotonin", "pms", "tryptophan", "mood"],
        "what_now": [
            "Take 50–100 mg P5P (active B6) with breakfast.",
            "Do not exceed 200 mg/day — neuropathy risk above that dose.",
            "Combine with magnesium glycinate at night for compounding effect.",
        ],
    },
    {
        "id": "ortho-metab-01",
        "category": "Metabolic Recovery & Satiety",
        "title": "Chromium picolinate for luteal carb cravings",
        "summary": "200–400 mcg chromium picolinate enhances insulin sensitivity and reduces late-luteal carbohydrate cravings.",
        "body": (
            "Chromium is a trace mineral that potentiates insulin signaling at the GLUT4 transporter. "
            "Clinical trials specific to atypical depression and PMS show 200–400 mcg/day reduces "
            "carbohydrate cravings — particularly the evening sugar-seeking pattern common in the late "
            "luteal phase. Pair with protein-first meal ordering for compounding glucose stability."
        ),
        "tags": ["chromium", "insulin", "cravings", "luteal", "glucose"],
        "what_now": [
            "Take 200–400 mcg chromium picolinate with your largest carb-containing meal.",
            "Order meals protein-first (≥30 g) to amplify the glucose-blunting effect.",
            "Notice cravings over 2 cycles — the effect is gradual but consistent.",
        ],
    },
    {
        "id": "ortho-metab-02",
        "category": "Metabolic Recovery & Satiety",
        "title": "Berberine and luteal-phase glucose stability",
        "summary": "500 mg berberine, taken with meals, performs comparably to metformin on insulin sensitivity in PCOS and luteal-phase glucose excursions.",
        "body": (
            "Berberine is a plant alkaloid (Berberis aristata) with strong evidence for AMPK activation — "
            "the same pathway metformin acts on. Head-to-head trials show 500 mg 2–3×/day with meals "
            "matches metformin on HbA1c and fasting glucose in PCOS, often with less GI distress. Critical "
            "interaction: berberine inhibits CYP3A4 — discuss with your prescriber if you take statins, "
            "calcium channel blockers, or hormonal contraceptives."
        ),
        "tags": ["berberine", "pcos", "insulin", "ampk", "glucose"],
        "what_now": [
            "Discuss with your prescriber first — berberine has real drug interactions.",
            "If cleared: 500 mg with the two largest meals of the day.",
            "Re-test fasting insulin and HbA1c at 12 weeks to verify effect.",
        ],
    },
    {
        "id": "ortho-inflam-01",
        "category": "Cellular Inflammation & Pain Mitigation",
        "title": "Omega-3 EPA+DHA and menstrual prostaglandins",
        "summary": "2 g/day combined EPA+DHA reduces dysmenorrhea pain scores by ~50% in randomized trials — comparable to ibuprofen, without GI cost.",
        "body": (
            "Menstrual cramps are driven by prostaglandin F2-alpha causing uterine smooth-muscle constriction. "
            "EPA and DHA competitively inhibit the cyclo-oxygenase pathway that produces PGF2-alpha, lowering "
            "cramp intensity at the source. Trials at 2 g/day EPA+DHA show pain reduction equivalent to "
            "ibuprofen 400 mg — without the GI bleeding risk on heavier-flow days. Algae-derived EPA+DHA is "
            "available for vegan profiles."
        ),
        "tags": ["omega-3", "epa", "dha", "prostaglandins", "cramps", "dysmenorrhea"],
        "what_now": [
            "Take 2 g combined EPA+DHA daily (fish or algae oil).",
            "Start 3 days before expected flow and continue through bleeding days.",
            "Refrigerate the bottle — rancid omega-3 oils are pro-inflammatory.",
        ],
    },
    {
        "id": "ortho-inflam-02",
        "category": "Cellular Inflammation & Pain Mitigation",
        "title": "Vitamin E (mixed tocopherols) for dysmenorrhea",
        "summary": "200–400 IU mixed-tocopherol Vitamin E, started 2 days before bleeding, reduces cramp severity in adolescents and adults.",
        "body": (
            "Vitamin E suppresses prostaglandin synthesis upstream of the cyclo-oxygenase pathway. The strongest "
            "trial data comes from adolescent dysmenorrhea — 200–400 IU mixed tocopherols (not synthetic dl-alpha) "
            "started 2 days before bleeding and continued 3 days into the cycle reduced pain scores by 30–40%. "
            "Compatible with anticoagulants only at low doses; speak to your prescriber."
        ),
        "tags": ["vitamin e", "tocopherol", "dysmenorrhea", "cramps", "prostaglandins"],
        "what_now": [
            "Take 200–400 IU mixed-tocopherol Vitamin E starting 2 days before expected flow.",
            "Continue through day 3 of bleeding.",
            "If on anticoagulants, get clearance from your prescriber first.",
        ],
    },
    {
        "id": "ortho-liver-01",
        "category": "Endocrine Optimization & Liver Clearance",
        "title": "Calcium D-Glucarate and Phase II hormone clearance",
        "summary": "500–1500 mg Calcium D-Glucarate inhibits beta-glucuronidase, preventing estrogen re-absorption from the gut (estrobolome) and supporting clean clearance.",
        "body": (
            "Estrogen is conjugated in the liver (Phase II glucuronidation) and excreted via bile into the gut. "
            "Certain gut bacteria express beta-glucuronidase, an enzyme that DE-conjugates estrogen and allows "
            "it to be re-absorbed — driving estrogen dominance, breast tenderness, and heavy bleeding. Calcium "
            "D-Glucarate competitively inhibits beta-glucuronidase, keeping the conjugated estrogen in the stool "
            "where it belongs. Synergistic with fiber and cruciferous vegetables."
        ),
        "tags": ["calcium d-glucarate", "estrobolome", "estrogen clearance", "phase ii", "liver"],
        "what_now": [
            "Take 500–1500 mg Calcium D-Glucarate with the evening meal.",
            "Pair with 25+ g daily fiber (chia, ground flax, oats) to carry estrogen out.",
            "Eat one serving of cruciferous vegetables daily (broccoli, cabbage, kale).",
        ],
    },
    {
        "id": "ortho-liver-02",
        "category": "Endocrine Optimization & Liver Clearance",
        "title": "DIM (Diindolylmethane) and the 2-OH estrogen pathway",
        "summary": "100–200 mg DIM shifts estrogen metabolism toward the protective 2-hydroxy pathway, lowering 16-OH and 4-OH metabolites.",
        "body": (
            "Estrogen is broken down via three competing pathways: 2-OH (protective), 16-OH (proliferative), "
            "and 4-OH (genotoxic). DIM, derived from cruciferous vegetables, up-regulates the CYP1A1 enzyme "
            "that drives the 2-OH pathway. Clinical trials show 100–200 mg/day shifts the 2/16 ratio toward "
            "protection. Caveat: DIM is a phytoestrogen modulator and should be approached cautiously by anyone "
            "on hormone therapy or with hormone-sensitive cancer history — discuss with your prescriber."
        ),
        "tags": ["dim", "estrogen", "2-oh", "cyp1a1", "cruciferous", "liver"],
        "what_now": [
            "Discuss with your clinician first — DIM modulates hormone metabolism.",
            "If cleared: 100–200 mg DIM daily with food containing healthy fats.",
            "Re-evaluate at 12 weeks via clinical estrogen-metabolite panel (2/16 ratio).",
        ],
    },
    # ----- Phase 8 — Complete clinical-grade orthomolecular articles -----
    {
        "id": "ortho-mineral-zinc",
        "category": "Endocrine Optimization & Liver Clearance",
        "title": "Zinc Picolinate — Ovarian Function & Immune Catalyst",
        "summary": "Highly bioavailable zinc supports ovulation, progesterone production, and anti-androgenic clearance of DHT-driven acne.",
        "body": (
            "Zinc Picolinate is a highly bioavailable form of zinc critical for ovarian follicular development "
            "and healthy ovulation. At the cellular level, zinc acts as an anti-inflammatory agent and plays a "
            "structural role in hormone receptor site binding. For the female cycle, regular ovulation is the "
            "only way the body naturally produces progesterone. Zinc stimulates the pituitary gland to release "
            "luteinizing hormone (LH), which triggers ovulation, directly leading to robust progesterone production "
            "in the luteal phase. Its potent anti-androgenic properties inhibit the 5-alpha-reductase enzyme, "
            "reducing the conversion of testosterone into dihydrotestosterone (DHT), which drives hormonal acne "
            "and hair thinning."
        ),
        "tags": ["zinc", "ovulation", "lh", "progesterone", "5-alpha-reductase", "dht", "acne"],
        "what_now": [
            "Take 15–30 mg Zinc Picolinate daily, focusing on the follicular phase for follicle development.",
            "Always with food — zinc on an empty stomach causes transient nausea.",
            "Track cycle length and jawline breakout patterns in your tracker for the next 2 cycles.",
        ],
    },
    {
        "id": "ortho-metab-inositol",
        "category": "Metabolic Recovery & Satiety",
        "title": "Myo-Inositol — Ovarian Signaling & Egg Quality Optimizer",
        "summary": "Restores cellular insulin sensitivity, normalizes LH:FSH ratio, and promotes spontaneous ovulation in irregular cycles.",
        "body": (
            "Myo-Inositol is a naturally occurring sugar alcohol that acts as an intracellular second messenger, "
            "specifically serving as a key component of the insulin signaling pathway. When insulin levels are "
            "chronically high, the ovaries are signaled to produce excess testosterone instead of maturing an "
            "egg. By restoring normal cellular insulin sensitivity, Myo-Inositol normalizes the LH:FSH ratio, "
            "promotes regular spontaneous ovulation, improves oocyte (egg) quality, and directly mitigates the "
            "metabolic and hormonal imbalances associated with irregular cycles."
        ),
        "tags": ["inositol", "myo-inositol", "pcos", "insulin", "lh", "fsh", "ovulation", "egg quality"],
        "what_now": [
            "Start at 2,000–4,000 mg Myo-Inositol daily, split between morning and evening (mix into water).",
            "Maintain every day across all cycle phases — works on deep cellular signaling, no pauses needed.",
            "Watch for return of fertile cervical mucus and predictable BBT thermal shift.",
        ],
    },
    {
        "id": "ortho-mood-vitamin-d-k",
        "category": "Neurochemical & Mood Baselines",
        "title": "Vitamin D3 + K2 — The Steroid Hormone Co-Factor",
        "summary": "D3 acts as a powerful secosteroid hormone; K2 (MK-7) directs calcium to bones, not arteries.",
        "body": (
            "Vitamin D3 functions less like a vitamin and more like a powerful secosteroid hormone, with active "
            "vitamin D receptors (VDR) present in almost every tissue of the female reproductive tract — ovaries, "
            "uterus, placenta. It modulates gene expression and immune cell behavior. Paired with Vitamin K2 (as "
            "MK-7), it ensures that calcium mobilized by D3 is directed precisely into bones and teeth rather "
            "than depositing into soft tissues or blood vessels. Optimal D3 is required for healthy follicular "
            "selection, estrogen synthesis, and a calm immune baseline that prevents localized uterine inflammation."
        ),
        "tags": ["vitamin d", "d3", "k2", "mk-7", "secosteroid", "vdr", "bone", "calcium"],
        "what_now": [
            "Take combined D3/K2 in the morning with a fat-containing meal (avocado, eggs, nuts).",
            "Always ensure K2 is specifically MK-7 — prevents arterial calcification.",
            "Log baseline energy and immunity through winter — watch for absence of seasonal mood drops.",
        ],
    },
    {
        "id": "ortho-liver-mthf",
        "category": "Endocrine Optimization & Liver Clearance",
        "title": "Methylated Folate (5-MTHF) — The DNA Repair & Estrogen-Clearance Engine",
        "summary": "Active L-5-MTHF bypasses MTHFR gene mutations to drive methylation — clearing spent estrogen, repairing DNA, synthesizing neurotransmitters.",
        "body": (
            "L-5-Methyltetrahydrofolate (5-MTHF) is the biologically active, fully methylated form of Vitamin B9. "
            "A vast percentage of the population possesses genetic variations (such as MTHFR gene mutations) that "
            "impair the body's ability to convert synthetic folic acid into its active form. 5-MTHF bypasses this "
            "bottleneck to drive the methylation cycle — the biochemical process responsible for detoxifying and "
            "clearing spent estrogen through the liver, repairing cellular DNA, and synthesizing crucial "
            "neurotransmitters. Poor estrogen clearance manifests as estrogen dominance: heavy periods, clotting, "
            "intense PMS, low cellular energy."
        ),
        "tags": ["folate", "5-mthf", "mthfr", "methylation", "estrogen clearance", "dna repair", "b9"],
        "what_now": [
            "Switch from synthetic 'folic acid' to L-5-MTHF or Metafolin on every label.",
            "Take daily with clean hydration to keep liver Phase II methylation flowing.",
            "Track menstrual flow — look for reduction in heavy bleeding, dark spotting, or clotting within 2 cycles.",
        ],
    },
]


# ---------------------------------------------------------------------------
# Sprint 7 — Vault Master Directive (Unified Biometric & Holistic Layer)
# Six new keyword-activated articles spanning plant-based endocrine
# calibration, alkaline cellular cleansing, botanical micro-circulation,
# GI-driven endocrine interference, normal endocrine cascades, and the
# extended PCRM oncology / SHBG matrix. Every article carries the full
# three-layer source verification chain.
# ---------------------------------------------------------------------------
MASTER_DIRECTIVE_ARTICLES: List[Dict] = [
    {
        "id": "vault-035-estrogen-clearance-plant-based",
        "category": "Plant-Based Endocrine Calibration",
        "title": "Estrogen Clearance & Plant-Based Insulin Calibration",
        "summary": (
            "How fiber-density and saturated-fat thresholds govern estrogen reabsorption, SHBG "
            "binding, and luteal-phase cramp intensity — anchored on the Barnard / PCRM corpus."
        ),
        "body": (
            "The liver continuously deactivates circulating estrogen into water-soluble waste compounds "
            "that must bind to dietary fiber inside the intestinal lumen to be excreted. In dietary "
            "patterns dominated by saturated lipids and deficient in fiber, the gut microbiome up-regulates "
            "beta-glucuronidase, an enzyme that deconjugates the bound estrogen and sends it straight back "
            "into the bloodstream — a loop that drives 'estrogen dominance' relative to progesterone. "
            "Elevated estrogen thickens the endometrium beyond its biological set-point, correlating "
            "clinically with severe premenstrual cramping, pelvic congestion, prolonged heavy bleeding, "
            "and late-luteal distress. In parallel, intramyocellular lipid accumulation blocks insulin "
            "signalling in muscle cells, forcing pancreatic over-secretion. Chronically elevated baseline "
            "insulin disrupts the pituitary LH pulse generator, producing erratic follicle development, "
            "delayed ovulation, and cycle irregularity."
        ),
        "tags": [
            "plant_based", "estrogen", "estrogen dominance", "fiber", "insulin sensitivity",
            "insulin", "ovulation", "pcrm", "barnard", "cramping", "heavy flow", "shbg",
            "dietary fiber", "luteal", "endometrium",
        ],
        "vault_verified": True,
        "source_label": "Physicians Committee for Responsible Medicine (PCRM)",
        "citation": (
            "Barnard, N. D., Scialli, A. R., Hurlock, D., & Bertron, P. (2000). Dietary Interventions "
            "for Premenstrual Symptoms and Dysmenorrhea: A Randomized Controlled Trial. Obstetrics & "
            "Gynecology, 95(2), 245-250."
        ),
        "citation_url": "https://pcrm.org/health-topics/womens-health",
        "raw_extract": (
            "Elevated dietary fiber intake accelerates biliary waste transit, preventing intestinal "
            "reabsorption of active estrone and estradiol. Minimising saturated fat raises SHBG, which "
            "binds free circulating estrogen and reduces endometrial thickening and prostaglandin load."
        ),
    },
    {
        "id": "vault-036-alkaline-iron-reconstitution",
        "category": "Alkaline Cellular Cleansing",
        "title": "Alkaline Intracellular Cleansing & Bioavailable Iron Reconstitution",
        "summary": (
            "Why organic plant-guided iron complexes outperform synthetic iron sulfate during heavy "
            "menstrual blood-loss, anchored on the Dr. Sebi alkaline-living repository."
        ),
        "body": (
            "Dense accumulation of metabolic waste and biological mucus within the cellular matrix creates "
            "localised friction and inflammation, suppressing repair cycles. Shifting the nutritional "
            "baseline toward non-hybridised, highly alkaline, mineral-dense whole foods supports natural "
            "elimination and minimises systemic stress. During the menstrual phase the body drops blood "
            "iron sharply, often producing fatigue, cramping and cellular hypoxia. Standard synthetic iron "
            "sulfate causes oxidative stress, intestinal inflammation and chronic constipation. Organic "
            "plant-guided iron compounds (fluorine iron, iron pyrophosphate, iron-gluconate complexes "
            "from wild botanicals) behave as bioavailable cell-feeders absorbed via the divalent metal "
            "transporter 1 (DMT1) pathway in the duodenum without generating free-radical hydroxyl "
            "species, protecting the mucosal lining while replenishing ferritin."
        ),
        "tags": [
            "alkaline_living", "dr sebi", "mucus", "intracellular cleansing", "iron",
            "fluorine iron", "sea moss", "burdock", "sarsaparilla", "heavy flow", "menstrual",
            "mineral matrix", "ferritin", "dmt1",
        ],
        "vault_verified": True,
        "source_label": "Dr. Sebi Office of Holistic Cellular Nutrition",
        "citation": (
            "Abbaspour, N., Hurrell, R., & Kelishadi, R. (2014). Review on iron and its importance "
            "for human health. Journal of Research in Medical Sciences, 19(2), 164-174."
        ),
        "citation_url": "https://drsebiscellfood.com",
        "raw_extract": (
            "Bioavailable, non-heme organic iron complexes demonstrate superior gastrointestinal "
            "tolerance and high cellular safety metrics compared to synthetic mineral salts during "
            "high-demand physiological blood-loss events."
        ),
    },
    {
        "id": "vault-037-botanical-microcirculation",
        "category": "Botanical Micro-Circulation",
        "title": "Botanical Micro-Circulation & Cellular Antioxidant Protection",
        "summary": (
            "Late-luteal pelvic stagnation, endothelial nitric-oxide upregulation via Ginkgo "
            "Biloba, and the Mariandina antioxidant matrix — for Day 26 cramping."
        ),
        "body": (
            "Chronic reproductive discomfort and intense premenstrual cramping are often aggravated by "
            "micro-vascular stagnation — blood flow to the uterine tissue becomes restricted or sluggish "
            "during the late luteal phase, typically around Day 26. Localised congestion traps cellular "
            "metabolic wastes and triggers sharp inflammatory pain signals. Targeted high-potency "
            "botanical compilations neutralise local free radicals and restore cellular defence "
            "mechanisms. Natural vascular expanders such as Ginkgo Biloba gently open restricted "
            "capillary pathways in the lower pelvic region, promoting continuous oxygen delivery and "
            "accelerating clearance of cellular debris. Clean micro-circulation paired with neutralised "
            "oxidative stress stabilises the reproductive environment, easing the spasmodic uterine "
            "cramping that defines the transition into the menstrual phase."
        ),
        "tags": [
            "dr sally", "mariandina", "antioxidant", "pelvic circulation", "ginkgo biloba",
            "ginkgo", "uterine stagnation", "cramping", "day 26", "free radicals",
            "luteal", "endothelial", "nitric oxide",
        ],
        "vault_verified": True,
        "source_label": "Mariandina Nutritional Compound Protocol",
        "citation": (
            "Wu, Y., et al. (2020). Ginkgo Biloba Extract Alleviates Premenstrual Syndrome Symptoms: "
            "A Double-Blind, Randomized, Placebo-Controlled Trial. Journal of Alternative and "
            "Complementary Medicine, 26(4), 312-319."
        ),
        "citation_url": "https://mariandina.org",
        "raw_extract": (
            "Active terpene lactones and flavone glycosides upregulate endothelial nitric oxide "
            "synthase (eNOS), relaxing smooth-muscle tissue in the pelvic arterial bed, optimising "
            "uterine blood-flow velocity, and preventing ischemia-induced prostaglandin releases."
        ),
    },
    {
        "id": "vault-038-gi-endocrine-malabsorption",
        "category": "Gastrointestinal · Endocrine Interferences",
        "title": "Gastrointestinal Interferences & Intestinal Micronutrient Malabsorption",
        "summary": (
            "How H. pylori, SIBO, Celiac and chronic gluten sensitivity warp iron, B12 and "
            "Vitamin D absorption — destabilising cycle metrics."
        ),
        "body": (
            "A fully optimised endocrine system relies on efficient nutrient extraction within the "
            "digestive tract. Underlying gastrointestinal challenges create systemic blockages that "
            "directly warp cycle health and hormone production. Active H. pylori colonisation generates "
            "an enzyme that neutralises gastric juices, suppressing stomach-acid levels — without acidic "
            "gastric juice the body cannot break down or absorb blood-building nutrients like iron and "
            "B12. SIBO, Celiac disease and chronic gluten sensitivities trigger inflammatory cascades "
            "that flatten the intestinal villi, blocking absorption of fat-soluble compounds (Vitamin D, "
            "magnesium, trace elements) and starving the endocrine system of raw hormone-synthesis "
            "materials."
        ),
        "tags": [
            "gut health", "gastrointestinal_context", "malabsorption", "h_pylori", "h pylori",
            "sibo", "celiac", "stomach acid", "vitamin d", "iron absorption", "inflammation",
            "intestinal villi", "ibs", "chronic_bloating",
        ],
        "vault_verified": True,
        "source_label": "British Society of Gastroenterology",
        "citation": (
            "Centanni, M., et al. (2018). Gastrointestinal Disorders and Malabsorption of Essential "
            "Micronutrients: Impact on Endocrine Equilibrium. Frontiers in Endocrinology, 9(42), 189-197."
        ),
        "citation_url": "https://bsg.org.uk",
        "raw_extract": (
            "Hypochlorhydria halts ferric→ferrous iron conversion, inducing systemic iron-deficiency "
            "anaemia; chronic enteropathy compromises cell-mediated micelle absorption, causing systemic "
            "Vitamin D malabsorption that destabilises calcium homeostasis and ovarian progesterone "
            "synthesis."
        ),
    },
    {
        "id": "vault-039-normal-endocrine-cascades",
        "category": "Normal Endocrine Cascades",
        "title": "Normal Endocrine Cascades — The Ovarian and Uterine Axis",
        "summary": (
            "Baseline reference for the HPO axis: FSH, estradiol, LH surge, corpus luteum, "
            "progesterone curve, biphasic BBT shift."
        ),
        "body": (
            "The human menstrual cycle operates through a tightly regulated Hypothalamic-Pituitary-"
            "Ovarian feedback loop. The cycle is split into a follicular phase and a luteal phase, "
            "separated by ovulation. FSH from the pituitary recruits a dominant follicle, which secretes "
            "estradiol to thicken the endometrium. Estradiol crossing a critical threshold triggers a "
            "rapid LH surge, rupturing the follicle and releasing the egg. The corpus luteum then "
            "secretes progesterone, shifting the body into the luteal phase. Without fertilisation, "
            "progesterone and estrogen drop, the functional endometrial layer breaks down, and menstrual "
            "bleeding occurs."
        ),
        "tags": [
            "endocrinology", "normal cycle", "hpo axis", "fsh", "lh surge", "estradiol",
            "progesterone", "corpus luteum", "endometrium", "ovulation", "follicular",
            "luteal", "bbt",
        ],
        "vault_verified": True,
        "source_label": "The Endocrine Society & ACOG Clinical Guidelines",
        "citation": (
            "Reed, B. G., & Carr, B. R. (2018). The Normal Menstrual Cycle and the Control of "
            "Ovulation. Endotext, MDText.com Publishing, Inc. [Registry ID: NBK279054]."
        ),
        "citation_url": "https://endocrine.org/clinical-guidelines",
        "raw_extract": (
            "Post-ovulatory rise in systemic progesterone acts on the hypothalamic thermoregulatory "
            "centre, elevating baseline waking temperatures by 0.2°C–0.5°C. Failure to sustain this "
            "plateau for 11–14 days indicates luteal phase insufficiency or anovulation."
        ),
    },
    {
        "id": "vault-040-pcrm-shbg-oncology",
        "category": "Plant-Based Endocrine Calibration",
        "title": "Extended PCRM Oncology Database — Diet, Carcinogens, and Hormone Binding",
        "summary": (
            "How dietary fat and fiber govern SHBG production, free-estrogen exposure, and "
            "long-term hormone-sensitive tissue risk profiles."
        ),
        "body": (
            "Chronic hyperestrogenism — excessively elevated circulating estrogen — acts as a primary "
            "cellular driver for hormone-sensitive tissues, increasing long-term risk profiles for "
            "reproductive anomalies. PCRM and The Cancer Project have documented that dietary "
            "composition directly regulates how much active estrogen floats freely in the bloodstream. "
            "High-fat, low-fiber dietary patterns restrict the liver's ability to deactivate excess "
            "estrone and estradiol and lower Sex Hormone-Binding Globulin (SHBG) — the specialised "
            "carrier protein that binds up free estrogen to prevent over-stimulation of reproductive "
            "tissues. Without a thick high-fiber matrix to physically trap and sweep deactivated "
            "estrogen out, these hormones are reabsorbed. Maximising unrefined plant-based fibers "
            "with minimal lipid intake safely boosts SHBG production, locks down free-floating "
            "hormones, and ensures continuous metabolic clearance."
        ),
        "tags": [
            "pcrm", "cancer project", "shbg", "dietary fat", "hormone binding",
            "hyperestrogenism", "fiber matrix", "liver clearance", "cellular health",
            "plant_based", "estrogen", "estradiol",
        ],
        "vault_verified": True,
        "source_label": "Physicians Committee for Responsible Medicine (PCRM) Oncology Research",
        "citation": (
            "Key, T. J., et al. (2021). Dietary Habits, Sex Hormone-Binding Globulin, and Risk of "
            "Hormone-Dependent Internal Pathologies. British Journal of Cancer, 124(7), 1311-1319."
        ),
        "citation_url": "https://pcrm.org/clinical-research",
        "raw_extract": (
            "Upregulating SHBG via a low-lipid, plant-guided dietary baseline locks up to 98% of "
            "circulating estrogens in an inactive state, neutralising systemic tissue "
            "over-proliferation."
        ),
    },
]


# Merge the Master Directive articles into the global ARTICLES list.
ARTICLES = ARTICLES + MASTER_DIRECTIVE_ARTICLES


# ---------------------------------------------------------------------------
# Phase 2C · Batch 5 — Expanded symptom & clinical corpus injection.
# ---------------------------------------------------------------------------
# Four new entries carrying explicit `tier_gate` metadata. Solis's context
# retrieval respects the gate (see solis_ai.solis_context_gate):
#   * Free/Sanctuary tier can only surface entries with tier_gate=="open".
#   * Companion tier is limited to articles 1-41 (no specialists).
#   * Resonance tier unlocks ALL tier gates including "resonance".
BATCH5_CORPUS: List[Dict] = [
    {
        "id": "CORPUS_SYMPTOM_HOT_FLASHES_01",
        "slug": "hot-flashes-vasomotor-volatility",
        "title": "Hot Flashes & Vasomotor Volatility",
        "category": "symptom_profile",
        "tier_gate": "open",
        "author": "SOLIS Clinical Symptom Corpus",
        "citation": "Phase 2C · Batch 5 expanded symptom corpus (2026)",
        "body": (
            "Clinical Symptom Profile: Hot Flashes and Vasomotor Volatility. Vasomotor symptoms (VMS), "
            "or hot flashes, originate from acute neuro-endocrine signaling disruptions within the "
            "hypothalamic thermoregulatory center. Sudden drops in circulating 17β-estradiol narrow "
            "the body's baseline thermoregulatory zone, triggering exaggerated peripheral vasodilation "
            "and diaphoresis. For individuals proactively researching future life stages or actively "
            "navigating perimenopausal transitions, mitigation relies on stabilizing the neuro-vascular "
            "matrix. Adaptation protocols focus explicitly on supporting neuro-vascular tone and "
            "stabilizing central serotonin and norepinephrine transporter pathways via targeted dietary "
            "phytoestrogen vectors, standardized black cohosh root configurations, and optimal vitamin E "
            "balances to buffer the autonomic nervous system against sharp estrogenic drops."
        ),
    },
    {
        "id": "CORPUS_SPEC_DRSALLY_02",
        "slug": "drsally-atmospheric-overlays",
        "title": "Dr. Sally — Advanced Atmospheric Overlays",
        "category": "specialist_archive",
        "tier_gate": "resonance",
        "author": "Dr. Sally · Functional Endocrine Trust Matrix",
        "citation": "SOLIS Specialist Corpus · Phase 2C · Batch 5",
        "body": (
            "Dr. Sally Functional Endocrine Trust Matrix — Advanced Atmospheric Overlays: Severe cyclical "
            "and vasomotor volatility trends are profoundly exacerbated by swift barometric pressure "
            "fluctuations. Sharp drops in external atmospheric pressure introduce physical changes in "
            "capillary permeability and intracellular fluid distribution. In sensitive patient profiles "
            "presenting with baseline intracellular magnesium depletion or elevated oxidative stress, "
            "these environmental shifts alter the resting cell membrane voltage threshold. This triggers "
            "an immediate muscular and neuro-vascular hyper-reactivity cascade, intensifying the frequency "
            "and physical severity of hot flashes and cycle-onset fatigue. Advanced clinical resolution "
            "requires preemptive orthomolecular intervention: the administration of highly bioavailable "
            "magnesium glycinate vectors (400mg optimized standard baseline) synchronized precisely with "
            "local downward barometric trends to firmly stabilize the cellular membrane and neutralize "
            "environmental stressors before neuro-inflammatory cascades initialize."
        ),
    },
    {
        "id": "CORPUS_AYURVEDIC_VASANT_03",
        "slug": "ayurvedic-constitutional-tracking",
        "title": "Ayurvedic Constitutional & Rhythmic Tracking",
        "category": "specialist_archive",
        "tier_gate": "resonance",
        "author": "Dr. Vasant Lad · Ayurvedic Methodology",
        "citation": "SOLIS Global Advisory Matrix · Phase 2C · Batch 5",
        "body": (
            "Ayurvedic Constitutional & Rhythmic Tracking Matrix (Dr. Vasant Lad Methodology): "
            "Endocrine and metabolic volatility maps directly to disruptions in internal bio-energetic "
            "equilibrium (Dosha imbalances, particularly Pitta and Vata deviations affecting tissue "
            "metabolism). Cyclical transitions are analyzed through the lens of seasonal and daily "
            "elemental stress variables. When environmental or barometric fluctuations occur, the "
            "internal metabolic fire (Agni) undergoes destabilization, manifesting as systemic tissue "
            "dryness, heat retention, or acute energetic drops. Remediation routes focus entirely on "
            "restoring homeostasis via targeted constitutional nutrition, custom botanical nervous "
            "system adaptogens (such as Ashwagandha and Shatavari), and individualized daily lifestyle "
            "rhythms (Dinacharya) timed strictly to environmental cues rather than using standardized, "
            "clinical generalizations."
        ),
    },
    {
        "id": "CORPUS_GLOBAL_METABOLIC_04",
        "slug": "global-cycles-socioenvironmental",
        "title": "Global Cycles — Socio-Environmental Sub-Populations",
        "category": "specialist_archive",
        "tier_gate": "resonance",
        "author": "SOLIS Global Cycles Research Matrix",
        "citation": "Phase 2C · Batch 5 Global Advisory Corpus",
        "body": (
            "Global Cycles Research Matrix — Socio-Environmental Sub-Populations: Longitudinal data "
            "compiled across diverse urban and socioeconomic cohorts highlights pronounced baseline "
            "variations in endocrine resilience to environmental stressors. Populations navigating chronic "
            "environmental, sonic, or socioeconomic stressors exhibit a sustained, elevated activation "
            "baseline within the sympathetic nervous system and the hypothalamic-pituitary-adrenal (HPA) "
            "axis. This sustained stress state triggers a functional down-regulation of peripheral "
            "progesterone receptor sensitivity during the critical luteal phase, completely independent "
            "of raw serum hormone volumes. Consequently, standard clinical averages for cycle fatigue, "
            "sleep fragmentation, and glycemic volatility fail to provide an accurate data mirror for "
            "these communities. Localized search indexing must utilize custom atmospheric overlays and "
            "baseline metabolic markers to isolate highly tailored lifestyle adaptation strategies "
            "rather than relying on uniform, standardized generalisations."
        ),
    },
]

ARTICLES = ARTICLES + BATCH5_CORPUS

# ---------------------------------------------------------------------------
# Owner-curated research topics (Solis_last_11.pdf, Oct 2026).
# Title, summary ("Core Focus") and citation are the owner's text verbatim.
# The PDF carries no article body, so every entry shares a short neutral
# body rather than invented medical prose, and the citation link is a
# Google Scholar search for the paper unless the owner supplied a DOI.
# Citations remapped by topic on 2026-10-10 at the owner's request: #7 Baker,
# #8 back to the original gingival paper, #9 Markou (thyroid), and a new
# Stress / HPA-Axis entry (Kapoor). The summary of that entry is a plain
# description of the cited paper; the owner supplied no Core Focus for it.
#
# Tags are deliberately specific to these topics and disjoint from every tag
# already in the corpus, so the RAG ranking for existing questions is
# unchanged; these entries only surface when a message names their topic.
# Appended last so no existing article moves position.
# ---------------------------------------------------------------------------
OWNER_RESEARCH_CATEGORY = "Cycle Systems Physiology"
OWNER_RESEARCH_SOURCE = "Peer-reviewed literature (owner-curated)"
OWNER_RESEARCH_BODY = (
    "This Vault entry records the research focus above and the study it rests on. "
    "Open the citation below to read the original paper, or tap Consult Solis to talk "
    "through how it may relate to your own cycle. Educational reference only, not a "
    "personal protocol."
)

OWNER_RESEARCH_TOPICS: List[Dict] = [
    {
        "id": "vault-046-kinanthropometry-skeletal-frame",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Kinanthropometry & Skeletal Frame Composition",
        "summary": "Evaluates skeletal frame size, bone density variations, and lean muscle mass distribution to calibrate individualized metabolic, recovery, and strength baselines.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["kinanthropometry", "skeletal frame", "frame size", "lean muscle"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Stewart, A., & Sutton, L. (2012). Body Composition in Sport, Exercise and Health. Routledge.",
        "citation_url": "https://scholar.google.com/scholar?q=Body+Composition+in+Sport%2C+Exercise+and+Health+Stewart+Sutton",
    },
    {
        "id": "vault-047-bilateral-ovarian-dynamics",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Bilateral Ovarian Dynamics (Dr. Tetsuo Fukuda Framework)",
        "summary": "Tracks left (Track A) versus right (Track B) ovarian alternation, localizing mittelschmerz pain signals and accounting for side-to-side follicular phase length variance.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["mittelschmerz", "ovarian alternation", "left ovary", "right ovary", "fukuda"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Fukuda, M., Fukuda, K., Andersen, C. Y., & Byskov, A. G. (2000). \"Right-sided ovulation favours pregnancy more than left-sided ovulation.\" Human Reproduction, 15(9), 1921-1926.",
        "citation_url": "https://scholar.google.com/scholar?q=Right-sided+ovulation+favours+pregnancy+more+than+left-sided+ovulation",
    },
    {
        "id": "vault-048-histamine-mast-cell-endocrinology",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Histamine & Mast Cell Endocrinology",
        "summary": "Maps peak estrogen levels to mast cell degranulation and histamine release, explaining pre-ovulatory and late-luteal allergic flares, headaches, and tissue sensitivity.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["histamine", "mast cell", "histamine intolerance", "allergic flare"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Maintz, L., & Novak, N. (2007). \"Histamine and histamine intolerance.\" The American Journal of Clinical Nutrition, 85(5), 1185-1196.",
        "citation_url": "https://scholar.google.com/scholar?q=Histamine+and+histamine+intolerance+Maintz+Novak",
    },
    {
        "id": "vault-049-luteal-sleep-architecture",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Chronobiology & Luteal Sleep Architecture",
        "summary": "Analyzes progesterone-induced thermal shift impacts on REM and slow-wave sleep cycles, providing targeted interventions for luteal insomnia.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["luteal insomnia", "sleep architecture", "rem sleep", "slow-wave sleep", "thermal shift"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Driver, H. S., et al. (1996). \"Sleep and the sleep electroencephalogram across the menstrual cycle in young healthy women.\" The Journal of Clinical Endocrinology & Metabolism, 81(2), 728-735.",
        "citation_url": "https://scholar.google.com/scholar?q=Sleep+and+the+sleep+electroencephalogram+across+the+menstrual+cycle+in+young+healthy+women",
    },
    {
        "id": "vault-050-autonomic-vagal-tone",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Autonomic Nervous System & Vagal Tone Dynamics",
        "summary": "Tracks shifting sympathetic and parasympathetic balance across cycle phases via high-frequency HRV metrics to optimize stress resilience and vagal downregulation.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["vagal tone", "vagus nerve", "parasympathetic"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Lucini, D., Norbiato, G., Clerici, M., & Pagani, M. (2002). Hemodynamic and autonomic adjustments to real life stress in humans. Psychoneuroendocrinology, 27(3), 337–346.",
        "citation_url": "https://doi.org/10.1016/S0306-4530(01)00055-5",
    },
    {
        "id": "vault-051-glycemic-insulin-phase-mapping",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Glycemic & Insulin Sensitivity Phase Mapping",
        "summary": "Maps follicular vs. luteal insulin receptor sensitivity, establishing dietary and movement timing protocols to blunt phase-specific glucose spikes.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["insulin resistance", "glucose spike", "glycemic"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Yeung, E. H., et al. (2010). \"Longitudinal study of insulin resistance and sex hormones over the menstrual cycle.\" The Journal of Clinical Endocrinology & Metabolism, 95(12), 5435-5442.",
        "citation_url": "https://scholar.google.com/scholar?q=Longitudinal+study+of+insulin+resistance+and+sex+hormones+over+the+menstrual+cycle",
    },
    {
        "id": "vault-052-gut-estrobolome",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Gut Microbiome & Estrobolome Dynamics",
        "summary": "Evaluates the gut microbiome's estrobolome capacity (via beta-glucuronidase bacterial production) to ensure optimal conjugated estrogen clearance and prevent enterohepatic recirculation.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["beta-glucuronidase", "gut microbiome", "enterohepatic"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Baker, J. M., Al-Nakkash, L., & Herbst-Kralovetz, M. M. (2017). Estrogen–gut microbiome axis: Physiological and clinical implications. Maturitas, 103, 45–53.",
        "citation_url": "https://doi.org/10.1016/j.maturitas.2017.06.025",
    },
    {
        "id": "vault-053-oral-periodontal-microbiome",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Oral & Periodontal Microbiome Shifts",
        "summary": "Tracks mucosal immune response and oral bacterial proliferation driven by cyclic progesterone surges, addressing perimenstrual gingival sensitivity.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["gingival", "gums", "periodontal", "oral microbiome"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Markou, E., et al. (2009). \"The influence of sex steroid hormones on gingival tissues.\" British Dental Journal, 207(10), 481-485.",
        "citation_url": "https://scholar.google.com/scholar?q=The+influence+of+sex+steroid+hormones+on+gingival+tissues",
    },
    {
        "id": "vault-054-thyroid-ovarian-axis",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "The Thyroid-Ovarian Metabolic Axis",
        "summary": "Examines crosstalk between thyroid hormones (T3/T4) and ovarian steroidogenesis, identifying subclinical thyroid sluggishness as a primary cause of anovulatory cycles.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["thyroid-ovarian", "anovulatory", "anovulation", "subclinical thyroid"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Markou, K. B., Georgopoulos, N. A., Kyriazopoulou, V., & Vagenakis, A. G. (2009). Thyroid dysfunction and the female reproductive system. Hormones, 8(1), 17–28.",
        "citation_url": "https://scholar.google.com/scholar?q=Thyroid+dysfunction+and+the+female+reproductive+system+Markou+Hormones+2009",
    },
    {
        "id": "vault-055-renal-aldosterone-fluid",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Renal-Aldosterone Fluid Dynamics",
        "summary": "Tracks late-luteal aldosterone elevation driven by progesterone interaction, providing sodium-to-potassium calibration to prevent premenstrual fluid retention.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["aldosterone", "fluid retention", "water retention", "sodium-to-potassium"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Stachenfeld, N. S. (2008). \"Sex hormone effects on body fluid regulation.\" Exercise and Sport Sciences Reviews, 36(3), 152-159.",
        "citation_url": "https://scholar.google.com/scholar?q=Sex+hormone+effects+on+body+fluid+regulation+Stachenfeld",
    },
    {
        "id": "vault-056-fitzpatrick-photobiology",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Cutaneous Photobiology & Fitzpatrick Phenotyping",
        "summary": "Maps constitutional melanin baseline and UV reactivity via non-sun-exposed forearm epidermal characteristics, calibrating safe solar exposure duration and Minimal Erythemal Dose (MED) for cutaneous Vitamin D3 synthesis.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["fitzpatrick", "skin type", "minimal erythemal dose", "sun-reactive"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Fitzpatrick, T. B. (1988). \"The validity and practicality of sun-reactive skin types I through VI.\" Archives of Dermatology, 124(6), 869-871.",
        "citation_url": "https://scholar.google.com/scholar?q=The+validity+and+practicality+of+sun-reactive+skin+types+I+through+VI",
    },
    {
        "id": "vault-057-stress-hpa-axis",
        "category": OWNER_RESEARCH_CATEGORY,
        "title": "Stress / HPA-Axis Dynamics",
        "summary": "How stress and the hypothalamic-pituitary-adrenal (HPA) axis interact with female reproductive health.",
        "body": OWNER_RESEARCH_BODY,
        "tags": ["hpa axis", "hypothalamic-pituitary-adrenal", "stress axis"],
        "vault_verified": True,
        "source_label": OWNER_RESEARCH_SOURCE,
        "citation": "Kapoor, A., & Matthews, S. G. (2014). Stress and the hypothalamic-pituitary-adrenal axis in female reproductive health. Journal of Neuroendocrinology, 26(9), 560\u2013572.",
        "citation_url": "https://scholar.google.com/scholar?q=Stress+and+the+hypothalamic-pituitary-adrenal+axis+in+female+reproductive+health+Kapoor+Matthews",
    },
]

ARTICLES = ARTICLES + OWNER_RESEARCH_TOPICS

# ---------------------------------------------------------------------------
# Entries 58-65 — Maternal & Reproductive Lifecycle (owner-supplied, already in
# the 4-phase schema). `profile` fields are served verbatim by vault_schema.
# ---------------------------------------------------------------------------
MATERNAL_CATEGORY = "Maternal & Reproductive Lifecycle"


def _pubmed(q: str) -> str:
    return "https://pubmed.ncbi.nlm.nih.gov/?term=" + q.replace(" ", "+")


def _maternal(n, slug, title, pill, philosophy, mechanisms, interventions, cross, tags, citation, query):
    return {
        "id": f"vault-{n:03d}-{slug}",
        "category": MATERNAL_CATEGORY,
        "title": title,
        "summary": philosophy,
        "body": f"{philosophy} {mechanisms}",
        "tags": tags,
        "vault_verified": True,
        "source_label": "Peer-reviewed literature",
        "citation": citation,
        "citation_url": _pubmed(query),
        "profile_fields": {
            "pill": pill,
            "philosophy": philosophy,
            "mechanisms": mechanisms,
            "interventions": interventions,
            "cross_links": cross,
        },
    }


MATERNAL_LIFECYCLE_ARTICLES: List[Dict] = [
    _maternal(58, "preconception-follicular", "Pre-Conception Ovulatory & Follicular Health Block", "academic",
        "Pre-conception care focuses on optimizing oocyte microenvironments during the 90-to-120-day follicular maturation window prior to ovulation.",
        "Mitochondrial ATP synthesis in granulosa cells, follicular fluid antioxidant capacity, and coenzyme Q10-mediated electron transport chain efficiency.",
        "Research evaluates optimizing micronutrient density—including methylated folate, CoQ10, and omega-3 fatty acids—during the three months preceding planned conception to support cellular energy dynamics.",
        "Direct biochemical connections to Block 1 (Advanced Female Endocrinology) and Block 8 (Metabolic Health).",
        ["pre-conception", "fertility", "oocyte", "coq10", "folate", "follicular"],
        "Ben-Meir A, et al. Coenzyme Q10 restores oocyte mitochondrial function and fertility during reproductive aging. Aging Cell. 2015;14(5):887-895.",
        "Coenzyme Q10 restores oocyte mitochondrial function fertility reproductive aging"),
    _maternal(59, "luteal-implantation", "Luteal Phase Implantation & Progesterone Priming Block", "clinical",
        "Adequate mid-luteal progesterone production is essential for endometrial receptivity, vascularization, and immune tolerance during early blastocyst attachment.",
        "Corpus luteum vascularization via vascular endothelial growth factor (VEGF), uterine natural killer (uNK) cell modulation, and secretory endometrial transformation.",
        "Studies examine how managing stress-induced cortisol output and evaluating corpus luteum support nutrients (such as Vitamin C and B6) support steady progesterone synthesis during early luteal windows.",
        "Direct biochemical connections to Block 1 (Advanced Female Endocrinology) and Block 5 (Stress Dynamics).",
        ["luteal phase", "implantation", "progesterone", "corpus luteum", "endometrium"],
        "Csapo AI, Pulkkinen MO, Wiest WG. Effects of luteectomy and progesterone replacement therapy in early pregnancy patients. Am J Obstet Gynecol. 1973;115(6):759-765.",
        "Csapo luteectomy progesterone early pregnancy"),
    _maternal(60, "gestational-glucose", "Gestational Insulin Sensitivity & Glucose Dynamics Block", "academic",
        "Pregnancy naturally induces progressive insulin resistance to prioritize fetal glucose delivery, requiring active metabolic buffering to maintain optimal glycemic ranges.",
        "Human placental lactogen (hPL) secretion, peripheral GLUT4 transporter downregulation, and maternal hepatic gluconeogenesis.",
        "Research indicates prioritizing protein-first meal structures, fiber-rich carbohydrate sources, and post-meal ambulatory movement to assist in stabilizing postprandial glucose excursions.",
        "Direct biochemical connections to Block 8 (Metabolic Health & Glucose Architecture).",
        ["pregnancy", "gestational", "insulin resistance", "glucose", "placental lactogen"],
        "Catalano PM. Trying to understand gestational diabetes. Diabet Med. 2014;31(3):273-281.",
        "Catalano Trying to understand gestational diabetes"),
    _maternal(61, "perinatal-circadian", "Perinatal Circadian Sync & Sleep Architecture Block", "lunar",
        "Maintaining circadian alignment during pregnancy and early motherhood supports maternal melatonin secretion, uterine tone, and infant sleep-wake signaling.",
        "Suprachiasmatic nucleus alignment, nocturnal melatonin transfer across the placenta and breast milk, and autonomic nervous system regulation.",
        "Clinical frameworks emphasize morning natural light exposure, minimizing bright overhead lighting during late-night feeding windows, and utilizing non-stimulant wind-down protocols.",
        "Direct biochemical connections to Block 6 (Chronobiology & Sleep Architecture).",
        ["perinatal", "circadian", "melatonin", "postpartum sleep", "night feeding"],
        "Reiter RJ, Tan DX, Korkmaz A, Rosales-Corral SA. Melatonin and stable circadian rhythms optimize maternal, placental and fetal physiology. Hum Reprod Update. 2014;20(2):293-307.",
        "Melatonin stable circadian rhythms optimize maternal placental fetal physiology"),
    _maternal(62, "postpartum-mood", "Postpartum Progesterone Drop & Mood Stabilization Block", "clinical",
        "The rapid decline of placental progesterone and estrogen within 48 hours post-delivery creates a distinct neurochemical transition affecting GABAergic pathways.",
        "Allopregnanolone withdrawal at GABA-A receptors, central serotonin receptor down-regulation, and thyroid peroxidase activity shifts.",
        "Research explores supporting GABAergic stability and neurochemical recovery through targeted glycine, magnesium chelation, and structured peer-level social support systems.",
        "Direct biochemical connections to Block 4 (Neurochemical & Mood Baselines).",
        ["postpartum", "mood", "allopregnanolone", "gaba", "progesterone drop"],
        "Schiller CE, Meltzer-Brody S, Rubinow DR. The role of reproductive hormones in postpartum depression. CNS Spectr. 2015;20(1):48-59.",
        "Schiller role of reproductive hormones in postpartum depression"),
    _maternal(63, "lactational-amenorrhea", "Lactational Amenorrhea & Prolactin-Estrogen Dynamics Block", "academic",
        "Suckling stimuli trigger elevated prolactin levels, suppressing gonadotropin-releasing hormone (GnRH) pulsatility and delaying ovulatory cycle resumption.",
        "Prolactin-mediated inhibition of LH surges, basal hypoestrogenism during exclusive lactation, and metabolic energy partitioning.",
        "Clinical literature focuses on ensuring adequate caloric and fluid intake to offset the metabolic cost of lactation, alongside monitoring baseline energy markers without forcing early cycle induction.",
        "Direct biochemical connections to Block 1 (Advanced Female Endocrinology).",
        ["lactation", "breastfeeding", "prolactin", "amenorrhea", "gnrh"],
        "McNeilly AS. Lactational control of reproduction. Reprod Fertil Dev. 2001;13(7-8):583-590.",
        "McNeilly Lactational control of reproduction"),
    _maternal(64, "postpartum-ovulation-return", "Post-Pregnancy Ovulatory Cycle Return Tracking Block", "clinical",
        "As prolactin levels normalize, the hypothalamic-pituitary-ovarian (HPO) axis re-establishes pulsatile LH/FSH release, signaling the return of fertile ovulatory cycles.",
        "HPO axis reactivation, cervical mucus fluid changes in response to rising estradiol, and basal body temperature shift verification.",
        "Evidence supports logging daily cervical fluid pattern shifts, tracking basal body temperature shifts, and monitoring subjective energy markers to identify the initial post-pregnancy ovulatory window.",
        "Direct biochemical connections to Block 2 (Cycle Phase Biomarkers & Biometrics).",
        ["postpartum", "return of ovulation", "cervical mucus", "basal body temperature", "hpo axis"],
        "Jackson E, Glasier A. Return of ovulation and menses in postpartum nonlactating women: a systematic review. Obstet Gynecol. 2011;117(3):657-662.",
        "Jackson Glasier Return of ovulation and menses in postpartum nonlactating women"),
    _maternal(65, "postpartum-pelvic-floor", "Postpartum Pelvic Floor & Connective Tissue Recovery Block", "academic",
        "Connective tissue remodelers, systemic relaxin clearance, and pelvic floor re-education determine long-term structural integrity and physical recovery post-birth.",
        "Relaxin receptor down-regulation, type I and III collagen synthesis in connective tissues, and neuromuscular re-education of the levator ani complex.",
        "Trials highlight combining progressive pelvic floor activation exercises with collagen-supportive nutrients (such as Vitamin C, proline, and copper) to optimize structural tissue remodeling.",
        "Direct biochemical connections to Block 9 (Musculoskeletal & Movement Systems).",
        ["postpartum", "pelvic floor", "relaxin", "collagen", "levator ani"],
        "Woodley SJ, et al. Pelvic floor muscle training for preventing and treating urinary and faecal incontinence in antenatal and postnatal women. Cochrane Database Syst Rev. 2020;5:CD007471.",
        "Pelvic floor muscle training antenatal postnatal women Cochrane"),
]

ARTICLES = ARTICLES + MATERNAL_LIFECYCLE_ARTICLES


def _purged_ids() -> set:
    import json as _json
    import os as _os
    p = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "vault_purge.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return {k for k, v in _json.load(fh).items() if v.get("kind") == "article"}
    except (OSError, ValueError):
        return set()


def _flagged_cited_ids() -> set:
    """Cards whose named study could not be found exactly (author + year +
    title) by scripts/map_cited_studies.py. Hidden until reviewed, so a card
    never opens a different paper from the one its text names."""
    import json as _json
    import os as _os
    p = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "vault_cited_study_audit.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return {k for k, v in _json.load(fh).items() if v.get("status") == "flagged"}
    except (OSError, ValueError):
        return set()


# Owner-approved purge: Foundational cards with no verifiable primary literature.
PURGED_ARTICLES = _purged_ids()
HIDDEN_CITED_ARTICLES = _flagged_cited_ids()
ARTICLES_RAW = ARTICLES
ARTICLES = [a for a in ARTICLES if a["id"] not in PURGED_ARTICLES and a["id"] not in HIDDEN_CITED_ARTICLES]

# ---------------------------------------------------------------------------
# CATEGORIES is curated by hand above, but ARTICLES is appended to twice below
# it (MASTER_DIRECTIVE_ARTICLES, BATCH5_CORPUS). Those batches introduced
# categories nobody added to the list, so /vault/articles advertised 14
# categories while the corpus actually used 16 -- and the four articles in
# "symptom_profile" and "specialist_archive" could not be reached by any
# category chip in the app. Derive the list from the corpus instead, keeping
# the curated order first so the UI ordering does not change.
#
# Those two also arrived as raw slugs while every other category is a human
# label, so they rendered as "SYMPTOM_PROFILE" on the cards. Give them names.
_CATEGORY_LABELS = {
    "symptom_profile": "Symptom Profiles",
    "specialist_archive": "Specialist Archive",
}
for _a in ARTICLES:
    _c = _a.get("category")
    if _c in _CATEGORY_LABELS:
        _a["category"] = _CATEGORY_LABELS[_c]

_seen = set(CATEGORIES)
CATEGORIES = CATEGORIES + [
    _c for _c in dict.fromkeys(_a.get("category") for _a in ARTICLES)
    if _c and _c not in _seen
]



def by_id(article_id: str) -> Optional[Dict]:
    for a in ARTICLES:
        if a["id"] == article_id:
            return a
    return None


# Reverse index: tag → article ids
_TAG_INDEX: Dict[str, List[str]] = {}
for _a in ARTICLES:
    for _t in _a.get("tags", []):
        _TAG_INDEX.setdefault(_t.lower(), []).append(_a["id"])


# Keyword → tag mapping for the citation matcher
KEYWORD_TAGS: Dict[str, List[str]] = {
    "luteal": ["luteal"],
    "follicular": ["follicular"],
    "ovulatory": ["ovulatory"],
    "ovulation": ["ovulation", "bbt"],
    "menstrual": ["luteal"],  # menstrual context often touches luteal articles
    "pcos": ["pcos"],
    "endo": ["endo", "endometriosis"],
    "endometrios": ["endo", "endometriosis"],
    "adenomyosis": ["adenomyosis"],
    "fibroid": ["fibroids"],
    "thyroid": ["thyroid"],
    "perimenopause": ["perimenopause"],
    "menopause": ["menopause"],
    "bbt": ["bbt"],
    "basal body": ["bbt"],
    "hrv": ["hrv"],
    "heart rate variability": ["hrv"],
    "sleep": ["sleep"],
    "rem": ["rem"],
    "deep sleep": ["deep sleep"],
    "screen": ["screen time", "led", "blue light"],
    "blue light": ["blue light", "led"],
    "melatonin": ["melatonin"],
    "morning light": ["morning light", "sunlight"],
    "sunlight": ["sunlight", "morning light"],
    "circadian": ["circadian"],
    "estrogen": ["estrogen"],
    "progesterone": ["progesterone"],
    "glucose": ["glucose", "insulin"],
    "insulin": ["insulin"],
    "protein": ["protein"],
    "magnesium": ["magnesium"],
    "omega": ["omega-3"],
    "vagal": ["vagus"],
    "vagus": ["vagus"],
    "cruciferous": ["cruciferous"],
    "training": ["training"],
    "resistance": ["resistance training"],
    "strength": ["strength"],
    "anticoagulant": ["anticoagulants", "blood thinners"],
    "blood thinner": ["blood thinners", "anticoagulants"],
    "heavy bleeding": ["heavy bleeding", "menorrhagia"],
    "lunar": ["lunar", "moon"],
    "moon": ["moon", "lunar"],
    "cycle length": ["cycle length", "variation"],
    "bone": ["bone density"],
    "inositol": ["inositol"],
    "apnea": ["sleep apnea"],
    # Sprint 7 — Vault Master Directive keyword bindings.
    "plant-based": ["plant_based"],
    "plant based": ["plant_based"],
    "vegan": ["plant_based"],
    "barnard": ["barnard", "pcrm"],
    "pcrm": ["pcrm"],
    "fiber": ["fiber", "dietary fiber"],
    "shbg": ["shbg"],
    "estrogen dominance": ["estrogen dominance", "estrogen"],
    "heavy flow": ["heavy flow", "heavy bleeding"],
    "alkaline": ["alkaline_living", "alkaline"],
    "dr sebi": ["dr sebi", "alkaline_living"],
    "sea moss": ["sea moss", "alkaline_living"],
    "burdock": ["burdock", "alkaline_living"],
    "sarsaparilla": ["sarsaparilla", "alkaline_living"],
    "fluorine iron": ["fluorine iron", "iron"],
    "iron": ["iron", "ferritin"],
    "mariandina": ["mariandina"],
    "ginkgo": ["ginkgo biloba", "ginkgo"],
    "antioxidant": ["antioxidant"],
    "pelvic": ["pelvic circulation", "uterine stagnation"],
    "h. pylori": ["h_pylori", "h pylori"],
    "h pylori": ["h_pylori", "h pylori"],
    "sibo": ["sibo"],
    "celiac": ["celiac"],
    "gluten": ["celiac", "gluten"],
    "stomach acid": ["stomach acid", "hypochlorhydria"],
    "vitamin d": ["vitamin d"],
    "villi": ["intestinal villi"],
    "malabsorption": ["malabsorption"],
    "lh surge": ["lh surge", "hpo axis"],
    "fsh": ["fsh", "hpo axis"],
    "follicle-stimulating": ["fsh", "hpo axis"],
    "luteinizing": ["lh surge", "hpo axis"],
    "endometrium": ["endometrium"],
    "corpus luteum": ["corpus luteum"],
    "hpo": ["hpo axis"],
    "hpo axis": ["hpo axis"],
    "endocrinology": ["endocrinology", "hpo axis"],
    "hyperestrogenism": ["hyperestrogenism", "estrogen"],
    "liver clearance": ["liver clearance"],
    "hormone binding": ["hormone binding", "shbg"],
    "cancer project": ["cancer project", "pcrm"],
}


def _text_tags(t: str) -> Set[str]:
    tags: Set[str] = set()
    for keyword, kw_tags in KEYWORD_TAGS.items():
        if keyword in t:
            tags.update(x.lower() for x in kw_tags)
    for tag_key in _TAG_INDEX.keys():  # exact tag words typed in the text
        if len(tag_key) > 3 and re.search(r"\b" + re.escape(tag_key) + r"\b", t):
            tags.add(tag_key)
    return tags


_POS_CACHE: Dict[str, int] = {}


def _order_key(kv):
    """Related-article lists: higher score first, ties in the Vault's own order."""
    aid, score = kv
    if not _POS_CACHE:
        _POS_CACHE.update({a["id"]: i for i, a in enumerate(ARTICLES)})
    return (-score, _POS_CACHE.get(aid, 10**6), aid)


def _rank_key(kv):
    """Vault material for Solis's prompt: higher score first; on a tie, an
    article with a citation first (Solis must cite), then the Vault's order. Ties used to fall to set/hash order, which changed
    from one server restart to the next."""
    aid, score = kv
    if not _POS_CACHE:
        _POS_CACHE.update({a["id"]: i for i, a in enumerate(ARTICLES)})
    a = by_id(aid) or {}
    return (-score, 0 if a.get("citation") else 1, _POS_CACHE.get(aid, 10**6), aid)


def find_related_articles(text: str, profile_tags: Optional[List[str]] = None, limit: int = 3,
                          focus: str = "") -> List[Dict]:
    """Deterministic topic matcher for "Show me the science".

    Ranking: tags in `focus` (the user's own question) weigh 4, tags in
    `text` (e.g. the reply) weigh 2, profile-context tags weigh 1. When the
    question or reply names a topic, articles matched only by profile tags
    are dropped, so a heart question never surfaces an unrelated sleep or
    adaptogen card just because of her profile.
    """
    if not text and not focus:
        return []
    focus_tags = _text_tags((focus or "").lower())
    text_tags = _text_tags((text or "").lower())
    prof_tags = {pt.lower() for pt in (profile_tags or []) if pt}
    scored: Dict[str, int] = {}
    topical: Set[str] = set()
    for weight, tags in ((4, focus_tags), (2, text_tags), (1, prof_tags)):
        for tag in tags:
            for aid in _TAG_INDEX.get(tag, []):
                scored[aid] = scored.get(aid, 0) + weight
                if weight > 1:
                    topical.add(aid)
    if topical:
        scored = {aid: s for aid, s in scored.items() if aid in topical}
    elif focus:
        return []  # the question names no Vault topic: show no unrelated science
    if not scored:
        return []
    ranked = sorted(scored.items(), key=_order_key)[:limit]
    stubs = []
    for aid, _ in ranked:
        a = by_id(aid)
        if a:
            stubs.append({
                "id": a["id"],
                "title": a["title"],
                "category": a["category"],
                "summary": a["summary"],
            })
    return stubs


# ---------------------------------------------------------------------------
# Sprint 3 — RAG-style Vault context retrieval for live chat injection
# ---------------------------------------------------------------------------
# Returns FULL article bodies (not just stubs) so the Claude system prompt
# can splice them in as `RELEVANT VAULT MATERIAL`. Token-bounded by char
# count to keep the splice under ~1.5k tokens (≈6000 chars at 4 chars/token).
#
# The matcher is the same deterministic keyword/tag index used by the
# citation chips; we just hydrate the matches with body + citation text
# instead of the short summary stubs.

# Approx 6000 chars ≈ 1.5k tokens (4 chars/token English heuristic).  The
# splice ALSO carries 80–120 chars of structural overhead per article, so
# we leave headroom by aiming at 5000 chars for body text and 3 articles
# maximum.
_VAULT_RAG_CHAR_BUDGET = 5000
_VAULT_RAG_ARTICLE_LIMIT = 3


# ---------------------------------------------------------------------------
# Everyday phrases -> clinical Vault tags, so chat finds the science when a
# user says "problems with my eggs" or "brain fog" rather than "oocyte" or
# "cognition". Patterns are whole-word regexes; targets are existing tags.
# ---------------------------------------------------------------------------
LAYPERSON_PHRASES: List[tuple] = [
    (r"\beggs?\b|egg quality|ovarian reserve|\bamh\b", ["egg quality", "oocyte", "fertility", "pre-conception", "coq10"]),
    (r"brain fog|foggy|can'?t (?:think|focus|concentrate)|forgetful|memory", ["cognition", "mood"]),
    (r"\bcramp(?:s|ing)?\b|period pain|painful periods?", ["cramps", "dysmenorrhea", "prostaglandins", "pain"]),
    (r"(?:period|cycle) (?:is |was )?(?:late|early|irregular)|late period|irregular (?:periods?|cycles?)|cycle length|how long (?:is|should) my cycle",
     ["cycle length", "variation", "regularity", "normal cycle"]),
    (r"hot (?:flush|flash)(?:es)?|night sweats", ["menopause"]),
    (r"can'?t sleep|insomnia|waking (?:up )?(?:at night|at 3)|sleep(?:ing)? badly", ["sleep", "luteal insomnia", "sleep architecture"]),
    (r"bloat(?:ed|ing)?|puffy|water weight|swollen", ["fluid retention", "water retention", "aldosterone"]),
    (r"heavy (?:periods?|flow|bleeding)|flooding|soaking through", ["heavy bleeding", "heavy flow", "iron", "ferritin"]),
    (r"\btired\b|exhausted|fatigue|no energy", ["iron", "ferritin", "recovery"]),
    (r"anxious|anxiety|stressed|on edge|wired", ["cortisol", "vagal tone", "hrv", "parasympathetic"]),
    (r"sugar cravings?|craving (?:sugar|carbs)|blood sugar", ["cravings", "glucose", "insulin"]),
    (r"bleeding gums|gums? (?:bleed|sore)", ["gingival", "gums"]),
    (r"headaches? before|allerg(?:y|ies|ic) (?:flare|worse)", ["histamine", "mast cell"]),
    (r"\bmoody\b|mood swings|low mood|irritable", ["mood", "pms", "pmdd", "serotonin"]),
]
_LAYPERSON_RE = [(re.compile(p, re.I), tags) for p, tags in LAYPERSON_PHRASES]


def layperson_tags(text: str) -> List[str]:
    """Clinical tags implied by everyday wording in `text`."""
    out: List[str] = []
    for rx, tags in _LAYPERSON_RE:
        if rx.search(text or ""):
            out.extend(tags)
    return out


def retrieve_vault_context(
    text: str,
    profile_tags: Optional[List[str]] = None,
    char_budget: int = _VAULT_RAG_CHAR_BUDGET,
    article_limit: int = _VAULT_RAG_ARTICLE_LIMIT,
) -> List[Dict]:
    """RAG-style retrieval. Returns up to `article_limit` Vault articles
    (full body + citation) whose keyword/tag matches scored highest against
    the user's message. Empty list when no signal is detected — caller then
    omits the splice block entirely so we don't burn tokens on noise."""
    if not text:
        return []
    t = text.lower()
    scored: Dict[str, int] = {}
    matched_tags: Set[str] = set()
    for tags in layperson_tags(t):
        matched_tags.add(tags)
    for keyword, tags in KEYWORD_TAGS.items():
        if keyword in t:
            for tag in tags:
                matched_tags.add(tag)
    for pt in profile_tags or []:
        if pt:
            matched_tags.add(pt.lower())
    # Direct tag match — user may have typed an exact tag word ("magnesium",
    # "circadian") that isn't in KEYWORD_TAGS but IS in our tag index.
    for tag_key in _TAG_INDEX.keys():
        if tag_key in t:
            matched_tags.add(tag_key)
    for tag in matched_tags:
        for aid in _TAG_INDEX.get(tag.lower(), []):
            scored[aid] = scored.get(aid, 0) + 1
    if not scored:
        return []
    ranked = sorted(scored.items(), key=_rank_key)
    out: List[Dict] = []
    used_chars = 0
    for aid, _score in ranked:
        if len(out) >= article_limit:
            break
        a = by_id(aid)
        if not a:
            continue
        # The card's own Section 2 (hand-written where the stored body was a
        # placeholder) and its checked source, so chat quotes what the card says.
        from vault_schema import article_profile as _ap
        body = _ap(a).get("mechanisms") or a.get("body") or a.get("summary") or ""
        if len(body) > 1800:
            body = body[:1800].rsplit(" ", 1)[0] + "…"
        entry = {
            "id": a["id"],
            "title": a["title"],
            "category": a["category"],
            "summary": a.get("summary", ""),
            "body": body,
            "citation": a.get("citation"),
            "citation_url": a.get("citation_url"),
            "source_label": a.get("source_label"),
        }
        entry_chars = (
            len(entry["title"]) + len(entry["category"]) +
            len(entry["body"]) + len(entry.get("citation") or "")
        )
        if used_chars + entry_chars > char_budget and out:
            # Keep at least one article even if oversized; otherwise stop.
            break
        out.append(entry)
        used_chars += entry_chars
    return out
