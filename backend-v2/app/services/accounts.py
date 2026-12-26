"""Accounts, sessions and the plan an account is on.

The plan is never stored on the account: it is computed from the account's
active subscription every time. That is what removes the old race where a
late request wrote the default plan back over a fresh purchase.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Optional

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.config import TIER_RANK, settings
from app.db.mongo import db
from app.errors import ApiError


def now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def new_session(account_id: str, device_id: Optional[str] = None) -> str:
    token = secrets.token_urlsafe(32)
    doc: Dict[str, Any] = {"_id": _hash(token), "account_id": account_id, "created_at": now(),
                           "expires_at": now() + timedelta(days=settings.session_days)}
    if device_id:
        doc["device_id"] = device_id[:128]
    await db().sessions.insert_one(doc)
    return token


async def account_for_token(token: Optional[str]) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    s = await db().sessions.find_one({"_id": _hash(token)})
    if not s:
        return None
    exp = s.get("expires_at")
    if exp and exp <= now():
        return None
    return await db().accounts.find_one({"_id": s["account_id"]})


async def create_guest() -> Dict[str, Any]:
    t = now()
    doc = {"_id": str(uuid.uuid4()), "kind": "guest", "created_at": t, "updated_at": t}
    await db().accounts.insert_one(doc)
    return doc


# ---- email + password ----------------------------------------------------------
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
PASSWORD_MIN, PASSWORD_MAX = 8, 128
MAX_FAILED_LOGINS = 10            # then the account is locked for LOCK_MINUTES
LOCK_MINUTES = 15
# scrypt (stdlib): 16 MiB of memory per hash, so a stolen table is slow to crack.
_N, _R, _P = 2 ** 14, 8, 1


def normalize_email(email: str) -> str:
    e = (email or "").strip().lower()
    if len(e) > 320 or not EMAIL_RE.match(e):
        raise ApiError(422, "invalid_email", "Enter a valid email address.")
    return e


def check_password_rules(password: str) -> None:
    if not isinstance(password, str) or not (PASSWORD_MIN <= len(password) <= PASSWORD_MAX):
        raise ApiError(422, "weak_password", f"Password must be {PASSWORD_MIN}-{PASSWORD_MAX} characters.")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: Optional[str]) -> bool:
    try:
        algo, n, r, p, salt, want = (stored or "").split("$")
        if algo != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p),
                            dklen=len(want) // 2)
        return hmac.compare_digest(dk.hex(), want)
    except (ValueError, TypeError):
        return False


# Spent on unknown emails too, so response time doesn't reveal which emails exist.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(12))


async def register_email(email: str, password: str, current: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """A new email account. Signed up from a guest session, the guest account
    is upgraded in place, so the account id (and the phone's data filed under
    it) stays the same."""
    e = normalize_email(email)
    check_password_rules(password)
    fields: Dict[str, Any] = {"kind": "email", "email": e, "password_hash": hash_password(password),
                              "password_changed_at": now(), "updated_at": now()}
    try:
        if current and current.get("kind") == "guest":
            up = await db().accounts.find_one_and_update(
                {"_id": current["_id"], "kind": "guest"}, {"$set": fields},
                return_document=ReturnDocument.AFTER,
            )
            if up:
                return up
        doc = {"_id": str(uuid.uuid4()), "created_at": now(), **fields}
        await db().accounts.insert_one(doc)
        return doc
    except DuplicateKeyError:
        raise ApiError(409, "email_in_use", "An account with this email already exists. Sign in instead.")


async def login_email(email: str, password: str) -> Dict[str, Any]:
    bad = ApiError(401, "invalid_credentials", "Email or password is incorrect.")
    try:
        e = normalize_email(email)
    except ApiError:
        raise bad
    acc = await db().accounts.find_one({"email": e, "kind": "email"})
    if not acc:
        verify_password(password, _DUMMY_HASH)
        raise bad
    locked = acc.get("locked_until")
    if locked and locked > now():
        mins = max(1, int((locked - now()).total_seconds() // 60) + 1)
        raise ApiError(429, "account_locked", f"Too many wrong passwords. Try again in {mins} minutes.")
    if not verify_password(password, acc.get("password_hash")):
        failed = int(acc.get("failed_logins") or 0) + 1
        upd: Dict[str, Any] = {"failed_logins": failed}
        if failed >= MAX_FAILED_LOGINS:
            upd = {"failed_logins": 0, "locked_until": now() + timedelta(minutes=LOCK_MINUTES)}
        await db().accounts.update_one({"_id": acc["_id"]}, {"$set": upd})
        raise bad
    if acc.get("failed_logins") or acc.get("locked_until"):
        await db().accounts.update_one({"_id": acc["_id"]}, {"$unset": {"failed_logins": "", "locked_until": ""}})
    return acc


async def change_password(acc: Dict[str, Any], current_password: str, new_password: str) -> None:
    """Every other session (other phones) is signed out."""
    if acc.get("kind") != "email" or not verify_password(current_password, acc.get("password_hash")):
        raise ApiError(401, "invalid_credentials", "Current password is incorrect.")
    check_password_rules(new_password)
    await db().accounts.update_one({"_id": acc["_id"]}, {"$set": {
        "password_hash": hash_password(new_password), "password_changed_at": now(), "updated_at": now()}})
    await db().sessions.delete_many({"account_id": acc["_id"]})


def age_from(dob: Optional[str], today: Optional[date] = None) -> Optional[int]:
    if not dob:
        return None
    try:
        d = date.fromisoformat(dob)
    except ValueError:
        return None
    t = today or now().date()
    return t.year - d.year - ((t.month, t.day) < (d.month, d.day))


def is_master(account_id: str) -> bool:
    return account_id in settings.master_account_ids


async def active_subscription(account_id: str) -> Optional[Dict[str, Any]]:
    best = None
    async for s in db().subscriptions.find({"account_id": account_id, "status": {"$in": ["active", "grace"]}}):
        exp = s.get("expires_at")
        if exp is not None and exp <= now():
            continue
        if best is None or TIER_RANK.get(s["tier"], 0) > TIER_RANK.get(best["tier"], 0):
            best = s
    return best


async def tier_for(account_id: str) -> str:
    sub = await active_subscription(account_id)
    return sub["tier"] if sub else "sanctuary"


async def delete_account(account_id: str) -> Dict[str, int]:
    d = db()
    out = {}
    for name, q in (("sessions", {"account_id": account_id}), ("subscriptions", {"account_id": account_id}),
                    ("usage", {"account_id": account_id}), ("usage_daily", {"account_id": account_id}),
                    ("backup_keys", {"_id": account_id}), ("accounts", {"_id": account_id})):
        out[name] = (await d[name].delete_many(q)).deleted_count
    return out
