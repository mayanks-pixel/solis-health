"""cycle_engine.py — predictive calculations and Infradian track arrays.

Pure, stateless helpers extracted from server.py during the Phase-13 refactor.
No DB I/O, no FastAPI, no LLM calls — every function takes plain inputs and
returns plain outputs.  Profile / Biometric are forward-referenced via
``from __future__ import annotations`` so this module has zero runtime
dependency on the Pydantic models declared in server.py — that breaks an
otherwise circular import.

Public surface (snake_case):
  * `moon_phase(d)`                          — synodic phase from a reference new moon
  * `phase_for_day(day_of_cycle, ...)`       — Track A/B phase resolution
  * `briefing(...)`                          — legacy LLM-shaped briefing
  * `cycle_index_and_track(...)`             — Phase-5.2 Track A/B math
  * `vulnerability_flags(...)`               — Phase-5.4 histamine + estrobolome
  * `ancestry_addendum(...)`                 — Phase-5.3 ancestry guidance
  * `deterministic_briefing(...)`            — Phase-5.1 / 5.5 local briefing
  * `profile_tags(...)`                      — tag set for related-article search
"""
from __future__ import annotations

import math
import random
import re
import unicodedata
from datetime import date as date_cls, datetime, timedelta, timezone
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

if TYPE_CHECKING:  # pragma: no cover — type-only imports
    from server import Biometric, Profile


# ---------------------------------------------------------------------------
# Astronomical helpers
# ---------------------------------------------------------------------------
# Mean synodic month (new moon to new moon), in days, and a known new moon
# used as the reference epoch.  `frontend/src/lib/moon.ts` carries the same
# two constants and the same bucket edges -- the two MUST agree, or the
# Today card and the moon timeline strip name different phases for one day.
SYNODIC_MONTH = 29.530588853
_NEW_MOON_EPOCH = datetime(2000, 1, 6, 18, 14, tzinfo=timezone.utc)


def moon_phase(d: date_cls) -> Dict[str, Any]:
    """Synodic moon phase for `d` (UTC date).

    Replaces Conway's approximation, which was systematically ~4 days fast:
    measured against the true synodic age it ran +3.3 to +5.3 days wrong on
    every date tested across 2023-2027, so September 2026's new moon (the
    11th) was reported on the 6th-9th.  This computes the lunar age directly
    from a reference new moon instead, which is accurate to well under a day
    and agrees with the client-side engine in `src/lib/moon.ts`.
    """
    noon = datetime(d.year, d.month, d.day, 12, tzinfo=timezone.utc)
    age = ((noon - _NEW_MOON_EPOCH).total_seconds() / 86400.0) % SYNODIC_MONTH
    # The eight names are arcs CENTRED on their event, so "New Moon" wraps:
    # it owns the last ~1.85 days of the old cycle as well as the first
    # ~1.85 of the new one. Forgetting the wrap mislabels the two days
    # before every new moon as "Waning Crescent".
    if age < 1.84566 or age >= SYNODIC_MONTH - 1.84566:
        name = "New Moon"
    elif age < 5.53699:
        name = "Waxing Crescent"
    elif age < 9.22831:
        name = "First Quarter"
    elif age < 12.91963:
        name = "Waxing Gibbous"
    elif age < 16.61096:
        name = "Full Moon"
    elif age < 20.30228:
        name = "Waning Gibbous"
    elif age < 23.99361:
        name = "Last Quarter"
    else:
        name = "Waning Crescent"
    # Illuminated fraction of the disc, 0-100.
    illumination = round((1 - math.cos(2 * math.pi * age / SYNODIC_MONTH)) / 2 * 100)
    return {"age_days": round(age, 2), "phase": name, "illumination": illumination}


# ---------------------------------------------------------------------------
# Sprint 8 — "Awaiting Entry" baseline (last_period_start was skipped)
# ---------------------------------------------------------------------------
AWAITING_ENTRY_PHASE: Dict[str, Any] = {
    "phase": "uninitialized",
    "label": "Awaiting Entry",
    "color": "#A39E99",
    "description": "Log your last period to begin tracking.",
}


NON_BLEEDING_STAGES = ("menopause", "no_periods")


def menstrual_length(profile: "Profile") -> int:
    """Days of bleeding in a period: 5, 7 on anticoagulants, at least 6 in
    perimenopause."""
    n = 7 if profile.pharma.anticoagulants else 5
    if profile.life_stage == "perimenopause":
        n = max(n, 6)
    return n


def has_hysterectomy(profile: "Profile") -> bool:
    """Hysterectomy can be recorded under pathology (legacy) or the Profile
    tab's Surgical toggles; either one counts."""
    surgical = getattr(profile, "surgical", None)
    return bool(getattr(profile.pathology, "hysterectomy", False) or getattr(surgical, "hysterectomy", False))


def is_on_hrt(profile: "Profile") -> bool:
    """HRT via the legacy pharma selector or the Profile tab's HRT toggle."""
    surgical = getattr(profile, "surgical", None)
    return bool(getattr(profile.pharma, "hrt", "none") != "none" or getattr(surgical, "hrt_active", False))


def is_non_bleeding(profile: "Profile") -> bool:
    """No natural bleed to log: menopause, continuous baseline, hysterectomy
    or amenorrhea."""
    return bool(
        profile.life_stage in NON_BLEEDING_STAGES
        or has_hysterectomy(profile)
        or getattr(profile, "identity_mode", "default") == "transition_amenorrhea"
        or getattr(profile.pathology, "hypothalamic_amenorrhea", False)
    )


def is_cycle_uninitialized(profile: "Profile") -> bool:
    """True when the cycle engine should sit in 'Awaiting Entry' baseline.

    Conditions (ALL must hold):
      * The user is on a cycle-bearing track (active_reproductive /
        perimenopause), NOT menopause / hysterectomy / amenorrhea / on HRT
        — those paths are already handled by the existing `no_cycle` /
        `suppress_cycle_ui` overlays.
      * `profile.last_period_start` is missing OR malformed.

    Sprint 8 contract: never fabricate Day-N, cycle-#, or track when this
    predicate returns True. Returning the AWAITING_ENTRY_PHASE sentinel
    keeps the math layer honest and lets the dashboard / briefing / LLM
    render a single, consistent empty state.
    """
    if profile.life_stage in NON_BLEEDING_STAGES:
        return False
    if getattr(profile, "identity_mode", "default") == "transition_amenorrhea":
        return False
    if has_hysterectomy(profile):
        return False
    if getattr(profile.pathology, "hypothalamic_amenorrhea", False):
        return False
    if is_on_hrt(profile):
        return False
    lps = profile.last_period_start
    if not lps:
        return True
    try:
        datetime.strptime(lps, "%Y-%m-%d").date()
    except Exception:
        return True
    return False


