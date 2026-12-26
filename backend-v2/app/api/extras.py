"""Usage (Solis minutes and tokens), voice, environment, PDF report, backup key."""
from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field

from app.api.deps import current_account
from app.api.phone import ALL, PhoneBody, call, call_plain, core, phone_route
from app.db.mongo import db as server_db
from app.errors import ApiError
from app.services import accounts

router = APIRouter(tags=["usage", "voice", "environment", "export"])

ENV = ["env_samples", "environment", "pollen_cache", "daylight_exposure", "biometrics"]


# ---- usage -------------------------------------------------------------------------
@router.get("/usage")
async def usage(acc=Depends(current_account)):
    return await call_plain(acc, core().usage_status, acc["_id"])


class VoiceIn(BaseModel):
    action: Literal["start", "beat", "end"]
    device_id: Optional[str] = Field(default=None, min_length=1, max_length=80)
    session_id: Optional[str] = Field(default=None, min_length=1, max_length=64)
    elapsed_ms: int = Field(default=0, ge=0, le=60 * 60 * 1000)


@router.post("/usage/voice")
async def usage_voice(body: VoiceIn, acc=Depends(current_account)):
    """One endpoint for the voice lease: start (device_id) -> beat / end (session_id, elapsed_ms)."""
    c = core()
    if body.action == "start":
        if not body.device_id:
            raise ApiError(400, "bad_request", "device_id is required to start")
        return await call_plain(acc, c.voice_session_start, c._VoiceStartIn(device_id=body.device_id), acc["_id"])
    if not body.session_id:
        raise ApiError(400, "bad_request", "session_id is required")
    beat = c._VoiceBeatIn(session_id=body.session_id, elapsed_ms=body.elapsed_ms)
    fn = c.voice_session_beat if body.action == "beat" else c.voice_session_end
    return await call_plain(acc, fn, beat, acc["_id"])


@router.post("/usage/tts")
async def usage_tts(body: Dict[str, Any], acc=Depends(current_account)):
    c = core()
    return await call_plain(acc, c.record_tts_usage, c.TtsUsageIn(**body), acc["_id"])


class TrialClaim(BaseModel):
    claim_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


@router.post("/usage/trial-claim")
async def trial_claim(body: TrialClaim, acc=Depends(current_account)):
    """The phone remembers when this device's free period began, even across a
    reinstall. Inside those 30 days a fresh account inherits the spent minutes."""
    from subscription import get_tier
    from app.services.core_overrides import FREE_PERIOD_DAYS, _allowance_period
    from app.services.phone_store import _SERVER

    claim = datetime.strptime(body.claim_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    if claim > now:
        raise ApiError(400, "bad_request", "claim_date is in the future")
    if (now - claim).days >= FREE_PERIOD_DAYS or await accounts.tier_for(acc["_id"]) != "sanctuary":
        return {"locked": False}
    await server_db().accounts.update_one({"_id": acc["_id"]}, {"$set": {"free_anchor": body.claim_date}})
    key, resets_at = await _allowance_period(acc["_id"])
    cap = get_tier("sanctuary")["native_tts_minutes_monthly"] or 0
    await _SERVER["usage_meter"].update_one(
        {"user_id": acc["_id"], "month": key},
        {"$max": {"tts_ms_used": int(cap * 60000)}, "$setOnInsert": {"user_id": acc["_id"], "month": key}},
        upsert=True,
    )
    return {"locked": True, "resets_at": resets_at.isoformat()}


LADDER = ["chat_messages"]  # silent-vault questions are queued in the chat history


@phone_route("/usage/ladder", LADDER)
async def ladder_status(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, LADDER, core().sovereign_ladder_status, acc["_id"])


class LadderPing(PhoneBody):
    seconds: int = Field(ge=0, le=300)


@phone_route("/usage/ladder/ping", LADDER)
async def ladder_ping(body: LadderPing, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, LADDER, c.sovereign_ladder_ping, c.LadderPingIn(seconds=body.seconds), acc["_id"])


# ---- voice ---------------------------------------------------------------------------
@router.post("/voice/transcribe")
async def voice_transcribe(audio: UploadFile = File(...), acc=Depends(current_account)):
    return await call_plain(acc, core().transcribe, audio, acc["_id"])


@router.get("/voice/status")
async def voice_status():
    return await core().voice_status()


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=5000)


@router.post("/voice/speak")
async def voice_speak(body: SpeakIn, acc=Depends(current_account)):
    """Studio voice (ElevenLabs), Sovereign only, as before; other plans use the phone's voice."""
    c = core()
    return await call_plain(acc, c.voice_synthesize, c.SynthIn(text=body.text), acc["_id"])


# ---- environment -----------------------------------------------------------------------
class EnvSample(PhoneBody):
    sample: Dict[str, Any]


@phone_route("/environment/sample", ENV)
async def env_sample(body: EnvSample, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, ENV, c.environment_sample, c.EnvSampleIn(**body.sample), acc["_id"])


@phone_route("/environment/today", ENV)
async def env_today(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ENV, core().environment_today, acc["_id"])


class EnvHistory(PhoneBody):
    days: int = Field(default=7, ge=1, le=400)


@phone_route("/environment/history", ENV)
async def env_history(body: EnvHistory, acc=Depends(current_account)):
    return await call(acc, body.phone, ENV, core().environment_history, body.days, acc["_id"])


# ---- PDF report -----------------------------------------------------------------------
class ReportBody(PhoneBody):
    sections: Optional[str] = None
    days: Optional[int] = Field(default=None, ge=1, le=3660)
    start: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    end: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


@phone_route("/export/report.pdf", ALL)
async def export_report(body: ReportBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ALL, core().export_history_log, acc["_id"],
                      body.sections, body.days, body.start, body.end)


# ---- encrypted backup key ---------------------------------------------------------------
@router.post("/backup/key")
async def backup_key(acc=Depends(current_account)):
    """The key that encrypts the phone's backup. Signed-in (email) accounts
    only, so a restore on a new phone can find it again after signing in."""
    if acc.get("kind") != "email":
        raise ApiError(403, "backup_requires_account", "Backup & Restore is available when you're signed in.")
    row = await server_db().backup_keys.find_one({"_id": acc["_id"]})
    if not row:
        await server_db().backup_keys.update_one(
            {"_id": acc["_id"]},
            {"$setOnInsert": {"wrapped_key": secrets.token_hex(32), "created_at": datetime.now(timezone.utc)}},
            upsert=True,
        )
        row = await server_db().backup_keys.find_one({"_id": acc["_id"]})
    return {"account_id": acc["_id"], "key": row["wrapped_key"]}
