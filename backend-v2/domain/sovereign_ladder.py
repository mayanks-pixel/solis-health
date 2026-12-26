"""Phase 2C · Batch 6 — 30-Minute Monthly Sovereign Ladder state machine.

Free-tier users share a rolling monthly session budget of 30 minutes,
broken into three phases:

  * Phase 1  (0 – 600 sec)     : Premium Synthesis — full context, gold
                                  frame countdown UI. Solis has 30-day
                                  historical access on this phase only.
  * Phase 2  (600 – 1800 sec)  : Free Conversation — historical context
                                  is stripped, and every 72 seconds a
                                  paywall interrupt modal fires.
  * Phase 3  (1800 sec +)      : Silent Vault — Solis's conversational
                                  voice/text engine goes silent. The
                                  microphone + manual logging continue
                                  so the user can still feed her local
                                  data pool for next month.

Companion / Resonance / Sovereign tiers bypass the ladder entirely
(returns `phase="unlimited"`).
"""
from __future__ import annotations
from datetime import datetime, timezone
from typing import Any, Dict, Optional


PHASE_1_END = 600     # seconds — Premium Synthesis window
PHASE_2_END = 1800    # seconds — Free Conversation window
INTERRUPT_INTERVAL = 72  # seconds between paywall interrupts in Phase 2


def _month_key(now: Optional[datetime] = None) -> str:
    n = now or datetime.now(timezone.utc)
    return n.strftime("%Y-%m")


def phase_for(seconds_used: int) -> str:
    if seconds_used < PHASE_1_END:
        return "premium_synthesis"
    if seconds_used < PHASE_2_END:
        return "free_conversation"
    return "silent_vault"


def build_status(tier: str, seconds_used: int) -> Dict[str, Any]:
    """Deterministic status snapshot the frontend polls / chat handler uses."""
    t = (tier or "").strip().lower()
    if t in ("companion", "resonance", "sovereign"):
        return {
            "tier": t,
            "phase": "unlimited",
            "seconds_used": seconds_used,
            "seconds_remaining": None,
            "phase_end_seconds": None,
            "interrupt_interval": None,
            "silent_vault": False,
            "allow_historical": True,
            "allow_voice_output": True,
        }
    ph = phase_for(seconds_used)
    if ph == "premium_synthesis":
        return {
            "tier": t or "free",
            "phase": ph,
            "seconds_used": seconds_used,
            "seconds_remaining": PHASE_1_END - seconds_used,
            "phase_end_seconds": PHASE_1_END,
            "interrupt_interval": None,
            "silent_vault": False,
            "allow_historical": True,
            "allow_voice_output": True,
        }
    if ph == "free_conversation":
        return {
            "tier": t or "free",
            "phase": ph,
            "seconds_used": seconds_used,
            "seconds_remaining": PHASE_2_END - seconds_used,
            "phase_end_seconds": PHASE_2_END,
            "interrupt_interval": INTERRUPT_INTERVAL,
            "silent_vault": False,
            "allow_historical": False,
            "allow_voice_output": True,
        }
    # silent_vault
    return {
        "tier": t or "free",
        "phase": ph,
        "seconds_used": seconds_used,
        "seconds_remaining": 0,
        "phase_end_seconds": None,
        "interrupt_interval": None,
        "silent_vault": True,
        "allow_historical": False,
        "allow_voice_output": False,
    }