AWAITING_ENTRY_BRIEFING: str = (
    "Since we haven't set your last cycle date yet, I'm waiting for your signal. "
    "Whenever you're ready, tap 'Log Today' on your dashboard so we can accurately "
    "map out your unique biological rhythm together."
)


# ---------------------------------------------------------------------------
# Cycle-phase resolution
# ---------------------------------------------------------------------------
def phase_for_day(day_of_cycle: int, cycle_len: int, profile: "Profile") -> Dict[str, Any]:
    """Resolve menstrual / follicular / ovulatory / luteal phase for a single day.

    Menopause returns a fixed "baseline" sentinel so the UI can collapse cycle
    chrome.  PCOS extends the ovulatory window by +2 days; anticoagulants
    extend the menstrual baseline; perimenopause raises a 6-day floor on the
    menstrual baseline.
    """
    if profile.life_stage in NON_BLEEDING_STAGES:
        return {
            "phase": "baseline",
            "label": "Baseline Tracking",
            "color": "#A39E99",
            "description": "Cycle prediction is disabled. Focus on longevity, sleep, and symptom tracking.",
        }

    ov_extra = 2 if profile.pathology.pcos else 0
    menstrual_len = menstrual_length(profile)

    ov_day = round(cycle_len - 14)
    if ov_day < 10:
        ov_day = 10

    if day_of_cycle <= menstrual_len:
        return {"phase": "menstrual", "label": "Menstrual", "color": "#C26A5A",
                "description": "Your body is resetting. Honor low energy and prioritize rest and iron-rich foods."}
    if day_of_cycle < ov_day - 2:
        return {"phase": "follicular", "label": "Follicular", "color": "#E0E4CE",
                "description": "Estrogen rising. Optimal window for high-intensity training and creative collaboration."}
    if day_of_cycle <= ov_day + 1 + ov_extra:
        return {"phase": "ovulatory", "label": "Ovulatory", "color": "#D4AF37",
                "description": "Peak vitality. Communication, collaboration, and confidence are amplified."}
    return {"phase": "luteal", "label": "Luteal", "color": "#8C6A5D",
            "description": "Progesterone dominant. Shift to deep solo-focus and gentle recovery as you approach menstrual."}


# ---------------------------------------------------------------------------
# Track A/B parallel-cycle indexing  (Phase 5.2)
# ---------------------------------------------------------------------------
def cycle_index_and_track(profile: "Profile", today: date_cls) -> Dict[str, Any]:
    """`cycle_index = floor(days_since_anchor / cycle_len) + 1`.

    Odd-indexed cycles ride Track A; even-indexed ride Track B.  Solis
    compares the *current* cycle against the cycle two steps back (same
    track) instead of the immediate previous month — eliminating spurious
    track-A-vs-track-B noise.
    """
    lps = profile.last_period_start
    cycle_len = max(int(profile.cycle_avg_length or 28), 21)
    # Sprint 8 — Awaiting Entry contract. When no anchor exists we MUST
    # return null indices rather than a fabricated cycle #1 (A track), so
    # the dashboard / briefing / LLM never render a phantom Day-N reading.
    if not lps:
        return {"cycle_index": None, "track": None, "parallel_index": None}
    try:
        anchor = datetime.strptime(lps, "%Y-%m-%d").date()
    except Exception:
        return {"cycle_index": None, "track": None, "parallel_index": None}
    days = max((today - anchor).days, 0)
    idx = days // cycle_len + 1
    # The rigid odd/even "A/B track" (assumed strict left-right ovarian
    # alternation) is retired: ovulation side is now a probability built
    # from the user's own mittelschmerz logs (see ovulation_side_estimate).
    return {
        "cycle_index": idx,
        "track": None,
        "parallel_index": None,
    }


# Phase-keyed sign-offs — one is drawn at random for each briefing.
PHASE_SIGN_OFFS: Dict[str, List[str]] = {
    "menstrual": [
        "Give yourself permission to rest today.",
        "Honor your body's need for recovery today.",
        "Go gently with yourself today.",
    ],
    "follicular": [
        "Channel that rising energy into something you love today.",
        "A perfect day to plant new seeds and start fresh.",
        "Ride that wave of new focus today.",
    ],
    "ovulatory": [
        "Step fully into your power today.",
        "Your magnetism is high—use it to your advantage.",
        "A beautiful day to connect and share your voice.",
    ],
    "luteal": [
        "Focus on what grounds you today.",
        "Honor your boundaries and protect your peace today.",
        "Keep things simple and structured today.",
    ],
}

MITTELSCHMERZ_SIDES = ("left", "right", "both", "none")
SIDE_MIN_CYCLES = 3  # cycles with a logged side before the briefing mentions it


def ovulation_side_estimate(
    logs: List[Dict[str, Any]], anchor_iso: Optional[str], cycle_len: int
) -> Dict[str, Any]:
    """Probabilistic ovulation-side model from logged mittelschmerz.

    Each past cycle contributes its most recent logged side (left / right;
    "both" counts half to each; "none" is ignored). Probabilities use
    Laplace smoothing, so with little data they stay near 50/50 instead of
    asserting a side — biology varies and is not a strict alternation.
    """
    out: Dict[str, Any] = {"cycles_logged": 0, "p_left": 0.5, "p_right": 0.5, "lean": None}
    if not anchor_iso:
        return out
    try:
        anchor = datetime.strptime(anchor_iso, "%Y-%m-%d").date()
    except Exception:
        return out
    per_cycle: Dict[int, Tuple[str, str]] = {}
    for lg in logs:
        side = (lg.get("mittelschmerz_side") or "").lower()
        if side not in ("left", "right", "both"):
            continue
        try:
            d = datetime.strptime(lg["date"], "%Y-%m-%d").date()
        except Exception:
            continue
        cyc = (d - anchor).days // max(cycle_len, 21)
        if cyc not in per_cycle or lg["date"] > per_cycle[cyc][0]:
            per_cycle[cyc] = (lg["date"], side)
    left = sum(1.0 if s == "left" else 0.5 if s == "both" else 0.0 for _, s in per_cycle.values())
    right = sum(1.0 if s == "right" else 0.5 if s == "both" else 0.0 for _, s in per_cycle.values())
    n = len(per_cycle)
    p_left = round((left + 1) / (n + 2), 2)
    out.update(cycles_logged=n, p_left=p_left, p_right=round(1 - p_left, 2))
    if n >= SIDE_MIN_CYCLES and abs(p_left - 0.5) >= 0.1:
        out["lean"] = "left" if p_left > 0.5 else "right"
    return out


