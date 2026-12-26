"""Google Play subscriptions through RevenueCat.

The app calls `Purchases.logIn(<account_id>)`, so RevenueCat's app_user_id IS
our account id. Two ways in, one record per (account, product):

* webhook  -- RevenueCat pushes every purchase / renewal / expiry event;
* refresh  -- right after a purchase the app asks us to read the subscriber
              from RevenueCat's REST API, so the plan unlocks without waiting
              for the webhook.

A subscription gives a plan only while status is active/grace and it has not
expired (see accounts.active_subscription).
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import httpx
from pymongo.errors import DuplicateKeyError

from app.config import ENTITLEMENT_TO_TIER, PRODUCT_TO_TIER, settings
from app.db.mongo import db
from app.services.accounts import now

log = logging.getLogger("solis.billing")

ACTIVE_TYPES = {"INITIAL_PURCHASE", "RENEWAL", "UNCANCELLATION", "PRODUCT_CHANGE", "NON_RENEWING_PURCHASE"}


def _ms(v: Any) -> Optional[datetime]:
    try:
        return datetime.fromtimestamp(int(v) / 1000, tz=timezone.utc) if v else None
    except (TypeError, ValueError):
        return None


def _iso(v: Any) -> Optional[datetime]:
    if not v:
        return None
    try:
        return datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None


def tier_of(entitlements, product_id: Optional[str]) -> Optional[str]:
    for e in entitlements or []:
        if e in ENTITLEMENT_TO_TIER:
            return ENTITLEMENT_TO_TIER[e]
    return PRODUCT_TO_TIER.get(product_id or "")


def sub_id(account_id: str, product_id: str) -> str:
    return f"{account_id}:{product_id}"


async def _upsert(account_id: str, product_id: str, tier: str, status: str, expires_at: Optional[datetime],
                  will_renew: bool, store: str, at: datetime, entitlement: Optional[str]) -> bool:
    """Write unless a newer update for this subscription is already stored."""
    doc = {"account_id": account_id, "product_id": product_id, "tier": tier, "status": status,
           "expires_at": expires_at, "will_renew": will_renew, "store": store, "updated_at": at}
    if entitlement:
        doc["entitlement"] = entitlement
    _id = sub_id(account_id, product_id)
    res = await db().subscriptions.update_one(
        {"_id": _id, "$or": [{"updated_at": {"$lte": at}}, {"updated_at": {"$exists": False}}]},
        {"$set": doc},
    )
    if res.matched_count:
        return True
    try:
        await db().subscriptions.insert_one({"_id": _id, **doc})
        return True
    except DuplicateKeyError:
        return False  # a newer event already landed


async def handle_webhook(body: Dict[str, Any]) -> Dict[str, Any]:
    ev = body.get("event") or {}
    ev_id = str(ev.get("id") or "")
    etype = str(ev.get("type") or "")
    if not ev_id:
        return {"ignored": "no_event_id"}
    try:
        await db().events.insert_one({"_id": f"rc:{ev_id}", "source": "revenuecat", "received_at": now()})
    except DuplicateKeyError:
        return {"ignored": "duplicate"}
    if etype == "TEST":
        return {"ok": True, "type": etype}
    if etype == "TRANSFER":
        frm = (ev.get("transferred_from") or [None])[0]
        to = (ev.get("transferred_to") or [None])[0]
        moved = 0
        if frm and to:
            async for s in db().subscriptions.find({"account_id": frm}):
                await _upsert(to, s["product_id"], s["tier"], s["status"], s.get("expires_at"),
                              bool(s.get("will_renew")), s.get("store", ""), now(), s.get("entitlement"))
                await db().subscriptions.delete_one({"_id": s["_id"]})
                moved += 1
        return {"ok": True, "type": etype, "moved": moved}

    account_id = str(ev.get("app_user_id") or "")
    product_id = str(ev.get("product_id") or "")
    ents = ev.get("entitlement_ids") or ([ev["entitlement_id"]] if ev.get("entitlement_id") else [])
    tier = tier_of(ents, product_id)
    if not account_id or not product_id or not tier:
        log.warning("revenuecat event %s %s: unknown user/product (%s/%s)", ev_id, etype, account_id, product_id)
        return {"ignored": "unknown_product_or_user"}
    if not await db().accounts.find_one({"_id": account_id}, {"_id": 1}):
        return {"ignored": "unknown_account"}

    expires = _ms(ev.get("expiration_at_ms"))
    at = _ms(ev.get("event_timestamp_ms")) or now()
    will_renew = etype not in ("CANCELLATION", "EXPIRATION")
    if etype in ACTIVE_TYPES or etype == "CANCELLATION":
        status = "active"  # a cancelled plan stays usable until it expires
    elif etype == "EXPIRATION":
        status = "expired"
    elif etype == "BILLING_ISSUE":
        status = "grace" if _ms(ev.get("grace_period_expiration_at_ms")) else "on_hold"
    elif etype == "SUBSCRIPTION_PAUSED":
        status = "on_hold"
    else:
        return {"ignored": f"type:{etype}"}
    if status == "grace":
        expires = _ms(ev.get("grace_period_expiration_at_ms")) or expires
    applied = await _upsert(account_id, product_id, tier, status, expires, will_renew,
                            str(ev.get("store") or "PLAY_STORE"), at, ents[0] if ents else None)
    return {"ok": True, "type": etype, "applied": applied}


async def refresh_from_revenuecat(account_id: str) -> int:
    """Read the subscriber from RevenueCat and store what it says. Returns the
    number of subscriptions written (0 when RevenueCat is not configured)."""
    if not settings.revenuecat_api_key:
        return 0
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(f"https://api.revenuecat.com/v1/subscribers/{account_id}",
                             headers={"Authorization": f"Bearer {settings.revenuecat_api_key}"})
    r.raise_for_status()
    sub = (r.json() or {}).get("subscriber") or {}
    ent_by_product = {e.get("product_identifier"): k for k, e in (sub.get("entitlements") or {}).items()}
    n = 0
    for product_id, s in (sub.get("subscriptions") or {}).items():
        ent = ent_by_product.get(product_id)
        tier = tier_of([ent] if ent else [], product_id)
        if not tier:
            continue
        expires = _iso(s.get("expires_date"))
        if s.get("billing_issues_detected_at") and expires and expires > now():
            status = "grace"
        elif expires and expires <= now():
            status = "expired"
        else:
            status = "active"
        if await _upsert(account_id, product_id, tier, status, expires,
                         not s.get("unsubscribe_detected_at"), str(s.get("store") or "play_store"), now(), ent):
            n += 1
    return n
