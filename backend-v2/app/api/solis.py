"""Solis AI: chat, history, notes, parse-log, opening, scan, voice log, chat image.

The behaviour (prompts, safety rules, sanitisers, Vault retrieval, plan
gates) is the domain core's, unchanged; these routes only carry the phone's
data in and the changes out. Photo / audio endpoints are multipart: the file
plus a `phone` form field holding the same JSON as the other endpoints.
"""
from __future__ import annotations

import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import Field

from app.api.deps import current_account
from app.api.phone import CHAT, LOGS, PHONE_MANIFEST, PhoneBody, PhoneContext, call, core, phone_route
from app.config import settings
from app.errors import ApiError
from app.services import accounts

router = APIRouter(tags=["solis"])


# ---- chat ----------------------------------------------------------------------------
class ChatBody(PhoneBody):
    text: str = Field(max_length=8000)
    app_language: Optional[str] = Field(default=None, max_length=16)
    location_sharing: Optional[bool] = None


@phone_route("/solis/chat", CHAT)
async def chat(body: ChatBody, acc=Depends(current_account)):
    c = core()
    loc = None if body.location_sharing is None else ("1" if body.location_sharing else "0")
    return await call(acc, body.phone, CHAT, c.solis_chat,
                      c.ChatIn(text=body.text, local_date=body.local_date), acc["_id"], body.app_language, loc)


class LimitBody(PhoneBody):
    limit: int = Field(default=50, ge=1, le=500)


@phone_route("/solis/messages", ["chat_messages"])
async def messages(body: LimitBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["chat_messages"], core().list_chat, acc["_id"], body.limit)


@phone_route("/solis/messages/clear", ["chat_messages", "chat_sessions"])
async def messages_clear(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["chat_messages", "chat_sessions"], core().clear_chat, acc["_id"])


@phone_route("/solis/queued", ["chat_messages"])
async def queued(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["chat_messages"], core().solis_queued, acc["_id"])


@phone_route("/solis/notes", ["chat_messages"])
async def notes(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["chat_messages"], core().list_somatic_notes, acc["_id"])


class DayBody(PhoneBody):
    day: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


@phone_route("/solis/notes/get", ["chat_messages"])
async def note(body: DayBody, acc=Depends(current_account)):
    return await call(acc, body.phone, ["chat_messages"], core().get_somatic_note, body.day, acc["_id"])


class ParseBody(PhoneBody):
    text: str = Field(max_length=4000)
    save: bool = False


@phone_route("/solis/parse-log", LOGS)
async def parse_log(body: ParseBody, acc=Depends(current_account)):
    c = core()
    return await call(acc, body.phone, LOGS, c.parse_log, c.ParseIn(text=body.text), acc["_id"], body.save)


OPENING = ["logs", "chat_messages"]


@phone_route("/solis/opening", OPENING)
async def opening(body: PhoneBody, acc=Depends(current_account)):
    return await call(acc, body.phone, OPENING, core().solis_opening, acc["_id"])


@router.get("/solis/intro")
async def intro():
    return await core().solis_intro()


# ---- photo / voice (v1_features, unchanged) ---------------------------------------------
class _Capture:
    """Stands in for a router so v1_features' handlers can be called directly."""

    def __init__(self):
        self.routes: Dict[str, Any] = {}

    def _deco(self, path, **_):
        def wrap(fn):
            self.routes[path] = fn
            return fn
        return wrap

    post = get = _deco


_V1: Optional[_Capture] = None


def v1() -> _Capture:
    global _V1
    if _V1 is None:
        import v1_features
        from app.services.legacy_llm import ImageContent, LlmChat, UserMessage
        from app.services.phone_store import db

        c = core()
        cap = _Capture()

        def llm_chat(sid, system):
            return LlmChat(session_id=sid, system_message=system).with_model("anthropic", settings.claude_model)

        async def upsert(payload, x_user_id):
            return await c.upsert_log(payload, x_user_id, None)

        async def transcribe(audio, x_user_id):
            return await c.transcribe(audio, x_user_id)

        v1_features.register(cap, db=db, require_uid=c._require_uid, is_master=accounts.is_master,
                             llm_chat=llm_chat, transcribe_fn=transcribe, upsert_log_fn=upsert,
                             backfill_fn=c._backfill_period_days, log_model=c.LogIn,
                             image_content_cls=ImageContent, user_message_cls=UserMessage)
        v1_features.register_chat_image(cap, db=db, require_uid=c._require_uid, is_master=accounts.is_master,
                                        llm_chat=llm_chat, image_content_cls=ImageContent,
                                        user_message_cls=UserMessage, message_model=c.ChatMessage)
        _V1 = cap
    return _V1


def _phone_form(raw: Optional[str]) -> PhoneContext:
    if not raw:
        return PhoneContext()
    try:
        return PhoneContext(**json.loads(raw))
    except (ValueError, TypeError):
        raise ApiError(400, "bad_request", "phone must be the JSON phone context")


PHONE_MANIFEST["POST /v2/solis/voice-log (multipart)"] = LOGS
PHONE_MANIFEST["POST /v2/solis/scan (multipart)"] = []
PHONE_MANIFEST["POST /v2/solis/chat-image (multipart)"] = ["chat_messages"]


@router.post("/solis/voice-log")
async def voice_log(audio: UploadFile = File(...), date: str = Form(...), phone: Optional[str] = Form(None),
                    acc=Depends(current_account)):
    fn = v1().routes["/v1/voice-log"]
    return await call(acc, _phone_form(phone), LOGS, fn, audio=audio, date=date, x_user_id=acc["_id"])


@router.post("/solis/scan")
async def scan(image: UploadFile = File(...), phone: Optional[str] = Form(None), acc=Depends(current_account)):
    fn = v1().routes["/v1/vision/scan"]
    return await call(acc, _phone_form(phone), [], fn, image=image, x_user_id=acc["_id"])


class ScanConfirm(PhoneBody):
    confirm: Dict[str, Any]


@phone_route("/solis/scan/confirm", ["logs", "scan_notes"])
async def scan_confirm(body: ScanConfirm, acc=Depends(current_account)):
    import v1_features
    fn = v1().routes["/v1/vision/confirm"]
    return await call(acc, body.phone, ["logs", "scan_notes"], fn,
                      v1_features._ScanConfirm(**body.confirm), x_user_id=acc["_id"])


@router.post("/solis/chat-image")
async def chat_image(image: UploadFile = File(...), text: str = Form(""), phone: Optional[str] = Form(None),
                     acc=Depends(current_account)):
    fn = v1().routes["/v1/chat/image"]
    return await call(acc, _phone_form(phone), ["chat_messages"], fn, image=image, text=text, x_user_id=acc["_id"])


@router.get("/usage/today")
async def usage_today(acc=Depends(current_account)):
    return await v1().routes["/v1/usage/today"](x_user_id=acc["_id"])
