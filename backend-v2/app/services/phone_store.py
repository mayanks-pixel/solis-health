"""The phone's data for one request, and the `db` the domain core uses.

Health data and chat live on the phone. A request that needs them sends the
relevant collections in its body (`phone`); they are loaded into an in-memory
store for that request only, the domain code (domain/legacy_core.py, moved
from the old server.py) runs its usual queries against it, and the records it
created, changed or removed go back to the phone in `changes`. Nothing of it
reaches MongoDB.

Only the collections an endpoint declares are loaded, and the phone sends only
those, instead of today's "every collection on every request".

Server-side counters the domain code knows by their old names are mapped onto
the v2 collections:
  usage_meter      -> usage        (_id "<account>:<period>")
  sovereign_ladder -> usage        (_id "<account>:ladder:<YYYY-MM>")
  usage_daily      -> usage_daily  (user_id/date renamed account_id/day)
  voice_sessions   -> voice_sessions
"""
from __future__ import annotations

import contextvars
import copy
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

import mongomock_motor as _mm
from bson import json_util
from bson.json_util import DatetimeRepresentation, JSONOptions
from mongomock_motor import AsyncMongoMockClient

from app.db.mongo import db as server_db

PHONE_COLLECTIONS = frozenset({
    "logs", "biometrics", "activity", "chat_messages", "chat_sessions", "vault_protocol_logs",
    "daylight_exposure", "env_samples", "environment", "pollen_cache", "scan_notes",
})
# Profile keys that belong to the account (server), not to the phone's health profile.
ACCOUNT_KEYS = ("first_name", "last_name", "locale", "free_anchor")
SERVER_ONLY_KEYS = ("tier", "subscription_tier", "user_id")

_JSON = JSONOptions(datetime_representation=DatetimeRepresentation.ISO8601, tz_aware=False)


def _patch_to_list(cls):
    orig = cls.to_list

    async def to_list(self, length=None, *args, **kwargs):
        rows = await orig(self, length, *args, **kwargs)
        return rows[:length] if isinstance(length, int) and length >= 0 else rows
    cls.to_list = to_list


for _c in (_mm.AsyncCursor, _mm.AsyncCommandCursor, _mm.AsyncLatentCommandCursor):
    _patch_to_list(_c)


def _canon(doc: dict) -> str:
    return json_util.dumps(doc, sort_keys=True, json_options=_JSON)


class PhoneStore:
    def __init__(self, account: Dict[str, Any], tier: str, collections: Iterable[str]):
        self.account = account
        self.uid = account["_id"]
        self.tier = tier
        self.allowed = frozenset(collections) & PHONE_COLLECTIONS
        self.db = AsyncMongoMockClient(tz_aware=False)["phone"]
        self.initial: Dict[str, Dict[str, str]] = {}
        self.profile_initial: Optional[str] = None
        self.account_initial: Dict[str, Any] = {}

    def _server_fields(self) -> Dict[str, Any]:
        out = {k: self.account[k] for k in ACCOUNT_KEYS if self.account.get(k)}
        if out.get("first_name") or out.get("last_name"):
            out["name"] = " ".join(x for x in (out.get("first_name"), out.get("last_name")) if x)
        out["subscription_tier"] = self.tier
        out["tier"] = "free" if self.tier == "sanctuary" else "premium"
        return out

    async def seed(self, profile: Optional[dict], collections: Dict[str, List[dict]]) -> None:
        for c, docs in (collections or {}).items():
            if c not in self.allowed or not docs:
                continue
            clean = []
            for d in docs:
                if isinstance(d, dict):
                    d = dict(d)
                    d["_id"] = str(d.get("_id") or uuid.uuid4())
                    d["user_id"] = self.uid
                    clean.append(d)
            if clean:
                await self.db[c].insert_many(clean)
                self.initial[c] = {d["_id"]: _canon(d) for d in clean}
        health = {k: v for k, v in (profile or {}).items()
                  if k != "_id" and k not in ACCOUNT_KEYS and k not in SERVER_ONLY_KEYS and k != "name"}
        server = self._server_fields()
        self.account_initial = {k: server.get(k) for k in ACCOUNT_KEYS}
        if profile is not None or server:
            await self.db.profiles.insert_one({"_id": "profile", "user_id": self.uid, **health, **server})
            self.profile_initial = _canon(health) if profile is not None else None

    async def _final_profile(self) -> Optional[dict]:
        return await self.db.profiles.find_one({"user_id": self.uid}) or await self.db.profiles.find_one({})

    async def changes(self) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """(changes for the phone, account fields to save on the server)."""
        out: Dict[str, Any] = {}
        for c in sorted(self.allowed):
            init = self.initial.get(c, {})
            docs = await self.db[c].find({}).to_list(None)
            if not docs and not init:
                continue
            ups, seen = [], set()
            for d in docs:
                d["_id"] = str(d["_id"])
                seen.add(d["_id"])
                if init.get(d["_id"]) != _canon(d):
                    ups.append(d)
            dels = [i for i in init if i not in seen]
            if ups or dels:
                out[c] = {"upsert": ups, "delete": dels}
        account_updates: Dict[str, Any] = {}
        prof = await self._final_profile()
        if prof is not None:
            health = {k: v for k, v in prof.items()
                      if k != "_id" and k not in ACCOUNT_KEYS and k not in SERVER_ONLY_KEYS and k != "name"}
            if _canon(health) != self.profile_initial:
                out["profile"] = health
            for k in ACCOUNT_KEYS:
                if prof.get(k) != self.account_initial.get(k):
                    account_updates[k] = prof.get(k)
        return out, account_updates


_CTX: contextvars.ContextVar[Optional[PhoneStore]] = contextvars.ContextVar("solis_phone", default=None)


def current() -> PhoneStore:
    st = _CTX.get()
    if st is None:
        raise RuntimeError("phone data used outside a phone request")
    return st


# ---------------------------------------------------------------------------
# Server counters under their old names
# ---------------------------------------------------------------------------
class _Cursor:
    def __init__(self, rows: List[dict]):
        self.rows = rows

    def sort(self, *a, **k):
        return self

    def limit(self, n):
        self.rows = self.rows[:n]
        return self

    async def to_list(self, length=None):
        return self.rows if length is None else self.rows[:length]

    def __aiter__(self):
        self._i = iter(self.rows)
        return self

    async def __anext__(self):
        try:
            return next(self._i)
        except StopIteration:
            raise StopAsyncIteration


def _project(doc: Optional[dict], projection: Optional[dict]) -> Optional[dict]:
    if doc is None:
        return None
    if projection:
        inc = [k for k, v in projection.items() if v and k != "_id"]
        if inc:
            return {k: doc[k] for k in inc if k in doc}
    return doc


class _UsageShim:
    """usage_meter / sovereign_ladder docs ({user_id, month, counters}) stored in `usage`."""

    def __init__(self, prefix: str):
        self.prefix = prefix

    @property
    def coll(self):
        return server_db().usage

    def _q(self, filt: dict) -> Tuple[dict, Optional[str], Optional[str]]:
        f = dict(filt or {})
        uid, month = f.pop("user_id", None), f.pop("month", None)
        q: Dict[str, Any] = {}
        if uid is not None and month is not None:
            q["_id"] = f"{uid}:{self.prefix}{month}"
        elif uid is not None:
            q["account_id"] = uid
            q["period"] = ({"$regex": "^" + re.escape(self.prefix)} if self.prefix
                           else {"$not": re.compile("^ladder:")})
        q.update(f)
        return q, uid, month

    def _out(self, d: Optional[dict]) -> Optional[dict]:
        if d is None:
            return None
        d = dict(d)
        d.pop("_id", None)
        d["user_id"] = d.pop("account_id", None)
        d["month"] = str(d.pop("period", ""))[len(self.prefix):]
        return d

    async def find_one(self, filt=None, projection=None, **_):
        q, _, _ = self._q(filt)
        return _project(self._out(await self.coll.find_one(q)), projection)

    def find(self, filt=None, projection=None, **_):
        shim = self

        class _Lazy(_Cursor):
            async def to_list(self_, length=None):
                q, _, _ = shim._q(filt)
                rows = [_project(shim._out(d), projection) async for d in shim.coll.find(q)]
                return rows if length is None else rows[:length]
        return _Lazy([])

    async def update_one(self, filt, update, upsert=False, **_):
        q, uid, month = self._q(filt)
        upd = copy.deepcopy(update)
        for op in ("$set", "$setOnInsert"):
            if op in upd:
                upd[op] = {k: v for k, v in upd[op].items() if k not in ("user_id", "month")}
                if not upd[op]:
                    upd.pop(op)
        if upsert and uid is not None and month is not None:
            upd.setdefault("$setOnInsert", {}).update({"account_id": uid, "period": f"{self.prefix}{month}"})
        return await self.coll.update_one(q, upd, upsert=upsert)

    async def delete_many(self, filt, **_):
        q, _, _ = self._q(filt)
        return await self.coll.delete_many(q)


