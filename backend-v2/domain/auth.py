"""auth.py — session-key helpers, developer master-id bypass, LLM key gating.

Pure-function helpers extracted from server.py during the Phase-13 refactor.
Keeps env reads in one place; route handlers in `server.py` import and use
them directly.  No DB access here — that lives in server.py.

Public surface:
  * `MASTER_USER_IDS`          — frozenset of UIDs that auto-bypass the paywall
  * `EMERGENT_LLM_KEY`         — text/LLM key (Claude + Whisper via emergentintegrations)
  * `ELEVENLABS_API_KEY`       — voice-out key (Phase 13 Block 1 streaming TTS)
  * `CLAUDE_MODEL`             — model id used by Solis chat
  * `require_uid(x_user_id)`   — raises HTTP 400 if the header is missing,
                                 and resolves a merged identity to its canonical id
  * `UID_ALIASES`              — alias -> canonical map, loaded at startup
  * `is_master(uid)`           — paywall bypass predicate
  * `ensure_llm_key()`         — raises HTTP 500 if the Emergent key is missing
  * `voice_provider_ready()`   — True when ElevenLabs key is configured
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import HTTPException


# Load .env *before* we read environment variables — server.py also calls
# load_dotenv() later but auth.py is imported first, so we replicate the
# call here so the constants below pick up the values.
load_dotenv(Path(__file__).parent / ".env")


# ---------------------------------------------------------------------------
# Env-driven configuration (read at import time; refresh only on reload).
# ---------------------------------------------------------------------------
EMERGENT_LLM_KEY: str = os.environ.get("EMERGENT_LLM_KEY", "")
ELEVENLABS_API_KEY: str = os.environ.get("ELEVENLABS_API_KEY", "")

# Claude model used by Solis chat (premium tier).  Pinned to a specific
# snapshot for deterministic behavior across deploys.
CLAUDE_MODEL_PREMIUM: str = "claude-haiku-4-5-20251001"
CLAUDE_MODEL: str = CLAUDE_MODEL_PREMIUM

# Comma-separated list of UIDs that auto-bypass the £4.99 paywall for
# sandbox/E2E testing.  Read once at boot; do not log the contents.
MASTER_USER_IDS: frozenset[str] = frozenset(
    s.strip() for s in os.environ.get("MASTER_USER_IDS", "").split(",") if s.strip()
)


# ---------------------------------------------------------------------------
# Merged identities
# ---------------------------------------------------------------------------
# A device that lost its stored account id started a second, empty identity
# and wrote to that instead, splitting one person's history across two UUIDs.
# `_startup_merge_split_identity` in server.py re-parents the orphan's rows
# onto the surviving id and records the pairing in `db.uid_aliases`;
# `_startup_load_uid_aliases` loads that table into this dict.
#
# Resolving here rather than at the 44 call sites keeps `require_uid` a plain
# synchronous function -- this is an in-memory dict of a handful of entries,
# so there is no per-request database hit. It also means that if the device
# ever presents the old id again, the request still reaches the right account
# instead of silently opening an empty one.
UID_ALIASES: dict[str, str] = {}


# ---------------------------------------------------------------------------
# Predicates / guards
# ---------------------------------------------------------------------------
def require_uid(x_user_id: Optional[str]) -> str:
    """Return the X-User-Id header or raise 400 Bad Request.

    Solis uses an anonymous-UUID flow — every request must carry an
    `X-User-Id` header.  Treating "missing header" as a 400 (instead of 401)
    keeps the surface honest: there is no authenticated identity to refuse.
    """
    if not x_user_id:
        raise HTTPException(status_code=400, detail="Missing X-User-Id header")
    # A merged identity keeps answering under its old id -- see UID_ALIASES.
    return UID_ALIASES.get(x_user_id, x_user_id)


def is_master(uid: str) -> bool:
    """True when `uid` is in the `MASTER_USER_IDS` allowlist."""
    return uid in MASTER_USER_IDS


def ensure_llm_key() -> None:
    """Raise HTTP 500 if the Emergent LLM key is unset.

    Called by every endpoint that touches Claude or Whisper so we fail fast
    with a clear server-side error rather than a 422 from the SDK.
    """
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="LLM key not configured")


def voice_provider_ready() -> bool:
    """True when ElevenLabs streaming TTS is configured.

    When False the Solis chat falls back to the on-device `expo-speech`
    synthesizer (Phase 12 behavior).  This lets the codebase run end-to-end
    in environments without a paid ElevenLabs allocation.
    """
    return bool(ELEVENLABS_API_KEY)