# ---------------------------------------------------------------------------
# Late-luteal vulnerability flags  (Phase 5.4)
# ---------------------------------------------------------------------------
def vulnerability_flags(profile: "Profile", day_of_cycle: int, cycle_len: int) -> List[Dict[str, str]]:
    """Histamine + estrobolome late-luteal flags."""
    flags: List[Dict[str, str]] = []
    late_luteal = day_of_cycle >= cycle_len - 3
    if late_luteal:
        if profile.allergy_baseline in ("mild", "moderate", "severe"):
            flags.append({
                "id": "histamine",
                "title": "Histamine vulnerability window",
                "body": (
                    "Late-luteal progesterone drop can sensitize mast cells. Watch for unexplained "
                    "sinus congestion, skin flares, or food sensitivities -- they're physiology, not coincidence."
                ),
            })
        if profile.gut_motility == "sluggish":
            flags.append({
                "id": "estrobolome",
                "title": "Estrobolome reabsorption risk",
                "body": (
                    "Sluggish pre-menstrual gut motility can re-absorb metabolized estrogen via the "
                    "estrobolome. Lean on fiber-dense, liver-supportive foods to keep the clearance pathway moving."
                ),
            })
    return flags


# ---------------------------------------------------------------------------
# Light-touch ancestry overlay  (Phase 5.3 — geo/UV API deferred)
# ---------------------------------------------------------------------------
def ancestry_addendum(profile: "Profile") -> Optional[str]:
    a = profile.ancestry
    if a == "african_caribbean":
        return ("With African/Caribbean ancestry, melanin reduces cutaneous vitamin D synthesis. "
                "At high latitudes in winter, target a verified 1,000–2,000 IU D3 daily; "
                "low D amplifies late-luteal progesterone drops.")
    if a == "south_asian":
        return ("With South Asian ancestry, luteal insulin sensitivity tends to dip. "
                "Order protein before carbohydrate to blunt glucose surges, especially in the second half of the cycle.")
    if a == "east_asian":
        return ("With East Asian ancestry, winter hepatic estrogen clearance can slow. "
                "Lean on cruciferous vegetables to keep the clearance pathway active.")
    return None


# ---------------------------------------------------------------------------
# Briefings
# ---------------------------------------------------------------------------
def is_overnight_fresh(row_date: Any, today_iso: Optional[str]) -> bool:
    """True when a biometrics row can honestly be called "last night": dated
    today or yesterday (Apple Health files an overnight session under the
    evening it began). Same rule as the Today tab's Overnight tiles."""
    if not row_date or not today_iso:
        return False
    try:
        today = date_cls.fromisoformat(str(today_iso)[:10])
        d = date_cls.fromisoformat(str(row_date)[:10])
    except ValueError:
        return False
    return today - timedelta(days=1) <= d <= today


NO_OVERNIGHT_LINE = (
    "No overnight biometrics were recorded for today, so today's guidance is "
    "built on your cycle day and phase."
)


def briefing(profile: "Profile", summary: Dict[str, Any], latest_bio: Optional["Biometric"]) -> str:
    """Legacy briefing — kept for back-compat with anything that imports it."""
    # Phase 2b · privacy-aware name resolution. Honours the title-fallback
    # rule (Mr/Mrs/Ms/Dr → append surname); otherwise uses first_name only.
    from solis_ai import address_name_from_profile
    parts: List[str] = []
    name = address_name_from_profile(profile)
    parts.append(f"Good day to you, {name}." if name else "Good day to you.")
    if profile.life_stage == "menopause":
        parts.append("Today is about steady longevity tracking. Let’s honor your baseline.")
    else:
        day = summary["day_of_cycle"]
        phase = summary["phase"]["label"]
        parts.append(f"You are on Day {day} of your cycle, in your {phase.lower()} phase.")
    if latest_bio and not is_overnight_fresh(latest_bio.date, summary.get("today")):
        parts.append(NO_OVERNIGHT_LINE)
        latest_bio = None
    if latest_bio:
        # Biometric fields are Optional -- a metric the device never reported is
        # None, NOT a number. Build the sentence from what actually exists so we
        # never state a reading the user does not have.
        heart_bits: List[str] = []
        if latest_bio.rhr is not None:
            heart_bits.append(f"your resting heart rate was {latest_bio.rhr} bpm")
        if latest_bio.hrv is not None:
            heart_bits.append(f"HRV was around {round(latest_bio.hrv)} ms")
        sleep_bits: List[str] = []
        if latest_bio.sleep_total is not None:
            sleep_bits.append(f"{round(latest_bio.sleep_total,1)}h of sleep")
        if latest_bio.sleep_deep is not None:
            sleep_bits.append(f"{round(latest_bio.sleep_deep,1)}h of it deep")
        if heart_bits or sleep_bits:
            sentence = "Overnight, "
            if heart_bits:
                sentence += " and ".join(heart_bits)
            if sleep_bits:
                sentence += (" and you logged " if heart_bits else "you logged ") + " -- ".join(sleep_bits)
            parts.append(sentence.rstrip(".") + ".")
        if (latest_bio.screen_time_pre_bed or 0) > 1.0:
            parts.append(
                f"You had {round(latest_bio.screen_time_pre_bed,1)}h of screen exposure before bed -- this likely suppressed melatonin and shallow-shifted your REM."
            )
    if profile.pathology.endometriosis or profile.pathology.adenomyosis:
        if summary.get("phase", {}).get("phase") in ("luteal", "menstrual"):
            parts.append("Given your inflammatory profile, today is a higher-vulnerability window for pelvic discomfort -- favor anti-inflammatory choices and vagal down-regulation.")
    if profile.pathology.pcos and summary.get("phase", {}).get("phase") == "ovulatory":
        parts.append("With PCOS, LH surges can read as prolonged or false -- we lean on your passive temperature shift rather than calendar counting.")
    parts.append("Let’s prioritize gentle, intentional choices today.")
    return " ".join(parts)


