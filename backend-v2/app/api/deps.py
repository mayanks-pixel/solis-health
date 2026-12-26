"""Request dependencies: the signed-in account."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import Header

from app.errors import ApiError
from app.services import accounts


def _bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token.strip() else None


async def current_account(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    acc = await accounts.account_for_token(_bearer(authorization))
    if not acc:
        raise ApiError(401, "unauthorized", "Sign in again.")
    return acc


async def optional_account(authorization: Optional[str] = Header(None)) -> Optional[Dict[str, Any]]:
    return await accounts.account_for_token(_bearer(authorization))
