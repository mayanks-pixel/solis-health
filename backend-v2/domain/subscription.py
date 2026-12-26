"""
Sprint C — Four-tier subscription ladder.

This module owns:
  * The TIER_CATALOG (canonical metadata used by /api/subscription/tiers).
  * Helpers to compute usage gates from a `usage_meter` doc.
  * Native-TTS minute math (millisecond precision, server-side fallback
    estimate based on text length when the client never reports playback).

Backward-compatibility notes:
  - The legacy `Profile.tier` field (Literal["free", "premium"]) is left
    untouched.  Sprint D will migrate the chat gate; for now the new
    `subscription_tier` value coexists and gates voice-only flows.
  - All monetary values are stored as GBP integers in *pence* internally to
    avoid floating-point drift, but exposed as floats over the wire.

Tier specification (locked by user on 2026-06-23, Sprint 9):
  Tier 1 · Sanctuary  — Free        ·  30 native-TTS min/mo  ·  72s soft paywall
  Tier 2 · Companion  — £4.99/mo    ·  60 native-TTS min/mo (1 hour)
  Tier 3 · Resonance  — £9.99/mo    ·  90 native-TTS min/mo (1.5 hours)
  Tier 4 · Sovereign  — £59.99/mo   · 120 ElevenLabs min/mo (2 hours) + unlimited
                                       native fallback after the studio allowance
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional


SubscriptionTierId = Literal["sanctuary", "companion", "resonance", "sovereign"]


# Average synthesised-speech rate.  Apple AVSpeech and Android TTS both
# emit ~14 characters per second at the default rate, give or take a small
# delta per language.  Used ONLY as a server-side fallback when the client
# omits an explicit duration_ms in POST /api/usage/tts.
CHARS_PER_SECOND_ESTIMATE = 14.0


TIER_CATALOG: List[Dict[str, Any]] = [
    {
        "id": "sanctuary",
        "tier_index": 1,
        "name": "Sanctuary",
        "tagline": "Begin with Solis — native voice taster included",
        "price_gbp_monthly": 0.00,
        "native_tts_minutes_monthly": 10,
        # Sprint 3 — free voice taster lifted to 72 seconds per user spec.
        "soft_paywall_seconds": 72,
        "elevenlabs_minutes_monthly": 0,
        # Vault authorities (the "health professionals" registry)
        # visible to this tier. None = all 510 records.
        "vault_authorities_limit": 0,
        "stripe_metered_overage": False,
        "description": (
            "Solis on your device, in your voice. A complimentary 72-second "
            "premium voice preview opens each conversation, then transitions "
            "to your device's native voice for the remainder of the monthly "
            "10-minute allowance."
        ),
    },
    {
        "id": "companion",
        "tier_index": 2,
        "name": "Companion",
        "tagline": "One hour of native voice — uninterrupted",
        "price_gbp_monthly": 4.99,
        "native_tts_minutes_monthly": 60,
        "soft_paywall_seconds": None,
        "elevenlabs_minutes_monthly": 0,
        # Vault authorities (the "health professionals" registry)
        # visible to this tier. None = all 510 records.
        "vault_authorities_limit": 45,
        "stripe_metered_overage": False,
        "description": (
            "60 minutes (one hour) of native voice each month, plus your "
            "multi-year Apple Health history imported for Solis. No upgrade "
            "prompts, no interruptions to your reflection."
        ),
    },
    {
        "id": "resonance",
        "tier_index": 3,
        "name": "Resonance",
        "tagline": "Considered depth — clinical research included",
        "price_gbp_monthly": 9.99,
        "native_tts_minutes_monthly": 120,
        "soft_paywall_seconds": None,
        "elevenlabs_minutes_monthly": 0,
        # Vault authorities (the "health professionals" registry)
        # visible to this tier. None = all records.
        "vault_authorities_limit": None,
        "stripe_metered_overage": False,
        "description": (
            "120 minutes (two hours) of native voice each month, the full "
            "Vault specialist matrix, Label Scanner, Voice Note Logging "
            "and Chat Camera Uploads."
        ),
    },
    {
        "id": "sovereign",
        "tier_index": 4,
        "name": "Sovereign",
        "tagline": "ElevenLabs studio voice — Solis at full presence",
        "price_gbp_monthly": 59.99,
        # `None` means unlimited native fallback once premium runs out.
        "native_tts_minutes_monthly": None,
        "soft_paywall_seconds": None,
        "elevenlabs_minutes_monthly": 120,
        # Vault authorities (the "health professionals" registry)
        # visible to this tier. None = all 510 records.
        "vault_authorities_limit": None,
        "stripe_metered_overage": True,
        "description": (
            "One-hundred-twenty minutes (two full hours) of ElevenLabs "
            "studio-grade streaming voice each month. When the allowance "
            "closes, choose precision metered extension via Stripe or "
            "transition without disruption to unlimited native voice. "
            "Designed for daily ritual use."
        ),
    },
]

TIER_BY_ID: Dict[str, Dict[str, Any]] = {t["id"]: t for t in TIER_CATALOG}


def get_tier(tier_id: Optional[str]) -> Dict[str, Any]:
    """Resolve a tier id to its catalog entry; default to Sanctuary."""
    if tier_id and tier_id in TIER_BY_ID:
        return TIER_BY_ID[tier_id]
    return TIER_BY_ID["sanctuary"]


def tier_ids() -> List[str]:
    return [t["id"] for t in TIER_CATALOG]


def estimate_tts_ms_from_text(text: str) -> int:
    """Server-side fallback: estimate TTS playback duration in ms from
    character count when the client omits an actual measurement."""
    if not text:
        return 0
    chars = max(1, len(text.strip()))
    seconds = chars / CHARS_PER_SECOND_ESTIMATE
    return int(round(seconds * 1000.0))


def tts_status_for(usage_doc: Dict[str, Any], tier_id: str) -> Dict[str, Any]:
    """Compute the TTS minute remaining / soft-paywall payload for a user.

    `usage_doc` is the raw `usage_meter` row (per-user, per-UTC-month).
    """
    tier = get_tier(tier_id)
    cap_minutes = tier["native_tts_minutes_monthly"]
    soft_paywall_seconds = tier["soft_paywall_seconds"]

    used_ms = int(usage_doc.get("tts_ms_used", 0))
    used_seconds = used_ms / 1000.0
    used_minutes = used_seconds / 60.0

    # `None` cap means unlimited (Sovereign post-overage native fallback).
    if cap_minutes is None:
        remaining_minutes: Optional[float] = None
        hard_locked = False
    else:
        remaining_minutes = max(0.0, cap_minutes - used_minutes)
        hard_locked = used_minutes >= cap_minutes

    soft_paywall_active = (
        soft_paywall_seconds is not None and used_seconds >= soft_paywall_seconds
    )

    return {
        "tier_id": tier["id"],
        "tier_name": tier["name"],
        "tts_minutes_cap": cap_minutes,
        "tts_minutes_used": round(used_minutes, 3),
        "tts_minutes_remaining": (
            None if remaining_minutes is None else round(remaining_minutes, 3)
        ),
        "tts_seconds_used": round(used_seconds, 1),
        "tts_ms_used": used_ms,
        "soft_paywall_seconds": soft_paywall_seconds,
        "soft_paywall_active": soft_paywall_active,
        "hard_locked": hard_locked,
        "elevenlabs_minutes_monthly": tier["elevenlabs_minutes_monthly"],
    }


def month_key(dt: Optional[datetime] = None) -> str:
    dt = dt or datetime.now(timezone.utc)
    return dt.strftime("%Y-%m")


def normalize_tier_id(value: Optional[str]) -> str:
    """Coerce any incoming string to a known tier id, defaulting to sanctuary."""
    if value in TIER_BY_ID:
        return value  # type: ignore[return-value]
    return "sanctuary"