def deterministic_briefing(
    profile: "Profile",
    summary: Dict[str, Any],
    latest_bio: Optional["Biometric"],
) -> str:
    """Phase-5.1 + 5.5 — local, zero-LLM briefing.

    Refuses to invent biometric values unless real wearable telemetry has
    been synced (`profile.biometrics_linked` AND `latest_bio.source` is one
    of healthkit/health_connect/wearable).
    """
    parts: List[str] = []
    # Phase 2b · privacy-aware name resolution. Honours the title-fallback
    # rule (Mr/Mrs/Ms/Dr → append surname); otherwise uses first_name only.
    from solis_ai import address_name_from_profile
    name = address_name_from_profile(profile)

    # Sprint 8 — Awaiting Entry hard contract.  When the cycle engine is
    # uninitialised we emit the exact "Expert Sister" fallback and stop;
    # we do NOT layer day-of-cycle, cycle-index, biometric, or wearable
    # narrative on top of it.
    if summary.get("cycle_uninitialized"):
        opener = f"Good day to you, {name}." if name else "Good day to you."
        return f"{opener} {AWAITING_ENTRY_BRIEFING}"

    parts.append(f"Good day to you, {name}." if name else "Good day to you.")

    on_hrt = is_on_hrt(profile)
    no_cycle = is_non_bleeding(profile) or on_hrt

    im = profile.identity_mode
    if has_hysterectomy(profile):
        parts.append("Tracking pelvic recovery, longevity baselines, and ovarian function -- no menstrual calendar today.")
    elif on_hrt:
        hrt_label = "" if profile.pharma.hrt == "none" else profile.pharma.hrt.replace("_", " ") + " "
        parts.append(f"You're on {hrt_label}HRT -- Solis is monitoring medication response, sleep architecture, temperature regulation, and metabolic stability rather than a natural cycle.")
    elif no_cycle:
        parts.append("Today is about steady longevity tracking -- sleep, neurochemistry, and baseline metabolism.")
    elif im == "childfree":
        parts.append(f"You're on day {summary['day_of_cycle']} of your systemic baseline. No fertility framing today -- let's focus on performance and recovery.")
    elif im == "contraceptive_iud":
        day = summary["day_of_cycle"]
        parts.append(f"Day {day} of your hormonally-modulated cycle. Tracking systemic signals -- mood, migraines, energy, skin -- rather than ovulation.")
    else:
        day = summary["day_of_cycle"]
        phase = summary["phase"]["label"]
        parts.append(f"You're on Day {day}, in your {phase.lower()} phase.")
        side = summary.get("ovulation_side") or {}
        if side.get("lean"):
            pct = round(100 * (side["p_left"] if side["lean"] == "left" else side["p_right"]))
            parts.append(
                f"Across {side['cycles_logged']} logged cycles your mid-cycle twinges lean {side['lean']} "
                f"(about {pct}%) -- a gentle likelihood, not a rule; bodies vary."
            )

    real_source = bool(latest_bio and (latest_bio.source or "").lower() in {"healthkit", "health_connect", "wearable"})
    # An older row is not "overnight": the Today tiles show the waiting card
    # then, and the briefing must not read old numbers out as last night's.
    if (
        profile.biometrics_linked and real_source and latest_bio is not None
        and not is_overnight_fresh(latest_bio.date, summary.get("today"))
    ):
        parts.append(NO_OVERNIGHT_LINE)
    elif profile.biometrics_linked and real_source and latest_bio is not None:
        # Phase 14d-Final Sprint C · Action Item 1 — postpartum sleep wiring.
        # For infant caregivers, fragmented sleep is biological reality, not
        # a clinical anomaly. The engine surfaces validation copy instead of
        # the standard "low sleep" warning shape.
        sleep_target, sleep_alarm = postpartum_sleep_weight(profile)
        # Optional: None means the device never reported sleep for this day.
        # It must NOT collapse to 0.0 -- a missing reading would then read as a
        # sleepless night and fire the low-sleep / fragmented-night copy.
        sleep_h = (
            round(latest_bio.sleep_total, 1) if latest_bio.sleep_total is not None else None
        )
        is_postpartum_caregiver = bool(
            getattr(profile, "caregiver", False)
            and getattr(profile, "dependents_age_range", "none") == "infant_toddler_0_5"
        )
        # Every metric is Optional now, so the overnight sentence is assembled
        # from what the device actually sent. Stating a reading the user does
        # not have is exactly the "same generic numbers every day" bug.
        overnight_bits: List[str] = []
        if latest_bio.rhr is not None:
            overnight_bits.append(f"your resting heart rate was {latest_bio.rhr} bpm")
        if latest_bio.hrv is not None:
            overnight_bits.append(f"HRV was around {round(latest_bio.hrv)} ms")
        if sleep_h is not None:
            overnight_bits.append(f"you logged {sleep_h}h of sleep")
        if overnight_bits:
            if len(overnight_bits) == 1:
                body = overnight_bits[0]
            else:
                body = ", ".join(overnight_bits[:-1]) + ", and " + overnight_bits[-1]
            parts.append(f"Overnight, {body}.")
        else:
            parts.append(
                "Your wearable is linked, but no readings have come through for today yet -- "
                "Solis is working from your logged inputs and cycle baseline until they do."
            )
        if sleep_h is not None and is_postpartum_caregiver and sleep_h < sleep_target:
            if sleep_h <= sleep_alarm:
                parts.append(
                    "That's a fragmented night by the numbers -- and entirely expected biology at this stage of caregiving. "
                    "Solis isn't going to flag this as insomnia. You're holding a small human together; your system is doing what it was built to do."
                )
            else:
                parts.append(
                    "Short, broken sleep is the honest reality of caring for a little one. "
                    "Solis is reading this as logical, not alarming -- we'll prioritise gentle recovery cues, not sleep-hygiene lectures."
                )
        elif (
            sleep_h is not None
            and not is_postpartum_caregiver
            and sleep_h
            and sleep_h < sleep_alarm
        ):
            parts.append(
                "That's well below your usual baseline -- protect your pace today wherever you can."
            )
    else:
        parts.append(
            "To increase the biometric accuracy of your daily briefing by up to 80%, link your wearable device telemetry -- "
            "until then, Solis works from your logged inputs and cycle baseline only."
        )

    phase_id = summary.get("phase", {}).get("phase")
    # Phase 14c — NO PRESUMPTION RULE: removed the auto-fired "you may feel
    # pelvic discomfort" / "you may have LH false positives" sentences that
    # fired purely off pathology + phase.  Symptom validation is now a
    # response to logged symptoms, never a phase-driven opening narrative.
    # The chat layer still consults pathology when SHE names a symptom.

    for f in summary.get("vulnerability_flags", []):
        parts.append(f["body"])

    anc = ancestry_addendum(profile)
    if anc and phase_id in ("luteal", "menstrual"):
        parts.append(anc)

    # Dynamic, phase-tailored sign-off (random draw). Users without a natural
    # cycle (HRT, menopause, hysterectomy…) keep the neutral closing line.
    phase_offs = PHASE_SIGN_OFFS.get(phase_id or "") if not no_cycle else None
    parts.append(random.choice(phase_offs) if phase_offs else "Let's prioritize gentle, intentional choices today.")
    return " ".join(parts)


