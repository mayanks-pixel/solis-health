"""Adapter for backend-v2 (Android API under /v2).

Maps the domain operations of adapters/base.py onto the v2 endpoints and
translates v2 responses back into the shapes the goldens were recorded in, so
one set of goldens judges both backends. Only transport and envelope differ;
any difference in content is a real behaviour change.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional
from urllib.parse import quote, urlencode

import requests
from pymongo import MongoClient

from harness import register_uid

from .base import Backend
from .legacy import HEALTH_COLLECTIONS, _Phone


def _legacy_detail(status: int, body: Any) -> Any:
    """v2 {"error": {code, message, ...}} -> the old {"detail": ...} body."""
    if not (isinstance(body, dict) and isinstance(body.get("error"), dict)):
        return body
    err = dict(body["error"])
    if "detail" in err:  # structured domain error, carried whole
        return {"detail": err["detail"]}
    code = err.pop("code", None)
    msg = err.pop("message", None)
    if code == "upgrade_required":
        return {"detail": {"code": code, "message": msg, **err}}
    return {"detail": msg}


# Fields v2 added on purpose that the old backend never had. Left out of the
# comparison only while empty: a real value still has to match the goldens.
V2_ONLY_NULLABLE = ("skin_temp_delta",)  # Health Connect SkinTemperature (Android)


def _strip_v2_only(x: Any) -> Any:
    if isinstance(x, dict):
        return {k: _strip_v2_only(v) for k, v in x.items() if not (k in V2_ONLY_NULLABLE and v is None)}
    if isinstance(x, list):
        return [_strip_v2_only(v) for v in x]
    return x


class V2Backend(Backend):
    def __init__(self, base_url: str, mongo_url: str, db_name: str):
        self.base = base_url.rstrip("/") + "/v2"
        self.db = MongoClient(mongo_url, tz_aware=True)[db_name]
        self.tokens: Dict[str, str] = {}
        self.phones: Dict[str, _Phone] = {}
        self._manifest: Optional[Dict[str, list]] = None

    # ---- transport -------------------------------------------------------------
    def _req(self, method: str, path: str, uid: Optional[str] = None, body: Any = None,
             params: Optional[dict] = None, timeout: int = 60) -> Dict[str, Any]:
        h = {"Authorization": f"Bearer {self.tokens[uid]}"} if uid else {}
        url = self.base + path + (("?" + urlencode(params)) if params else "")
        r = requests.request(method, url, json=body, headers=h, timeout=timeout)
        try:
            data = r.json()
        except ValueError:
            data = r.text
        if r.status_code >= 400:
            data = _legacy_detail(r.status_code, data)
        return {"status": r.status_code, "data": _strip_v2_only(data)}

    # ---- phone-data endpoints ----------------------------------------------------
    def manifest(self) -> Dict[str, list]:
        if self._manifest is None:
            self._manifest = requests.get(self.base + "/phone-manifest", timeout=30).json()["collections"]
        return self._manifest

    def phone_call(self, uid: str, path: str, extra: Optional[dict] = None, timeout: int = 60) -> Dict[str, Any]:
        """POST a phone endpoint with the phone's data, as the app does, and
        save the changes that come back. Returns {"status", "data"}."""
        p = self.phones.setdefault(uid, _Phone())
        cols = self.manifest()["POST /v2" + path]
        body = {"phone": {"profile": p.profile, "collections": {c: p.cols.get(c, []) for c in cols}}, **(extra or {})}
        r = self._req("POST", path, uid, body=body, timeout=timeout)
        if r["status"] < 400 and isinstance(r["data"], dict) and "changes" in r["data"]:
            p.apply(r["data"]["changes"] or {})
            return {"status": r["status"], "data": r["data"]["data"]}
        return r

    def _ok(self, r: Dict[str, Any]) -> Any:
        assert r["status"] < 400, f"HTTP {r['status']}: {r['data']}"
        return r["data"]

    # ---- users -------------------------------------------------------------------
    def new_user(self) -> str:
        r = self._req("POST", "/auth/device", body={})
        assert r["status"] == 200, r
        uid = register_uid(r["data"]["account_id"])
        self.tokens[uid] = r["data"]["token"]
        self._ok(self.phone_call(uid, "/profile/get"))  # the app loads the profile at start
        return uid

    def set_profile(self, uid: str, **fields: Any) -> Dict[str, Any]:
        cur = self._ok(self.phone_call(uid, "/profile/get"))
        merged = {**cur, **fields}
        for k in ("pathology", "pharma", "surgical", "contraception"):
            if k in fields and isinstance(cur.get(k), dict):
                merged[k] = {**cur[k], **fields[k]}
        return self._ok(self.phone_call(uid, "/profile/save", {"profile": merged}))

    def phone_rows(self, uid: str, collection: str):
        return list(self.phones.get(uid, _Phone()).cols.get(collection, []))

    def server_health_docs(self, uid: str) -> Dict[str, int]:
        return {c: self.db[c].count_documents({"user_id": uid}) for c in HEALTH_COLLECTIONS}

    def exhaust_voice_allowance(self, uid: str) -> None:
        month = datetime.now(timezone.utc).strftime("%Y-%m")
        self.db.usage.update_one({"_id": f"{uid}:ladder:{month}"},
                                 {"$set": {"account_id": uid, "period": f"ladder:{month}", "seconds_used": 10 ** 6}},
                                 upsert=True)

    def log_day(self, uid: str, day: str, **fields: Any) -> Dict[str, Any]:
        return self._ok(self.phone_call(uid, "/logs/save", {"log": {"date": day, **fields}}))

    def health_sync(self, uid: str, rows):
        return self._ok(self.phone_call(uid, "/health/merge", {"rows": rows}))

    def cycle_summary(self, uid: str):
        return self._ok(self.phone_call(uid, "/cycle/summary"))

    def cycle_forecast(self, uid: str, horizon: int = 21):
        return self._ok(self.phone_call(uid, "/cycle/forecast", {"horizon": horizon}))

    def daily_briefing(self, uid: str):
        return self._ok(self.phone_call(uid, "/briefing"))

    # ---- Solis AI --------------------------------------------------------------------
    def chat(self, uid, text, local_date=None, app_language=None):
        extra = {"text": text}
        if local_date:
            extra["local_date"] = local_date
        if app_language:
            extra["app_language"] = app_language
        r = self.phone_call(uid, "/solis/chat", extra, timeout=120)
        if r["status"] >= 400:
            d = r["data"]
            return {"status": r["status"], "detail": d.get("detail") if isinstance(d, dict) else d}
        return {"status": r["status"], **r["data"]}

    def chat_history(self, uid):
        return self._ok(self.phone_call(uid, "/solis/messages", {"limit": 200}))

    def parse_log(self, uid, text):
        return self.phone_call(uid, "/solis/parse-log", {"text": text})

    def opening(self, uid):
        return self._ok(self.phone_call(uid, "/solis/opening"))

    def intro(self):
        return self._ok(self._req("GET", "/solis/intro"))

    def insight_protocols(self, uid):
        return self.phone_call(uid, "/protocols/phase")

    def dtx_protocols(self, uid):
        return self.phone_call(uid, "/protocols/dtx")

    def dtx_protocol(self, uid, protocol_id):
        return self.phone_call(uid, "/protocols/dtx/get", {"id": protocol_id})

    def set_tier(self, uid: str, tier: str) -> None:
        # Paid plans normally arrive through RevenueCat; tests seed the record.
        self.db.subscriptions.delete_many({"account_id": uid, "_id": {"$regex": ":contract-test$"}})
        if tier == "sanctuary":
            return
        self.db.subscriptions.insert_one({
            "_id": f"{uid}:contract-test", "account_id": uid, "product_id": "contract-test",
            "tier": tier, "status": "active", "expires_at": None, "will_renew": True,
            "store": "test", "updated_at": datetime.now(timezone.utc),
        })

    # ---- Vault -------------------------------------------------------------------
    def _reader(self) -> str:
        if not getattr(self, "_reader_uid", None):
            self._reader_uid = self.new_user()
        return self._reader_uid

    def vault_count(self):
        r = self._req("GET", "/vault/articles")
        return {"status": r["status"], "data": r["data"]["counts"]}

    def vault_articles(self):
        r = self._req("GET", "/vault/articles")
        d = dict(r["data"])
        d.pop("counts", None)
        return {"status": r["status"], "data": d}

    def vault_article(self, article_id):
        return self._req("GET", f"/vault/articles/{quote(article_id, safe='')}")

    def vault_protocols(self):
        return self._req("GET", "/vault/protocols")

    def vault_protocol(self, protocol_id):
        return self._req("GET", f"/vault/protocols/{quote(protocol_id, safe='')}")

    def authorities_summary(self):
        r = self._req("GET", "/vault/tags")
        return {"status": r["status"], "data": r["data"]["registry"]}

    def authorities_tags(self):
        r = self._req("GET", "/vault/tags")
        return {"status": r["status"], "data": r["data"]["tags"]}

    def authorities_by_tag(self, tag):
        return self._req("GET", f"/vault/tags/{quote(tag, safe='')}")

    def authorities(self, uid=None, category=None, block=None, q=None, limit=None, offset=0):
        params = {k: v for k, v in {"category": category, "block": block, "q": q, "limit": limit}.items()
                  if v is not None}
        if offset:
            params["cursor"] = str(offset)
        r = self._req("GET", "/vault/authorities", uid or self._reader(), params=params)
        if r["status"] == 200:
            d = dict(r["data"])
            d.pop("next_cursor", None)
            d["offset"] = offset if limit is not None else 0
            r = {"status": 200, "data": d}
        return r

    # v2 renamed the query parameters (q -> name, kw -> topic); the error text
    # names the parameter, so it is mapped back. Nothing else is touched.
    def authority_find(self, q, uid=None):
        r = self._req("GET", "/vault/authorities", uid or self._reader(), params={"name": q})
        if r["data"] == {"detail": "name is required"}:
            r["data"] = {"detail": "q is required"}
        return r

    def authority_topic(self, kw, uid=None):
        r = self._req("GET", "/vault/authorities", uid or self._reader(), params={"topic": kw})
        if r["data"] == {"detail": "topic is required"}:
            r["data"] = {"detail": "kw is required"}
        return r

    def authority_card(self, name, uid=None):
        return self._req("GET", f"/vault/authorities/{quote(name, safe='')}", uid or self._reader())
