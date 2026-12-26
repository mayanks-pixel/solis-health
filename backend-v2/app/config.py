"""All settings, read once from the environment (and backend-v2/.env if present).

Nothing here is hosting-specific: hosting is still undecided, so the service
only needs a MongoDB URL and whichever API keys are available.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, FrozenSet

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env", override=False)


def _set(name: str) -> FrozenSet[str]:
    return frozenset(s.strip() for s in os.environ.get(name, "").split(",") if s.strip())


@dataclass(frozen=True)
class Settings:
    mongo_url: str = field(default_factory=lambda: os.environ.get("MONGO_URL", "mongodb://127.0.0.1:27017"))
    db_name: str = field(default_factory=lambda: os.environ.get("DB_NAME", "solis_v2"))

    # AI: own keys win; EMERGENT_LLM_KEY is the fallback (see providers/llm.py).
    anthropic_api_key: str = field(default_factory=lambda: os.environ.get("ANTHROPIC_API_KEY", ""))
    openai_api_key: str = field(default_factory=lambda: os.environ.get("OPENAI_API_KEY", ""))
    emergent_llm_key: str = field(default_factory=lambda: os.environ.get("EMERGENT_LLM_KEY", ""))
    elevenlabs_api_key: str = field(default_factory=lambda: os.environ.get("ELEVENLABS_API_KEY", ""))
    claude_model: str = field(default_factory=lambda: os.environ.get("CLAUDE_MODEL", "claude-haiku-4-5-20251001"))

    # Google Sign-In: the app's OAuth client ids (Android + web) the ID token may be issued for.

    # RevenueCat (Google Play subscriptions).
    revenuecat_webhook_secret: str = field(default_factory=lambda: os.environ.get("REVENUECAT_WEBHOOK_SECRET", ""))
    revenuecat_api_key: str = field(default_factory=lambda: os.environ.get("REVENUECAT_API_KEY", ""))

    # Accounts that may preview any plan (support / QA).
    master_account_ids: FrozenSet[str] = field(default_factory=lambda: _set("MASTER_ACCOUNT_IDS"))

    session_days: int = field(default_factory=lambda: int(os.environ.get("SESSION_DAYS", "90")))
    cors_origins: FrozenSet[str] = field(default_factory=lambda: _set("CORS_ORIGINS"))


# RevenueCat entitlement / product -> Solis plan. Entitlement ids are what the
# app configures in RevenueCat; product ids are the Play subscription ids.
ENTITLEMENT_TO_TIER: Dict[str, str] = {
    "companion": "companion",
    "resonance": "resonance",
}
PRODUCT_TO_TIER: Dict[str, str] = {
    "solis_companion_499": "companion",
    "solis_resonance_999": "resonance",
    "SOLIS_TIER_499_MONTHLY": "companion",
    "SOLIS_TIER_999_MONTHLY": "resonance",
}
TIER_RANK = {"sanctuary": 0, "companion": 1, "resonance": 2, "sovereign": 3}

settings = Settings()