# ---------------------------------------------------------------------------
# Sun Battery — Vitamin D synthesis target by Fitzpatrick × UV  (Phase 14b)
# ---------------------------------------------------------------------------
# Peer-reviewed reference: Webb & Engelsen (2006) "Calculated Ultraviolet
# Exposure Levels for a Healthy Vitamin D Status".  Skin types I-II reach
# the daily target in ~10-15 min at UV 5; VI requires 3-6x that.  We
# normalise to "minutes of effective UV ≥ 3 to fill the cellular sun
# battery" and clamp so cloudy / winter days don't drag forever.

_FITZPATRICK_BASE_MIN_AT_UV5 = {
    "I": 8,
    "II": 12,
    "III": 18,
    "IV": 25,
    "V": 35,
    "VI": 55,
}


def daily_sun_battery_target_minutes(
    fitzpatrick: str,
    uv_index: float,
    seasonal_max_uv: Optional[float] = None,
) -> int:
    """Return the minutes of effective UV exposure needed to fill the
    daily Vitamin D "sun battery" for this skin tone at the given UV.

    `uv_index` ≤ 1 → battery cannot fill today (returns a large sentinel
    so the frontend never says "you've reached 100%" on a dark day).
    Caller should treat anything > 240 as "not chargeable today".

    Phase 14d-Final Sprint B · Safeguard 4 (Fitzpatrick Seasonal Maxima):
    when `seasonal_max_uv` is provided AND below the canonical reference
    of UV 5, we scale the *base* requirement down so a high-latitude winter
    user can still achieve a 100% sun-battery charge.  Without this, a
    Stockholm December user (max UV ~1.5) would have a target of 60+ min
    that's effectively unachievable.
    """
    base = _FITZPATRICK_BASE_MIN_AT_UV5.get(fitzpatrick.upper(), 18)
    if uv_index <= 0.5:
        return 999  # not chargeable today
    # Seasonal anchor — scale the base requirement to the seasonal ceiling.
    if seasonal_max_uv is not None and seasonal_max_uv > 0.5 and seasonal_max_uv < 5.0:
        base = max(5, int(round(base * (seasonal_max_uv / 5.0))))
    # Linear scaling — UV 5 is the reference, UV 10 halves the time, UV 1 quintuples it.
    scale = 5.0 / max(uv_index, 0.5)
    minutes = int(round(base * scale))
    # Clamp so the UI never feels punishing.
    return max(5, min(minutes, 240))


def sun_battery_charged(target_minutes: int, accumulated_minutes: float) -> bool:
    """True when the user has reached their daily target."""
    return target_minutes < 999 and accumulated_minutes >= target_minutes


# ---------------------------------------------------------------------------
# Human-translation helpers — never surface raw hPa / UV / mg / IU to the UI
# ---------------------------------------------------------------------------

def translate_barometric_drop_to_human(delta_hpa: float) -> Optional[str]:
    """Translate a 12-hour barometric pressure delta into a peer-level,
    empathetic English sentence.  Returns None when the shift isn't
    significant enough to be worth surfacing.

    Hard rule: callers must NEVER show the raw delta — only this string.
    """
    if delta_hpa >= -2:
        return None
    if delta_hpa >= -4:
        return (
            "There's a soft shift in the air pressure outside this morning -- "
            "some women feel a little extra fluid in their joints or a faint sinus heaviness on days like this."
        )
    if delta_hpa >= -7:
        return (
            "There's a sharp shift in the air pressure outside that can cause natural inner-ear tension, "
            "tiredness, or low-grade headaches -- if you feel a wave of dizziness or fatigue today, your body isn't imagining it."
        )
    return (
        "There's a deep pressure drop in the atmosphere right now -- many women feel inner-ear pressure, vestibular wobble, "
        "or a heavy fluid feeling. Move slowly between positions and let your body settle."
    )


def translate_uv_to_human(uv_index: float) -> str:
    """Translate UV index into a single empathetic English line.  Never
    surface the numeric value to the user."""
    if uv_index < 1:
        return "The sky is dim today -- almost no sun reaching your skin."
    if uv_index < 3:
        return "There's a gentle, low sun outside -- a soft window for a slow walk."
    if uv_index < 6:
        return "There's a steady, present sun outside -- a beautiful window for natural vitality."
    if uv_index < 8:
        return "The sun is strong outside -- your skin is doing real work in shorter exposures."
    return "The sun is very strong outside -- your skin synthesises vitamin D quickly today."


