"""[v2] Moved from the old backend; Apple link-provider and /auth/name removed
(name lives on the account: PATCH /v2/me).

Account linking, name choice, voice logging and zero-storage scanning.

Mounted onto the main /api router from server.py (register(api_router, ...)).
"""
from __future__ import annotations

import base64
import json
import logging
import re
import uuid
from zoneinfo import ZoneInfo
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError


logger = logging.getLogger("solis.v1")

# Labels shown on Today's Log (frontend/app/log.tsx SYMPTOMS). Voice notes
# may only select from this list so every pick maps to a real pill.
LOG_SYMPTOMS = [
    "Abdominal Cramps", "Acne", "Appetite Changes", "Bladder Incontinence",
    "Bloating", "Breast Pain", "Chills", "Constipation", "Diarrhoea", "Dry Skin",
    "Fatigue", "Hair Loss", "Headache", "Hot Flushes", "Irregular Cycles",
    "Lower Back Pain", "Memory Lapse", "Mood Changes", "Nausea", "Night Sweats",
    "Pelvic Pain", "Persistent Spotting", "Sexual Activity", "Sleep Changes",
    "Spotting", "Vaginal Dryness",
]

VOICE_LOG_SYSTEM = (
    "You turn a spoken health note into strict JSON for a cycle log.\n"
    "Return ONE JSON object with exactly these keys:\n"
    f"- symptoms: array; ONLY items from this list, exact spelling: {json.dumps(LOG_SYMPTOMS)}\n"
    '- flow: one of "none","light","medium","heavy" or null if not mentioned\n'
    "- mood: integer 1..5 or null if not mentioned\n"
    "- energy: integer 1..5 or null if not mentioned\n"
    "- pain: integer 0..5 or null if not mentioned\n"
    "- note: one short sentence summary\n"
    "Never invent symptoms the speaker did not describe. Map synonyms "
    '("cramps"→"Abdominal Cramps", "tired"→"Fatigue", "period"→flow). '
    "Respond with ONLY the JSON object."
)

SCAN_SYSTEM = (
    "You read the label in a photo of a supplement, medicine or prescription.\n"
    "Return ONE JSON object: {\"item_name\": str, \"kind\": \"supplement\"|\"prescription\"|"
    "\"medicine\"|\"other\", \"brand\": str|null, \"dose\": str|null, \"summary\": str}.\n"
    "Rules: summary = one or two neutral sentences describing what the label says. "
    "Never recommend, rate or vouch for a brand. For prescriptions or medicines never "
    "suggest changing a dose or timing -- say the prescriber or pharmacist is the "
    "authority. If there is no readable label, use kind \"other\" and say so. "
    "Respond with ONLY the JSON object."
)

OWNERSHIP_QUESTION = "Are you taking this yourself, or reviewing out of curiosity?"

SCAN_SAFETY_DIRECTIVE = (
    "\n\nSCANNED ITEM SAFETY (non-negotiable): she shared a scanned label. Never vouch "
    "for, rank or endorse any brand or product. For prescriptions and medicines, never "
    "suggest starting, stopping or changing a dose or timing -- defer clearly to her "
    "prescriber or pharmacist, and only explain what the label says and how it may "
    "relate to her cycle in general terms."
)

_MAX_IMAGE_BYTES = 8 * 1024 * 1024

# Resonance Fair Usage Policy (per account, per UK calendar day). "photo" counts
# Solis chat camera uploads only; label scans from Today's Log are unlimited.
DAILY_LIMITS = {"photo": 2, "voice_note": 10}
VOICE_NOTE_MAX_SECONDS = 20
_VOICE_GRACE_SECONDS = 2  # recorder stop latency


# Daily allowances follow the UK calendar day: they reset at 00:00
# Europe/London (GMT in winter, BST in summer), as the Terms state.
_UK = ZoneInfo("Europe/London")


def _today() -> str:
    return datetime.now(_UK).date().isoformat()


def _next_uk_midnight() -> datetime:
    tomorrow = datetime.now(_UK).date() + timedelta(days=1)
    return datetime(tomorrow.year, tomorrow.month, tomorrow.day, tzinfo=_UK)


