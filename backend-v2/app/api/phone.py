"""Endpoints that work on the phone's own data (profile, logs, biometrics,
steps, chat...). Each one:

* receives `phone` = {"profile": {...}, "collections": {"logs": [...], ...}},
  encoded the way the app's local store keeps it (bson extended JSON, dates
  as {"$date": ...}), and only the collections listed in PHONE_MANIFEST;
* runs the domain function against it (app/services/phone_store.py);
* answers {"data": ..., "changes": {...}}: `changes` is what the phone must
  save (per collection {"upsert": [...], "delete": [ids]}, and "profile").

GET /v2/phone-manifest tells the app which collections each endpoint needs.
"""
from __future__ import annotations

import json
from typing import Any, Callable, Dict, List, Optional

from bson import json_util
from fastapi import APIRouter, Depends
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from app.api.deps import current_account
from app.services import phone_store
from app.services.phone_store import _JSON

router = APIRouter(tags=["phone"])

LOGS = ["logs"]
BIO = ["logs", "biometrics", "activity"]
CYCLE = ["logs", "biometrics", "activity", "env_samples", "daylight_exposure"]
CHAT = ["logs", "biometrics", "activity", "chat_messages", "chat_sessions", "env_samples",
        "daylight_exposure", "vault_protocol_logs", "scan_notes", "environment", "pollen_cache"]
ALL = sorted(phone_store.PHONE_COLLECTIONS)

# endpoint -> phone collections it reads or writes (the profile always travels)
PHONE_MANIFEST: Dict[str, List[str]] = {}


class PhoneContext(BaseModel):
    profile: Optional[Dict[str, Any]] = None
    collections: Dict[str, List[Dict[str, Any]]] = Field(default_factory=dict)


class PhoneBody(BaseModel):
    phone: PhoneContext = Field(default_factory=PhoneContext)
    local_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


def decode_phone(ctx: PhoneContext, collections: List[str]) -> dict:
    """Extended-JSON -> Python (dates back to datetime), keeping only the
    declared collections."""
    raw = {"profile": ctx.profile,
           "collections": {k: v for k, v in (ctx.collections or {}).items() if k in collections}}
    return json_util.loads(json.dumps(raw), json_options=_JSON)


def reply(data: Any, changes: Dict[str, Any]) -> JSONResponse:
    enc = json.loads(json_util.dumps(changes, json_options=_JSON))
    return JSONResponse({"data": jsonable_encoder(data), "changes": enc})


async def call(acc: Dict[str, Any], ctx: PhoneContext, collections: List[str], fn: Callable, *a, **k):
    result, changes = await phone_store.run(acc, decode_phone(ctx, collections), collections, fn, *a, **k)
    if isinstance(result, Response):  # PDF / audio streams go out as they are
        return result
    return reply(result, changes)


async def call_plain(acc: Dict[str, Any], fn: Callable, *a, **k):
    """Domain call that needs only the account (plan, usage): returns the data."""
    result, _ = await phone_store.run(acc, None, [], fn, *a, **k)
    return result


def phone_route(path: str, collections: List[str]):
    PHONE_MANIFEST["POST /v2" + path] = collections
    return router.post(path)


def core():
    import legacy_core  # domain/legacy_core.py
    return legacy_core


@router.get("/phone-manifest")
async def manifest():
    return {"collections": PHONE_MANIFEST}


# ---- profile ---------------------------------------------------------------------
@phone_route("/profile/get", BIO)
async def profile_get(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, BIO, core().get_profile, acc["_id"])


class ProfileSave(PhoneBody):
    profile: Dict[str, Any]


@phone_route("/profile/save", BIO)
async def profile_save(body: ProfileSave, acc=Depends(current_account)):
    c = core()
    payload = c.ProfileIn(**body.profile)
    return await call(acc, body.phone, BIO, c.update_profile, payload, acc["_id"], body.local_date)


class AdditionBody(PhoneBody):
    addition: Dict[str, Any]


@phone_route("/profile/additions", [])
async def profile_additions(body: AdditionBody, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, [], c.add_profile_suggestion, c.ProfileAdditionIn(**body.addition), acc["_id"])


@phone_route("/profile/medical-context", [])
async def medical_context(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, [], core().get_medical_context, acc["_id"])