def translate_air_quality_to_human(pm25: float, pm10: float) -> Optional[str]:
    """Translate PM2.5 / PM10 (\u00b5g/m\u00b3) into a peer-level note.  None when air is clean."""
    worst = max(pm25, pm10 / 2.0 if pm10 else 0.0)
    if worst < 12:
        return None
    if worst < 35:
        return (
            "There's a soft haze in the air outside today -- some women feel a slight tightness "
            "in their breathing or sinuses when the air thickens like this."
        )
    if worst < 55:
        return (
            "The air outside is heavier than usual today -- if you notice extra sinus pressure, "
            "shallow breathing, or a faint headache, your body isn't imagining it."
        )
    return (
        "The air outside is unusually thick today -- many women feel chest heaviness, sinus swelling, "
        "or extra fatigue. Move gently and let yourself slow down."
    )


def translate_pollen_index_to_human(grass: float, tree: float, weed: float) -> Optional[str]:
    """Same peer-level phrasing for the Google Universal Pollen Index (0-5
    per type), which is a different scale from grains/m\u00b3."""
    worst = max(grass, tree, weed)
    if worst < 2:
        return None
    if worst < 3:
        return translate_pollen_to_human(50, 0, 0)
    if worst < 4:
        return translate_pollen_to_human(150, 0, 0)
    return translate_pollen_to_human(250, 0, 0)


def translate_pollen_to_human(grass: float, tree: float, weed: float) -> Optional[str]:
    """Translate raw pollen concentration (grains/m\u00b3) into peer-level English.
    None when none of the categories are above the low threshold."""
    worst = max(grass, tree, weed)
    if worst < 20:
        return None
    if worst < 80:
        return (
            "There's a soft scattering of pollen in the air today -- some women feel a hint of "
            "extra sinus congestion or itchy eyes when the trees and grasses are active."
        )
    if worst < 200:
        return (
            "The pollen load outside is high today -- if you feel sinus pressure, watery eyes, "
            "or a histamine wave, your body is responding exactly as it's meant to."
        )
    return (
        "The pollen load outside is very high today -- many women feel sinus heaviness, throat "
        "scratch, or fatigue stacking with their late-luteal histamine baseline. Move gently."
    )


# ---------------------------------------------------------------------------
# PCOS, postpartum, caregiver — track-aware language overlays (Phase 14b)
# ---------------------------------------------------------------------------

def pcos_overlay(profile: "Profile") -> Optional[str]:
    if not profile.pathology.pcos:
        return None
    return (
        "With PCOS, linear 28-to-30-day calendar predictions become unreliable. "
        "Solis is tracking dynamic windows -- focus on metabolic stabilisation, fibre-forward meals, "
        "and morning Lux Hygiene (15 minutes of outdoor light within an hour of waking) to anchor cortisol and your biological rhythms."
    )


def postpartum_caregiver_overlay(profile: "Profile") -> Optional[str]:
    """Postpartum or full-time caregivers ride a decoupled track focused
    on sleep fragmentation and upper-body strain, NOT linear cycle predictions."""
    if not (profile.caregiver and profile.dependents_age_range in {"infant_toddler_0_5"}):
        return None
    return (
        "With an infant at home, linear cycle predictions take a back seat. "
        "Solis is tracking sleep fragmentation, upper-body strain from holding and feeding, and quiet somatic grounding -- "
        "not workplace schedules. Every interrupted hour counts; let yourself rest in micro-windows."
    )


def fasting_overlay(profile: "Profile") -> Optional[str]:
    """When an active fast is logged, suppress nutritional/caloric framing
    entirely and pivot to cortisol-conservation validation."""
    if not getattr(profile, "fasting_active", False):
        return None
    days = max(1, int(getattr(profile, "fasting_day_count", 0) or 1))
    return (
        f"You're on day {days} of an active fast. Solis has suppressed all calorie / nutritional logic. "
        "If you feel a cortisol surge or a wave of irritability in the late luteal phase right now -- "
        "your body isn't failing, it's conserving. Hydrate, slow down, and let yourself feel grounded."
    )
def profile_tags(profile: "Profile", summary: Optional[Dict[str, Any]] = None) -> List[str]:
    tags: List[str] = []
    if profile.life_stage:
        tags.append(profile.life_stage.replace("_", " "))
    tags.extend(k for k, v in profile.pathology.model_dump().items() if v)
    tags.extend(k for k, v in profile.pharma.model_dump().items() if v)
    if summary:
        phase = summary.get("phase", {}).get("phase")
        if phase:
            tags.append(phase)
    return tags



# ---------------------------------------------------------------------------
# Phase 14d-Final Sprint B — Critical Launch Safeguards (shield helpers)
# ---------------------------------------------------------------------------

# Safeguard 1 (Jet Lag) ------------------------------------------------------
def utc_epoch_now() -> int:
    """Single source of truth for somatic entry timestamps. Returns the
    current Unix epoch (seconds, UTC) as an int.  Storing entries this way
    means a user crossing a date line cannot create two "day-of-the-month"
    indices that collide in queries."""
    return int(datetime.now(timezone.utc).timestamp())


def utc_day_index(epoch_seconds: Optional[int] = None) -> int:
    """Linear UTC day index since the Unix epoch — collision-free across
    every time zone.  Use this instead of `datetime.now().date()` whenever
    a unique day identifier is required."""
    if epoch_seconds is None:
        epoch_seconds = utc_epoch_now()
    return epoch_seconds // 86400


# Safeguard 4 (Fitzpatrick Seasonal Maxima) ---------------------------------
def estimate_seasonal_max_uv(recent_uv_samples: List[float]) -> Optional[float]:
    """Given a rolling window of recent UV samples (one entry per sample
    point from the silent environment poller), return the 95th-percentile
    UV as the user's local seasonal ceiling.  None when we don't have
    enough data — caller should fall back to the default UV-5 reference."""
    cleaned = [float(u) for u in recent_uv_samples if isinstance(u, (int, float)) and u > 0]
    if len(cleaned) < 5:
        return None
    cleaned.sort()
    idx = max(0, int(round(len(cleaned) * 0.95)) - 1)
    return cleaned[idx]