async def take_daily_slot(db, uid: str, kind: str) -> None:
    """Count one use of `kind` today, or raise 429 when the allowance is used."""
    limit = DAILY_LIMITS[kind]
    key = f"{uid}:{_today()}:{kind}"
    r = await db.usage_daily.update_one({"_id": key, "count": {"$lt": limit}}, {"$inc": {"count": 1}})
    if r.modified_count:
        return
    try:
        await db.usage_daily.insert_one({"_id": key, "user_id": uid, "date": _today(), "kind": kind, "count": 1})
    except DuplicateKeyError:
        noun = "photo uploads" if kind == "photo" else "voice notes"
        raise HTTPException(status_code=429, detail={
            "code": "daily_limit",
            "kind": kind,
            "limit": limit,
            "message": f"You've used today's {limit} {noun}. They reset at midnight UK time.",
        })


async def give_back_daily_slot(db, uid: str, kind: str) -> None:
    """Refund a slot when processing failed through no fault of hers."""
    await db.usage_daily.update_one(
        {"_id": f"{uid}:{_today()}:{kind}", "count": {"$gt": 0}}, {"$inc": {"count": -1}},
    )


def audio_seconds(buf: bytes) -> Optional[float]:
    """Duration from an MP4/M4A `mvhd` box (what expo-audio records), or
    None when it can't be read (other formats are then not length-checked)."""
    i = buf.find(b"mvhd")
    if i < 0 or len(buf) < i + 32:
        return None
    version = buf[i + 4]
    try:
        if version == 1:
            timescale = int.from_bytes(buf[i + 24:i + 28], "big")
            duration = int.from_bytes(buf[i + 28:i + 36], "big")
        else:
            timescale = int.from_bytes(buf[i + 16:i + 20], "big")
            duration = int.from_bytes(buf[i + 20:i + 24], "big")
    except Exception:
        return None
    return duration / timescale if timescale else None

# Tests swap the LLM / Whisper calls here (no real audio or photos in CI).
_TEST_OVERRIDES: Optional[Dict[str, Any]] = None


def _dep(name: str, real):
    return (_TEST_OVERRIDES or {}).get(name, real)


def _json(raw: str) -> Dict[str, Any]:
    m = re.search(r"\{.*\}", raw or "", re.S)
    try:
        return json.loads(m.group(0)) if m else {}
    except ValueError:
        return {}


class _LinkBody(BaseModel):
    provider: str
    identity_token: Optional[str] = None        # apple
    authorization_code: Optional[str] = None    # apple
    session_id: Optional[str] = None            # google (Emergent)
    name: Optional[str] = None                  # display name the provider gave


class _NameBody(BaseModel):
    name: str


class _ScanConfirm(BaseModel):
    ownership: str  # "mine" | "curious"
    item_name: str
    kind: str = "other"
    brand: Optional[str] = None
    dose: Optional[str] = None
    summary: str = ""
    date: Optional[str] = None  # day the scan is logged to (defaults to today)


# Voice logging, label scanning and chat camera uploads are Resonance
# (£9.99) features; Sovereign and master accounts include them.
RESONANCE_FEATURE_TIERS = {"resonance", "sovereign"}


def register(router: APIRouter, *, db, require_uid: Callable[[Optional[str]], str],
             is_master: Callable[[str], bool] = lambda _u: False,
             llm_chat: Callable[[str, str], Any], transcribe_fn, upsert_log_fn, log_model,
             image_content_cls, user_message_cls,
             backfill_fn: Optional[Callable[[str], Any]] = None) -> None:

    async def require_resonance(uid: str) -> None:
        if is_master(uid):
            return
        prof = await db.profiles.find_one({"user_id": uid}, {"_id": 0, "subscription_tier": 1}) or {}
        if (prof.get("subscription_tier") or "sanctuary") not in RESONANCE_FEATURE_TIERS:
            raise HTTPException(status_code=402, detail={
                "code": "resonance_required",
                "message": "This feature is part of the Resonance plan (£9.99/month).",
            })

    @router.post("/v1/voice-log")
    async def voice_log(
        audio: UploadFile = File(...),
        date: str = Form(...),
        x_user_id: Optional[str] = Header(None),
    ):
        uid = require_uid(x_user_id)
        await require_resonance(uid)
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
            raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")
        head = await audio.read()
        await audio.seek(0)
        secs = audio_seconds(head)
        del head
        if secs is not None and secs > VOICE_NOTE_MAX_SECONDS + _VOICE_GRACE_SECONDS:
            raise HTTPException(status_code=413, detail={
                "code": "voice_note_too_long",
                "message": f"Voice notes can be up to {VOICE_NOTE_MAX_SECONDS} seconds.",
            })
        if not is_master(uid):
            await take_daily_slot(db, uid, "voice_note")
        try:
            transcript = (await _dep("transcribe", transcribe_fn)(audio=audio, x_user_id=uid))["text"].strip()
        except Exception:
            if not is_master(uid):
                await give_back_daily_slot(db, uid, "voice_note")
            raise
        if not transcript or len(transcript.split()) < 2:
            # Near-silent recordings make Whisper guess a word ("You").
            if not is_master(uid):
                await give_back_daily_slot(db, uid, "voice_note")
            raise HTTPException(status_code=422, detail="no_speech")
        raw = await _dep("llm", llm_chat)(f"voicelog-{uid}-{uuid.uuid4()}", VOICE_LOG_SYSTEM).send_message(
            user_message_cls(text=transcript)
        )
        p = _json(raw)
        picked = [s for s in (p.get("symptoms") or []) if s in LOG_SYMPTOMS]
        if backfill_fn:
            # An unlogged period day becomes Flow: Medium first, so the voice
            # note adds to it rather than saving the day as Flow: none.
            await backfill_fn(uid)
        existing = await db.logs.find_one({"user_id": uid, "date": date}, {"_id": 0}) or {}
        base = {k: existing[k] for k in log_model.model_fields if k in existing}
        base["date"] = date
        base["symptoms"] = sorted(set(base.get("symptoms") or []) | set(picked))
        if p.get("flow") in ("none", "light", "medium", "heavy"):
            base["flow"] = p["flow"]
        for k, lo in (("mood", 1), ("energy", 1), ("pain", 0)):
            if isinstance(p.get(k), int):
                base[k] = max(lo, min(5, p[k]))
        await upsert_log_fn(log_model(**base), x_user_id=uid)
        return {
            "transcript": transcript,
            "added_symptoms": picked,
            "flow": p.get("flow"),
            "mood": p.get("mood"),
            "energy": p.get("energy"),
            "pain": p.get("pain"),
            "note": p.get("note"),
            "log": base,
        }

    @router.get("/v1/usage/today")
    async def usage_today(x_user_id: Optional[str] = Header(None)):
        uid = require_uid(x_user_id)
        rows = await db.usage_daily.find({"user_id": uid, "date": _today()}, {"_id": 0}).to_list(10)
        used = {r["kind"]: r["count"] for r in rows}
        return {
            "date": _today(),
            "resets_at": _next_uk_midnight().isoformat(),
            "limits": DAILY_LIMITS,
            "used": {k: used.get(k, 0) for k in DAILY_LIMITS},
            "voice_note_max_seconds": VOICE_NOTE_MAX_SECONDS,
        }

    @router.post("/v1/vision/scan")
    async def vision_scan(image: UploadFile = File(...), x_user_id: Optional[str] = Header(None)):
        uid = require_uid(x_user_id)
        await require_resonance(uid)
        buf = await image.read()
        try:
            if not buf:
                raise HTTPException(status_code=400, detail="empty_image")
            if len(buf) > _MAX_IMAGE_BYTES:
                raise HTTPException(status_code=413, detail="image_too_large")
            b64 = base64.b64encode(buf).decode("ascii")
        finally:
            # Zero-storage: the photo only ever lives in this request's memory.
            del buf
            await image.close()
        try:
            raw = await _dep("llm", llm_chat)(f"scan-{uid}-{uuid.uuid4()}", SCAN_SYSTEM).send_message(
                user_message_cls(text="Read this label.", file_contents=[image_content_cls(image_base64=b64)])
            )
        except Exception:
            logger.exception("vision scan failed")
            raise HTTPException(status_code=422, detail={
                "code": "unreadable_image",
                "message": "Solis couldn't read that photo. Try again with the label in focus and good light.",
            })
        finally:
            del b64
        r = _json(raw)
        result = {
            "item_name": str(r.get("item_name") or "Unknown item")[:120],
            "kind": r.get("kind") if r.get("kind") in ("supplement", "prescription", "medicine", "other") else "other",
            "brand": r.get("brand"),
            "dose": r.get("dose"),
            "summary": str(r.get("summary") or "")[:600],
        }
        return {"result": result, "stored": False, "image_retained": False,
                "ownership_question": OWNERSHIP_QUESTION}

    @router.post("/v1/vision/confirm")
    async def vision_confirm(body: _ScanConfirm, x_user_id: Optional[str] = Header(None)):
        uid = require_uid(x_user_id)
        if body.ownership not in ("mine", "curious"):
            raise HTTPException(status_code=400, detail="ownership must be mine|curious")
        if body.ownership == "curious":
            return {"saved": False}
        doc = {
            "id": str(uuid.uuid4()), "user_id": uid, "item_name": body.item_name[:120],
            "kind": body.kind, "brand": body.brand, "dose": body.dose,
            "summary": body.summary[:600], "created_at": datetime.now(timezone.utc),
        }
        await db.scan_notes.insert_one(doc)
        doc.pop("_id", None)
        # Timeline: append the extracted details to the day's log notes so
        # dosage / sensitivities stay in her history (the photo is not kept).
        day = body.date or _today()
        parts = [body.item_name[:120]]
        if body.brand:
            parts.append(body.brand)
        if body.dose:
            parts.append(body.dose)
        line = f"[Scanned {body.kind}] " + " · ".join(p for p in parts if p)
        if body.summary:
            line += f" — {body.summary[:300]}"
        existing = await db.logs.find_one({"user_id": uid, "date": day}, {"_id": 0}) or {}
        base = {k: existing[k] for k in log_model.model_fields if k in existing}
        base.update({"date": day, "notes": ((existing.get("notes") or "") + "\n" + line).strip()})
        await upsert_log_fn(log_model(**base), x_user_id=uid)
        doc["log_date"] = day
        doc["created_at"] = doc["created_at"].isoformat()
        return {"saved": True, "note": doc}