@phone_route("/profile/reset", ALL)
async def profile_reset(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ALL, core().reset_user, acc["_id"])


# ---- logs --------------------------------------------------------------------------
class DaysBody(PhoneBody):
    days: int = Field(default=60, ge=1, le=3660)


@phone_route("/logs/list", LOGS)
async def logs_list(body: DaysBody, acc=Depends(current_account)):
    return await call(acc, body.phone, LOGS, core().list_logs, acc["_id"], body.local_date, body.days)


class DateBody(PhoneBody):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


@phone_route("/logs/get", LOGS)
async def logs_get(body: DateBody, acc=Depends(current_account)):
    return await call(acc, body.phone, LOGS, core().get_log, body.date, acc["_id"], body.local_date)


class LogSave(PhoneBody):
    log: Dict[str, Any]


@phone_route("/logs/save", LOGS)
async def logs_save(body: LogSave, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, LOGS, c.upsert_log, c.LogIn(**body.log), acc["_id"], body.local_date)


class TranscriptBody(PhoneBody):
    turn: Dict[str, Any]


@phone_route("/logs/transcript/append", LOGS)
async def transcript_append(body: TranscriptBody, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, LOGS, c.append_transcript_turn, c.TranscriptIn(**body.turn), acc["_id"])


@phone_route("/logs/transcript/get", LOGS)
async def transcript_get(body: DateBody, acc=Depends(current_account)):
    return await call(acc, body.phone, LOGS, core().get_log_transcript, body.date, acc["_id"])


# ---- biometrics / steps / Health Connect -------------------------------------------
@phone_route("/biometrics/list", ["biometrics"])
async def biometrics_list(body: DaysBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["biometrics"], core().get_biometrics, acc["_id"], body.days)


@phone_route("/activity/list", ["activity"])
async def activity_list(body: DaysBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["activity"], core().get_activity, acc["_id"], body.days)


class HealthMerge(PhoneBody):
    rows: List[Dict[str, Any]]


@phone_route("/health/merge", BIO)
async def health_merge(body: HealthMerge, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, BIO, c.health_sync, c.HealthSyncIn(rows=body.rows), acc["_id"])


# ---- cycle / briefing / protocols --------------------------------------------------
@phone_route("/cycle/summary", CYCLE)
async def cycle_summary(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, CYCLE, core().cycle_summary, acc["_id"])


class ForecastBody(PhoneBody):
    horizon: int = Field(default=21, ge=1, le=120)


@phone_route("/cycle/forecast", CYCLE)
async def cycle_forecast(body: ForecastBody, acc=Depends(current_account)):
    return await call(acc, body.phone, CYCLE, core().cycle_forecast, acc["_id"], body.horizon)


@phone_route("/cycle/length-estimate", LOGS)
async def cycle_length(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, LOGS, core().cycle_length_estimate, acc["_id"])


@phone_route("/briefing", CYCLE)
async def briefing(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, CYCLE, core().daily_briefing_v1, acc["_id"])


@phone_route("/protocols/phase", CYCLE)
async def protocols_phase(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, CYCLE, core().protocols, acc["_id"])


@phone_route("/protocols/dtx", [])
async def protocols_dtx(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, [], core().dtx_protocols, acc["_id"])


class IdBody(PhoneBody):
    id: str = Field(min_length=1, max_length=120)


@phone_route("/protocols/dtx/get", [])
async def protocols_dtx_get(body: IdBody, acc=Depends(current_account)):
    return await call(acc, body.phone, [], core().dtx_protocol_get, body.id, acc["_id"])


class ProtocolLogBody(PhoneBody):
    entry: Dict[str, Any]


@phone_route("/vault/protocols/log", ["vault_protocol_logs"])
async def vault_protocol_log(body: ProtocolLogBody, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, ["vault_protocol_logs"], c.vault_protocol_log,
                      c.VaultProtocolLogIn(**body.entry), acc["_id"])


class LimitBody(PhoneBody):
    limit: int = Field(default=20, ge=1, le=100)


@phone_route("/vault/protocols/log/recent", ["vault_protocol_logs"])
async def vault_protocol_log_recent(body: LimitBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["vault_protocol_logs"], core().vault_protocol_log_recent, body.limit, acc["_id"])