# Safeguard 5 (Fasting Clock Reset) -----------------------------------------
def fasting_should_auto_expire(
    fasting_active: bool,
    fasting_day_count: int,
    updated_at: Optional[datetime],
) -> bool:
    """True when a profile's fasting flag is stale and should be cleared.

    Rule: if `fasting_active` has been true with `day_count >= 7` for more
    than 24 hours without a profile update, the user has almost certainly
    finished their fast and forgot to toggle off.  We auto-clear so the
    nutritional vocabulary suppression doesn't run indefinitely."""
    if not fasting_active:
        return False
    if fasting_day_count < 7:
        return False
    if updated_at is None:
        return True
    now = datetime.now(timezone.utc)
    # Tolerate naive datetimes (older Mongo docs) by coercing to UTC.
    if updated_at.tzinfo is None:
        updated_at = updated_at.replace(tzinfo=timezone.utc)
    return (now - updated_at) > timedelta(hours=24)


# Safeguard 7 (Postpartum Caregiver Matrix) ---------------------------------
def postpartum_sleep_weight(
    profile: "Profile",
) -> Tuple[float, float]:
    """Return (sleep_target_h, sleep_alarm_h) tuned for the user's stage.

    Postpartum + infant caregiver = fragmented sleep is expected biology.
    We lower the alarm threshold so the engine doesn't keep flagging
    "low sleep" red, which would be both clinically wrong and emotionally
    discouraging at a tender life stage."""
    is_postpartum_caregiver = bool(
        getattr(profile, "caregiver", False)
        and getattr(profile, "dependents_age_range", "none") == "infant_toddler_0_5"
    )
    if is_postpartum_caregiver:
        # 5.5h target, 4h alarm — accepts fragmented sleep as logical.
        return (5.5, 4.0)
    # Default adult targets.
    return (7.0, 5.5)


# Safeguard 8 (PCOS Linear Engine) ------------------------------------------
def pcos_uses_linear_model(profile: "Profile") -> bool:
    """Predicate the cycle engine consults to switch from a 28/30-day
    modular forecast to a linear date-based extrapolation.  PCOS cycles
    can stretch 60–90 days; modular forecasts under-predict ovulation
    and over-predict bleed onset for these users."""
    return bool(getattr(profile.pathology, "pcos", False))


# ---------------------------------------------------------------------------
# Sprint 5 — Individualised biometric cycle-mapping mathematical contract
# ---------------------------------------------------------------------------
# Four pure-function helpers that upgrade the engine from a calendar grid
# to a personalised biometric mapping engine. Every function is stateless;
# the caller (server.py) handles Mongo I/O. The strict non-predictive
# contraceptive gate is enforced by `assert_non_predictive()` which raises
# on any forbidden key — callers MUST scrub responses before they leave
# the API surface.

_NON_PREDICTIVE_FORBIDDEN_KEYS = (
    "fertile_window_start",
    "fertile_window_end",
    "fertile_window",
    "ovulation_countdown",
    "ovulation_countdown_days",
    "safe_days",
    "unsafe_days",
    "safe_day_chart",
    "contraceptive_window",
    "fertility_window_chart",
)


def assert_non_predictive(payload: Any, path: str = "") -> None:
    """Walk a payload and raise ValueError if any forbidden key is present.
    Recursive over nested dicts and lists. Used as a compile-time gate in
    cycle endpoints (Sprint 5 contraceptive contract)."""
    if isinstance(payload, dict):
        for key, value in payload.items():
            here = f"{path}.{key}" if path else key
            if key in _NON_PREDICTIVE_FORBIDDEN_KEYS:
                raise ValueError(
                    f"Sprint 5 contraceptive contract violation: forbidden "
                    f"key '{here}' surfaced in cycle response."
                )
            assert_non_predictive(value, here)
    elif isinstance(payload, list):
        for i, item in enumerate(payload):
            assert_non_predictive(item, f"{path}[{i}]")


# Equation 1 — Moving-average cycle length calibration.
def rolling_cycle_length_baseline(
    cycle_lengths: List[int],
    fallback: int = 28,
    min_history: int = 3,
    max_history: int = 6,
) -> Dict[str, Any]:
    """Personal moving-average cycle length over the most recent 3-6 cycles.
    Returns mean / variance / stddev / cycles_used / confidence label."""
    clean = [int(c) for c in cycle_lengths if isinstance(c, (int, float)) and 15 <= int(c) <= 90]
    if not clean:
        return {
            "mean_days": int(fallback),
            "raw_mean": float(fallback),
            "variance_days": 0.0,
            "stddev_days": 0.0,
            "cycles_used": 0,
            "confidence": "fallback",
        }
    window = clean[-max_history:]
    n = len(window)
    raw_mean = sum(window) / n
    variance = sum((x - raw_mean) ** 2 for x in window) / n
    stddev = variance ** 0.5
    confidence = "personalised" if n >= min_history else "low_history"
    return {
        "mean_days": int(round(raw_mean)),
        "raw_mean": round(raw_mean, 2),
        "variance_days": round(variance, 2),
        "stddev_days": round(stddev, 2),
        "cycles_used": n,
        "confidence": confidence,
    }


def fluid_phase_window(
    anchor: date_cls,
    target_day: int,
    baseline: Dict[str, Any],
) -> Dict[str, Any]:
    """Fluid target-date range around a phase milestone. Half-width scales
    with the user's variance — steady users see ±1 day, irregular users
    see a true honest spread."""
    stddev = float(baseline.get("stddev_days") or 0.0)
    half_width = int(round(max(1.0, min(4.0, stddev))))
    target_date = anchor + timedelta(days=int(target_day))
    return {
        "start": (target_date - timedelta(days=half_width)).isoformat(),
        "end": (target_date + timedelta(days=half_width)).isoformat(),
        "half_width_days": half_width,
    }


