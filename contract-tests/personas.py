"""Reusable test users. Every date is relative to today, so goldens stay stable."""
from __future__ import annotations

from datetime import timedelta

from harness import today


def d(n: int) -> str:
    return (today() + timedelta(days=n)).isoformat()


def bio_rows(days: int = 14):
    rows = []
    for i in range(days, 0, -1):
        rows.append({
            "date": d(-i), "source": "health_connect",
            "hrv": 40 + (i % 5), "rhr": 60 + (i % 3), "bbt": round(36.3 + (0.3 if i < 6 else 0) + (i % 2) * 0.05, 2),
            "sleep_total": 7 + (i % 3) * 0.4, "sleep_deep": 1.2, "sleep_rem": 1.6, "sleep_light": 4.0,
            "resp_rate": 14.5, "steps": 6000 + i * 100,
        })
    return rows


def make(api, kind: str) -> str:
    uid = api.new_user()
    if kind == "baseline_free":
        api.set_profile(uid, first_name="Jane", last_name="Doe", last_period_start=d(-9), period_starts=[d(-37), d(-9)])
        api.log_day(uid, d(-1), mood=3, energy=2, pain=2, symptoms=["Cramps"])
        api.log_day(uid, d(0), mood=2, energy=2, pain=3, symptoms=["Cramps", "Fatigue"], notes="rough morning")
    elif kind == "pcos_resonance":
        api.set_tier(uid, "resonance")
        api.set_profile(uid, first_name="Priya", last_name="Shah", pathology={"pcos": True, "endometriosis": True},
                        last_period_start=d(-20), period_starts=[d(-55), d(-20)], cycle_avg_length=35)
        api.health_sync(uid, bio_rows())
        api.log_day(uid, d(-1), flow="none", mood=3, energy=3, pain=4, symptoms=["Bloating", "Pelvic pain"])
    elif kind == "menopause_hrt_companion":
        api.set_tier(uid, "companion")
        api.set_profile(uid, first_name="Mrs.", last_name="Jones", life_stage="menopause",
                        surgical={"hrt_active": True}, longevity_mode=True)
        api.health_sync(uid, bio_rows(7))
    elif kind == "anticoagulant_free":
        api.set_profile(uid, first_name="Ana", pharma={"anticoagulants": True}, last_period_start=d(-3))
        api.log_day(uid, d(0), flow="heavy", pain=3)
    elif kind == "german_free":
        api.set_profile(uid, first_name="Lena", locale="de", last_period_start=d(-14))
    else:
        raise ValueError(kind)
    return uid