CHAT_IMAGE_SYSTEM = (
    "You are Solis, a warm, precise cycle-health companion. The user shared a "
    "photo (e.g. a medical letter, lab sheet or symptom photo) in chat. Describe "
    "what you can actually see, explain it in plain language and relate it to "
    "her cycle where relevant. Never diagnose; for anything clinical defer to her "
    "GP or specialist. Never vouch for brands. For prescriptions never suggest "
    "changing a dose or timing. Plain text, no markdown, under 180 words."
)


def register_chat_image(router: APIRouter, *, db, require_uid, is_master, llm_chat,
                        image_content_cls, user_message_cls, message_model) -> None:
    """POST /api/v1/chat/image -- Resonance-only image analysis in chat.

    The photo is read in memory and discarded; only the text exchange is
    saved to chat history.
    """

    @router.post("/v1/chat/image")
    async def chat_image(
        image: UploadFile = File(...),
        text: str = Form(""),
        x_user_id: Optional[str] = Header(None),
    ):
        uid = require_uid(x_user_id)
        if not is_master(uid):
            prof = await db.profiles.find_one({"user_id": uid}, {"_id": 0, "subscription_tier": 1}) or {}
            if (prof.get("subscription_tier") or "sanctuary") not in RESONANCE_FEATURE_TIERS:
                raise HTTPException(status_code=402, detail={"code": "resonance_required"})
            await take_daily_slot(db, uid, "photo")
        buf = await image.read()
        try:
            if not buf or len(buf) > _MAX_IMAGE_BYTES:
                raise HTTPException(status_code=400, detail="bad_image")
            b64 = base64.b64encode(buf).decode("ascii")
        finally:
            del buf
            await image.close()
        prompt = (text or "").strip()[:1000] or "What do you see in this photo?"
        try:
            reply = await _dep("llm", llm_chat)(f"chatimg-{uid}-{uuid.uuid4()}", CHAT_IMAGE_SYSTEM).send_message(
                user_message_cls(text=prompt, file_contents=[image_content_cls(image_base64=b64)])
            )
        except Exception:
            if not is_master(uid):
                await give_back_daily_slot(db, uid, "photo")
            logger.exception("chat image failed")
            raise HTTPException(status_code=422, detail={
                "code": "unreadable_image",
                "message": "Solis couldn't read that photo. It didn't count toward today's chat photos.",
            })
        finally:
            del b64
        user_msg = message_model(user_id=uid, role="user", text=f"📷 {prompt}")
        asst_msg = message_model(user_id=uid, role="assistant", text=str(reply).strip())
        await db.chat_messages.insert_one(user_msg.model_dump())
        await db.chat_messages.insert_one(asst_msg.model_dump())
        return {"user_message": user_msg.model_dump(mode="json"),
                "assistant_message": asst_msg.model_dump(mode="json"),
                "image_retained": False}