# Equation 2 — Retrospective BBT shift verification.
def verify_bbt_luteal_shift(
    biometrics_descending: List[Dict[str, Any]],
    *,
    baseline_window_days: int = 6,
    sustained_days: int = 3,
    rise_min_c: float = 0.2,
    rise_max_c: float = 0.5,
) -> Optional[Dict[str, Any]]:
    """Retrospective scan for a sustained BBT rise that mathematically
    confirms luteal-phase entry. Returns the entry date + delta metrics on
    success, None when the data doesn't support a verified shift."""
    rows = sorted(
        [r for r in biometrics_descending if float(r.get("bbt") or 0) > 0],
        key=lambda r: r.get("date", ""),
    )
    if len(rows) < baseline_window_days + sustained_days:
        return None
    for i in range(baseline_window_days, len(rows) - sustained_days + 1):
        baseline_rows = rows[i - baseline_window_days:i]
        shift_rows = rows[i:i + sustained_days]
        baseline_mean = sum(float(r["bbt"]) for r in baseline_rows) / baseline_window_days
        per_day_clear = all(
            (float(r["bbt"]) - baseline_mean) >= rise_min_c
            and (float(r["bbt"]) - baseline_mean) <= (rise_max_c + 0.3)
            for r in shift_rows
        )
        if not per_day_clear:
            continue
        shift_mean = sum(float(r["bbt"]) for r in shift_rows) / sustained_days
        delta = shift_mean - baseline_mean
        if delta < rise_min_c:
            continue
        return {
            "luteal_entry_date": str(shift_rows[0].get("date", "")),
            "baseline_bbt_c": round(baseline_mean, 2),
            "shift_bbt_c": round(shift_mean, 2),
            "delta_c": round(delta, 2),
            "sustained_days": sustained_days,
            "confidence": "verified",
        }
    return None


# Equation 3 — Live biometric delta synthesis.
def live_biometric_deltas(
    biometrics_descending: List[Dict[str, Any]],
    *,
    window_days: int = 14,
) -> Optional[Dict[str, Any]]:
    """Today's deltas vs the 14-day rolling baseline for HRV / RHR / sleep
    architecture. Returns None when no usable data exists."""
    rows = [r for r in biometrics_descending if r and r.get("date")]
    if not rows:
        return None
    today_row = rows[0]
    baseline_rows = rows[1:1 + window_days]
    if not baseline_rows:
        return None
    out: Dict[str, Any] = {
        "today": str(today_row.get("date", "")),
        "window_days": window_days,
    }
    any_metric_present = False
    for field in ("hrv", "rhr", "sleep_total", "sleep_deep", "sleep_rem"):
        today_v = float(today_row.get(field) or 0)
        baseline_vals = [float(r.get(field) or 0) for r in baseline_rows if (r.get(field) or 0) > 0]
        if today_v <= 0 or not baseline_vals:
            continue
        baseline_mean = sum(baseline_vals) / len(baseline_vals)
        if baseline_mean <= 0:
            continue
        delta = today_v - baseline_mean
        delta_pct = (delta / baseline_mean) * 100.0
        out[field] = {
            "value": round(today_v, 2),
            "baseline": round(baseline_mean, 2),
            "delta": round(delta, 2),
            "delta_pct": round(delta_pct, 1),
        }
        any_metric_present = True
    if not any_metric_present:
        return None
    return out


def deltas_to_context_block(deltas: Optional[Dict[str, Any]], today_iso: Optional[str] = None) -> str:
    """Render a biometric-delta block for the Solis chat system prompt."""
    if not deltas:
        return ""
    parts: List[str] = []
    label_map = {
        "hrv": ("HRV", "ms"),
        "rhr": ("RHR", "bpm"),
        "sleep_total": ("Sleep total", "h"),
        "sleep_deep": ("Deep sleep", "h"),
        "sleep_rem": ("REM sleep", "h"),
    }
    for field, (label, unit) in label_map.items():
        m = deltas.get(field)
        if not isinstance(m, dict):
            continue
        sign = "+" if m["delta"] >= 0 else ""
        parts.append(
            f"{label} {m['value']}{unit} vs 14d baseline {m['baseline']}{unit} "
            f"({sign}{m['delta']}{unit}, {sign}{m['delta_pct']}%)"
        )
    if not parts:
        return ""
    today = deltas.get("today", "")
    if today_iso and not is_overnight_fresh(today, today_iso):
        return (
            "\n\nMOST RECENT BIOMETRIC DELTAS (from " + str(today) + " -- NOT last night: "
            "no overnight biometrics were recorded for today. Never describe these as "
            "overnight, today's or current readings):\n"
            f"- {' | '.join(parts)}"
        )
    return (
        "\n\nLIVE BIOMETRIC DELTAS (Sprint 5 — today vs 14-day rolling "
        "baseline; reference these specific numbers, never invent):\n"
        f"- today: {today}\n"
        f"- {' | '.join(parts)}"
    )


# Safeguard 10 (PDF Export Unicode Sanitizer) -------------------------------
# Emoji-friendly ranges + any non-BMP character that ReportLab's built-in
# Latin-1 fonts cannot render.  Anything outside this whitelist gets
# stripped or replaced with a space so the PDF compiler never crashes.
_PDF_KEEP = re.compile(r"[\u0009\u000A\u000D\u0020-\u007E\u00A0-\u00FF]")
_PDF_EMOJI_RANGES = (
    (0x1F300, 0x1FAFF),
    (0x2600, 0x27BF),
    (0x1F000, 0x1F2FF),
)


def _is_pdf_emoji(ch: str) -> bool:
    o = ord(ch)
    return any(lo <= o <= hi for lo, hi in _PDF_EMOJI_RANGES)


def pdf_sanitize(text: Optional[str], replace: str = " ") -> str:
    """Strip emojis, non-Latin-1 glyphs, and any control characters from
    a string before it's handed to ReportLab.  Keeps ASCII letters, common
    Latin punctuation, accented Latin-1 characters, and standard whitespace.

    Decomposes diacritics where it can (NFKC) so European names still
    render naturally; replaces everything else with `replace`."""
    if not text:
        return ""
    normalized = unicodedata.normalize("NFKC", str(text))
    out_chars: List[str] = []
    for ch in normalized:
        if _is_pdf_emoji(ch):
            continue  # quietly drop emojis
        if _PDF_KEEP.match(ch):
            out_chars.append(ch)
        else:
            # Try a Latin-1 best-effort decomposition.
            ascii_form = unicodedata.normalize("NFKD", ch).encode("ascii", "ignore").decode("ascii")
            # Filter any sub-0x20 control characters the NFKD pass may have
            # surfaced — those are the very glyphs that crash ReportLab.
            ascii_form = "".join(c for c in ascii_form if ord(c) >= 0x20 or c in ("\t", "\n", "\r"))
            if ascii_form:
                out_chars.append(ascii_form)
            else:
                out_chars.append(replace)
    cleaned = "".join(out_chars)
    # Collapse runs of whitespace introduced by stripping.
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned
