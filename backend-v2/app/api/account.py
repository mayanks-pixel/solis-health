"""Sign-in and the account (name, country, date of birth, language).

Email + password. A phone that has not signed in yet gets a guest account
from /auth/device; /auth/register upgrades that same account in place, and
/auth/login on another phone returns it.
"""
from __future__ import annotations

import re
from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field, field_validator

from app.api.deps import _bearer, current_account, optional_account
from app.db.mongo import db
from app.errors import ApiError
from app.services import accounts

router = APIRouter(tags=["account"])


class DeviceIn(BaseModel):
    device_id: Optional[str] = Field(default=None, max_length=128)


class EmailIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)
    device_id: Optional[str] = Field(default=None, max_length=128)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


class SessionOut(BaseModel):
    token: str
    account_id: str
    kind: str


class AccountPatch(BaseModel):
    first_name: Optional[str] = Field(default=None, max_length=80)
    last_name: Optional[str] = Field(default=None, max_length=80)
    country: Optional[str] = None
    date_of_birth: Optional[str] = None
    locale: Optional[str] = Field(default=None, max_length=16)

    @field_validator("country")
    @classmethod
    def _country(cls, v):
        if v is None or v == "":
            return v
        v = v.strip().upper()
        if not re.fullmatch(r"[A-Z]{2}", v):
            raise ValueError("country must be an ISO 3166 two-letter code")
        return v

    @field_validator("date_of_birth")
    @classmethod
    def _dob(cls, v):
        if v is None or v == "":
            return v
        try:
            d = date.fromisoformat(v)
        except ValueError:
            raise ValueError("date_of_birth must be YYYY-MM-DD")
        if not (1900 <= d.year) or accounts.age_from(v) is None or accounts.age_from(v) < 10:
            raise ValueError("date_of_birth is not a plausible birth date")
        return v


async def account_view(acc: Dict[str, Any]) -> Dict[str, Any]:
    sub = await accounts.active_subscription(acc["_id"])
    return {
        "account_id": acc["_id"],
        "kind": acc["kind"],
        "email": acc.get("email"),
        "first_name": acc.get("first_name"),
        "last_name": acc.get("last_name"),
        "country": acc.get("country"),
        "date_of_birth": acc.get("date_of_birth"),
        "age": accounts.age_from(acc.get("date_of_birth")),
        "locale": acc.get("locale"),
        "tier": sub["tier"] if sub else "sanctuary",
        "subscription": None if not sub else {
            "tier": sub["tier"], "status": sub["status"], "product_id": sub.get("product_id"),
            "expires_at": sub.get("expires_at"), "will_renew": sub.get("will_renew"),
        },
    }


@router.post("/auth/device", response_model=SessionOut)
async def auth_device(body: DeviceIn):
    acc = await accounts.create_guest()
    return SessionOut(token=await accounts.new_session(acc["_id"], body.device_id), account_id=acc["_id"], kind="guest")


@router.post("/auth/register", response_model=SessionOut)
async def auth_register(body: EmailIn, current: Optional[Dict[str, Any]] = Depends(optional_account)):
    acc = await accounts.register_email(body.email, body.password, current)
    return SessionOut(token=await accounts.new_session(acc["_id"], body.device_id), account_id=acc["_id"], kind=acc["kind"])


@router.post("/auth/login", response_model=SessionOut)
async def auth_login(body: EmailIn):
    acc = await accounts.login_email(body.email, body.password)
    return SessionOut(token=await accounts.new_session(acc["_id"], body.device_id), account_id=acc["_id"], kind=acc["kind"])


@router.post("/auth/password", response_model=SessionOut)
async def auth_password(body: PasswordChange, acc: Dict[str, Any] = Depends(current_account)):
    """Change the password; other phones are signed out, this one gets a new session."""
    await accounts.change_password(acc, body.current_password, body.new_password)
    return SessionOut(token=await accounts.new_session(acc["_id"]), account_id=acc["_id"], kind=acc["kind"])


@router.post("/auth/logout")
async def auth_logout(authorization: Optional[str] = Header(None)):
    tok = _bearer(authorization)
    if tok:
        await db().sessions.delete_one({"_id": accounts._hash(tok)})
    return {"ok": True}


@router.get("/me")
async def me(acc: Dict[str, Any] = Depends(current_account)):
    return await account_view(acc)


@router.patch("/me")
async def patch_me(body: AccountPatch, acc: Dict[str, Any] = Depends(current_account)):
    sets: Dict[str, Any] = {}
    unsets: Dict[str, str] = {}
    for k, v in body.model_dump(exclude_unset=True).items():
        if v in (None, ""):
            unsets[k] = ""
        else:
            sets[k] = v.strip() if isinstance(v, str) else v
    upd: Dict[str, Any] = {"$set": {**sets, "updated_at": accounts.now()}}
    if unsets:
        upd["$unset"] = unsets
    await db().accounts.update_one({"_id": acc["_id"]}, upd)
    return await account_view(await db().accounts.find_one({"_id": acc["_id"]}))


@router.delete("/me")
async def delete_me(acc: Dict[str, Any] = Depends(current_account)):
    """Google Play policy: in-app account deletion. Health data is on the
    phone; the app wipes its local store after this returns."""
    return {"deleted": await accounts.delete_account(acc["_id"])}
