"""Solis predictive matrix — Phase 6.

Computes a smooth probability gradient P(phase_onset) over a forecast window
using three vectors:
  D_past     — historical baseline (rolling mean + variance of cycle length)
  S_acute    — acute stressor flags pulled from recent logs / notes
  W_wearable — passive biometric deltas (HRV/RHR drift) from real wearable rows

Output: a list of {date, day_of_cycle, p_menstrual, p_ovulatory, confidence}
A high S_acute *widens* the confidence interval — it never resets or breaks the
historical baseline.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from math import exp
from typing import List, Dict, Optional

# Stressor keywords for the NLP-light scanner over notes/symptoms.
STRESSOR_KEYWORDS = {
    "travel", "jet lag", "jetlag", "flight",
    "sick", "illness", "fever", "flu", "covid",
    "burnout", "burned out", "overworked",
    "medication", "antibiotic", "antibiotics",
    "grief", "loss", "death",
    "exam", "exams", "deadline",
    "trauma", "shock",
}


def _gauss(x: float, mu: float, sigma: float) -> float:
    if sigma <= 0:
        return 0.0
    return exp(-((x - mu) ** 2) / (2 * sigma * sigma))


def compute_d_past(historical_cycle_lengths: List[int], default_len: int = 28) -> Dict:
    """Rolling baseline. Returns mean + standard deviation."""
    if not historical_cycle_lengths:
        return {"mean": float(default_len), "std": 2.5, "n": 0}
    n = len(historical_cycle_lengths)
    mean = sum(historical_cycle_lengths) / n
    var = sum((x - mean) ** 2 for x in historical_cycle_lengths) / n if n > 1 else 4.0
    std = max(var ** 0.5, 1.5)
    return {"mean": mean, "std": std, "n": n}


def compute_s_acute(recent_logs: List[Dict]) -> Dict:
    """Scan the last 14 days of logs for stressor language and elevated pain.
    Returns a magnitude 0..1 and a list of flagged tokens."""
    if not recent_logs:
        return {"magnitude": 0.0, "flags": []}
    flags: List[str] = []
    pain_max = 0
    for log in recent_logs:
        text_blob = " ".join([
            (log.get("notes") or ""),
            " ".join(log.get("symptoms") or []),
        ]).lower()
        for kw in STRESSOR_KEYWORDS:
            if kw in text_blob and kw not in flags:
                flags.append(kw)
        pain_max = max(pain_max, int(log.get("pain") or 0))
    magnitude = min(1.0, 0.18 * len(flags) + 0.12 * max(0, pain_max - 2))
    return {"magnitude": round(magnitude, 3), "flags": flags}


def compute_w_wearable(recent_biometrics: List[Dict]) -> Dict:
    """Compare the most recent 3-day window to the prior 7-day baseline.
    Returns HRV/RHR z-deltas plus a magnitude 0..1.
    Only contributes when rows carry a real wearable source."""
    real = [b for b in recent_biometrics if (b.get("source") or "").lower() in {"healthkit", "health_connect", "wearable"}]
    if len(real) < 5:
        return {"magnitude": 0.0, "hrv_delta": None, "rhr_delta": None, "linked": False}
    recent = real[-3:]
    baseline = real[-10:-3] if len(real) >= 10 else real[:-3]
    if not baseline:
        return {"magnitude": 0.0, "hrv_delta": None, "rhr_delta": None, "linked": True}
    hrv_recent = sum(b.get("hrv", 0) or 0 for b in recent) / len(recent)
    hrv_base = sum(b.get("hrv", 0) or 0 for b in baseline) / len(baseline)
    rhr_recent = sum(b.get("rhr", 0) or 0 for b in recent) / len(recent)
    rhr_base = sum(b.get("rhr", 0) or 0 for b in baseline) / len(baseline)
    hrv_delta = hrv_recent - hrv_base
    rhr_delta = rhr_recent - rhr_base
    # HRV drop or RHR rise → physiological strain → widens prediction
    magnitude = min(1.0, max(0.0, (-hrv_delta / 12.0) + (rhr_delta / 6.0)))
    return {
        "magnitude": round(magnitude, 3),
        "hrv_delta": round(hrv_delta, 2),
        "rhr_delta": round(rhr_delta, 2),
        "linked": True,
    }


def forecast(
    today: date,
    last_period_start: Optional[date],
    d_past: Dict,
    s_acute: Dict,
    w_wearable: Dict,
    identity_mode: str = "default",
    horizon_days: int = 21,
) -> Dict:
    """Returns a probability density grid over the next `horizon_days`."""
    suppress_fertility = identity_mode in {"childfree", "contraceptive_iud", "transition_amenorrhea"}

    if last_period_start is None or identity_mode == "transition_amenorrhea":
        # No cycle anchor — neutral, low-info forecast.
        return {
            "identity_mode": identity_mode,
            "suppress_fertility": suppress_fertility,
            "d_past": d_past,
            "s_acute": s_acute,
            "w_wearable": w_wearable,
            "points": [],
            "confidence_band": "low",
            "note": "Tracking systemic baselines only — no cycle anchor on file.",
        }

    mean_len = d_past["mean"]
    base_sigma = d_past["std"]
    # Acute and wearable strain WIDEN the prediction, never reset it.
    widen = 1.0 + (s_acute["magnitude"] * 1.4) + (w_wearable["magnitude"] * 0.9)
    sigma = base_sigma * widen
    confidence_band = "tight" if widen < 1.2 else ("moderate" if widen < 1.8 else "wide")

    points = []
    for offset in range(horizon_days):
        day = today + timedelta(days=offset)
        delta_days = (day - last_period_start).days
        # Day of cycle relative to mean length (wraps)
        doc = delta_days % int(round(mean_len)) + 1
        # P(menstrual onset) — Gaussian peak at full cycle length
        p_menstrual = round(_gauss(delta_days % mean_len, 0, sigma) + _gauss(delta_days % mean_len, mean_len, sigma), 3)
        # P(ovulatory) — Gaussian peak around mid-cycle (mean - 14)
        ov_mu = max(mean_len - 14, 10)
        p_ovulatory = 0.0 if suppress_fertility else round(_gauss(delta_days % mean_len, ov_mu, sigma * 0.85), 3)
        points.append({
            "date": day.isoformat(),
            "day_of_cycle": doc,
            "p_menstrual": min(1.0, p_menstrual),
            "p_ovulatory": min(1.0, p_ovulatory),
        })

    return {
        "identity_mode": identity_mode,
        "suppress_fertility": suppress_fertility,
        "d_past": d_past,
        "s_acute": s_acute,
        "w_wearable": w_wearable,
        "points": points,
        "confidence_band": confidence_band,
        "sigma_days": round(sigma, 2),
    }


# Conversational Digital Therapeutics — DBT distress tolerance + CBT-I
# (Premium feature. Loaded inline by /api/dtx/protocols.)
DTX_PROTOCOLS = {
    "dbt_tipp": {
        "id": "dbt_tipp",
        "framework": "DBT",
        "title": "TIPP — Distress Tolerance for Acute Spikes",
        "subtitle": "Use when emotions feel above 80/100.",
        "duration_min": 8,
        "steps": [
            {"title": "Temperature", "body": "Splash cold water on your face or hold an ice cube against your wrist for 30 seconds. This activates the mammalian dive reflex and drops heart rate quickly."},
            {"title": "Intense exercise", "body": "60 seconds of jumping jacks, stair sprints, or shadow-boxing. Burn the cortisol surge."},
            {"title": "Paced breathing", "body": "Inhale 4 seconds, exhale 8 seconds. Do 8 rounds. Longer exhales engage the vagal brake."},
            {"title": "Paired muscle relaxation", "body": "Tense every muscle for 5 seconds, then release fully. Repeat 3 times. Notice the contrast."},
        ],
    },
    "dbt_radical_acceptance": {
        "id": "dbt_radical_acceptance",
        "framework": "DBT",
        "title": "Radical Acceptance — Cycle-Phase Pain",
        "subtitle": "Use when premenstrual or menstrual pain is the source of suffering.",
        "duration_min": 6,
        "steps": [
            {"title": "Name it", "body": "Out loud or silently: 'This is my body doing exactly what it is built to do. The pain is real and so is its end.'"},
            {"title": "Observe the wave", "body": "Pain comes in waves. Set a 90-second timer and observe — most cramp peaks subside within that window."},
            {"title": "Half-smile + open palms", "body": "Soften your forehead, jaw, and hands. Open palms upward. The body cannot brace and accept at the same time."},
            {"title": "Choose one kindness", "body": "Heat pad, warm tea, dim light, a soft text to a friend. Do exactly one thing."},
        ],
    },
    "cbti_sleep_routine": {
        "id": "cbti_sleep_routine",
        "framework": "CBT-I",
        "title": "The Pre-Sleep Routine — Stimulus Control",
        "subtitle": "Use the same 4-step routine for two weeks to retrain sleep onset.",
        "duration_min": 30,
        "steps": [
            {"title": "Hard light cutoff", "body": "Two hours before target sleep time: overhead lights off, all screens to warmest filter or off entirely."},
            {"title": "Cool the room", "body": "Bedroom temperature ≤19°C. Cool sleep environment is the strongest free intervention for REM."},
            {"title": "Mental offload", "body": "Write tomorrow's top 3 tasks on paper. Naming the load tells the brain it can stop rehearsing."},
            {"title": "Bed = sleep only", "body": "If you're not asleep in 20 minutes, get up, sit in dim light, read a paper book. Return only when sleepy. This is the core CBT-I rule."},
        ],
    },
    "cbti_morning_anchor": {
        "id": "cbti_morning_anchor",
        "framework": "CBT-I",
        "title": "Morning Anchor — Circadian Tightening",
        "subtitle": "10 minutes of outdoor light within 60 minutes of waking, consistent wake time.",
        "duration_min": 15,
        "steps": [
            {"title": "Same wake time daily", "body": "Including weekends. Variable wake time is the #1 cause of insomnia perpetuation."},
            {"title": "10 minutes outdoor light", "body": "Even on overcast mornings — outdoor light is 10–100× brighter than indoor."},
            {"title": "Caffeine cutoff at 10am", "body": "Caffeine has an 8-hour half-life. A 10am cup is still 25% active at 6pm."},
            {"title": "No napping past 3pm", "body": "If you nap, keep it under 20 minutes and before 3pm."},
        ],
    },
}
