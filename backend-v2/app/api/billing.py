"""Plans and purchases (Google Play via RevenueCat)."""
from __future__ import annotations

import hmac
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, Request

from app.api.account import account_view
from app.api.deps import current_account
from app.config import settings
from app.errors import ApiError
from app.services import billing

router = APIRouter(tags=["billing"])


@router.post("/billing/revenuecat/webhook")
async def revenuecat_webhook(request: Request, authorization: Optional[str] = Header(None)):
    secret = settings.revenuecat_webhook_secret
    if not secret or not authorization or not hmac.compare_digest(authorization, f"Bearer {secret}"):
        raise ApiError(401, "unauthorized", "Bad webhook credentials.")
    try:
        body = await request.json()
    except ValueError:
        raise ApiError(400, "bad_request", "Body must be JSON.")
    return await billing.handle_webhook(body if isinstance(body, dict) else {})


@router.post("/billing/refresh")
async def billing_refresh(acc: Dict[str, Any] = Depends(current_account)):
    try:
        written = await billing.refresh_from_revenuecat(acc["_id"])
    except Exception:
        raise ApiError(502, "revenuecat_unreachable", "Could not reach RevenueCat; your plan will update shortly.")
    view = await account_view(acc)
    return {"written": written, "tier": view["tier"], "subscription": view["subscription"]}


@router.get("/billing/status")
async def billing_status(acc: Dict[str, Any] = Depends(current_account)):
    from subscription import get_tier, tier_ids  # domain/subscription.py, unchanged

    view = await account_view(acc)
    return {"tier": view["tier"], "plan": get_tier(view["tier"]), "subscription": view["subscription"],
            "plans": [get_tier(t) for t in tier_ids()]}