class _DailyShim:
    """v1_features' per-day counters ({_id, user_id, date, kind, count}) in `usage_daily`."""

    @property
    def coll(self):
        return server_db().usage_daily

    @staticmethod
    def _rename(d: dict) -> dict:
        d = dict(d)
        if "user_id" in d:
            d["account_id"] = d.pop("user_id")
        if "date" in d:
            d["day"] = d.pop("date")
        return d

    @staticmethod
    def _back(d: Optional[dict]) -> Optional[dict]:
        if d is None:
            return None
        d = dict(d)
        d["user_id"] = d.pop("account_id", None)
        d["date"] = d.pop("day", None)
        d.pop("expires_at", None)
        return d

    async def insert_one(self, doc, **_):
        d = self._rename(doc)
        d["expires_at"] = datetime.now(timezone.utc) + timedelta(days=2)
        return await self.coll.insert_one(d)

    async def update_one(self, filt, update, upsert=False, **_):
        return await self.coll.update_one(self._rename(filt), update, upsert=upsert)

    async def find_one(self, filt=None, projection=None, **_):
        return _project(self._back(await self.coll.find_one(self._rename(filt or {}))), projection)

    def find(self, filt=None, projection=None, **_):
        shim = self

        class _Lazy(_Cursor):
            async def to_list(self_, length=None):
                rows = [_project(shim._back(d), projection) async for d in shim.coll.find(shim._rename(filt or {}))]
                return rows if length is None else rows[:length]
        return _Lazy([])


_SERVER = {
    "usage_meter": _UsageShim(""),
    "sovereign_ladder": _UsageShim("ladder:"),
    "usage_daily": _DailyShim(),
}


class _DomainDB:
    """`db` for domain/legacy_core.py: phone collections for this request,
    v2 server collections for counters, nothing else."""

    def __getattr__(self, name: str):
        if name == "profiles" or name in PHONE_COLLECTIONS:
            st = current()
            if name != "profiles" and name not in st.allowed:
                raise RuntimeError(f"endpoint did not declare phone collection '{name}'")
            return st.db[name]
        if name in _SERVER:
            return _SERVER[name]
        if name == "voice_sessions":
            return server_db().voice_sessions
        raise RuntimeError(f"'{name}' is not a v2 collection")

    __getitem__ = __getattr__


db = _DomainDB()


async def run(account: Dict[str, Any], phone: Optional[dict], collections: Iterable[str], fn, *args, **kwargs):
    """Run domain function `fn` against this request's phone data.

    Returns (result, changes for the phone). Account fields the domain code
    changed (name, language, free-period anchor) are saved to `accounts`.
    """
    from app.services import accounts

    tier = await accounts.tier_for(account["_id"])
    store = PhoneStore(account, tier, collections)
    phone = phone or {}
    await store.seed(phone.get("profile"), phone.get("collections") or {})
    tok = _CTX.set(store)
    try:
        result = await fn(*args, **kwargs)
    finally:
        _CTX.reset(tok)
    changes, acct = await store.changes()
    if acct:
        sets = {k: v for k, v in acct.items() if v not in (None, "")}
        unsets = {k: "" for k, v in acct.items() if v in (None, "")}
        upd: Dict[str, Any] = {"$set": {**sets, "updated_at": accounts.now()}}
        if unsets:
            upd["$unset"] = unsets
        await server_db().accounts.update_one({"_id": account["_id"]}, upd)
    return result, changes
