"""Functions of the old server that changed meaning in v2. legacy_core.py
imports these at its end, so they replace the originals by name.

* the account id IS the user id (no guest ids / aliases);
* plans come from RevenueCat subscriptions (accounts.active_subscription);
* the free period anchor lives on the account;
* "no AI configured" is a clean 503, not a 500.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Set, Tuple

from app.db.mongo import db as server_db
from app.errors import ApiError
from app.providers import llm
from app.services import accounts
from app.services.phone_store import current

FREE_PERIOD_DAYS = 30


def _require_uid(x_user_id: Optional[str]) -> str:
    if not x_user_id:
        raise ApiError(401, "unauthorized", "Sign in again.")
    return x_user_id


def _is_master(uid: str) -> bool:
    return accounts.is_master(uid)


def _ensure_llm_key() -> None:
    if llm.chat_provider() == "none":
        raise ApiError(503, "ai_unavailable", "No AI provider is configured on this server.")


async def _allowance_period(uid: str) -> tuple:
    """(usage key, resets_at). Paid: the current Play billing period (a renewal
    moves expires_at -> fresh minutes). Free: rolling 30 days from the
    account's free_anchor, set once and never moved back."""
    now = datetime.now(timezone.utc)
    sub = await accounts.active_subscription(uid)
    exp = (sub or {}).get("expires_at")
    if sub and isinstance(exp, datetime):
        exp = exp if exp.tzinfo else exp.replace(tzinfo=timezone.utc)
        return f"sub:{exp.date().isoformat()}", exp
    acc = await server_db().accounts.find_one({"_id": uid}, {"free_anchor": 1}) or {}
    anchor_iso = acc.get("free_anchor")
    if not anchor_iso:
        anchor_iso = now.date().isoformat()
        await server_db().accounts.update_one(
            {"_id": uid, "free_anchor": {"$exists": False}}, {"$set": {"free_anchor": anchor_iso}})
        acc = await server_db().accounts.find_one({"_id": uid}, {"free_anchor": 1}) or {}
        anchor_iso = acc.get("free_anchor") or anchor_iso
    try:
        anchor = datetime.strptime(anchor_iso, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        anchor = now
    n = max(0, (now - anchor).days // FREE_PERIOD_DAYS)
    start = anchor + timedelta(days=FREE_PERIOD_DAYS * n)
    return f"free:{start.date().isoformat()}", start + timedelta(days=FREE_PERIOD_DAYS)


async def _authority_access(x_user_id: Optional[str]) -> Tuple[Optional[int], Optional[Set[str]]]:
    from app.api.vault import access
    acc = await server_db().accounts.find_one({"_id": x_user_id}) if x_user_id else None
    return await access(acc)
