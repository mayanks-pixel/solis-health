"""Cycle engine contract: summary, forecast and logging behaviour Solis relies on."""
from __future__ import annotations

import pytest

import personas
from harness import check_golden


@pytest.mark.parametrize("persona", ["baseline_free", "pcos_resonance", "menopause_hrt_companion", "anticoagulant_free"])
def test_cycle_summary_and_forecast(api, persona):
    uid = personas.make(api, persona)
    check_golden(f"cycle_{persona}", {
        "summary": api.cycle_summary(uid),
        "forecast": api.cycle_forecast(uid, 21),
    })


def test_fresh_account_is_uninitialised(api):
    uid = api.new_user()
    check_golden("cycle_fresh", {"summary": api.cycle_summary(uid), "forecast": api.cycle_forecast(uid, 7)})


def test_logs_and_health_sync_stay_on_phone(api):
    uid = personas.make(api, "pcos_resonance")
    assert api.phone_rows(uid, "logs"), "logs must be on the phone"
    assert api.phone_rows(uid, "biometrics"), "biometrics must be on the phone"
    assert api.phone_rows(uid, "activity"), "steps must be on the phone"
    leaked = {k: v for k, v in api.server_health_docs(uid).items() if v}
    assert not leaked, f"health data written to the server database: {leaked}"
