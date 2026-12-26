"""Adapter for the CURRENT backend (backend/server.py, the Emergent pod build).

Speaks its local-first tunnel exactly like the app (src/lib/api.ts): every
user call is POSTed with the phone's data in `__ctx`, and the `__solis` diff
that comes back is applied to this adapter's phone copy.
"""
from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import requests
from pymongo import MongoClient

from harness import register_uid

from .base import Backend

# Collections the current backend keeps phone-side (server.LOCAL_COLLECTIONS).
HEALTH_COLLECTIONS = (
    "logs", "biometrics", "chat_messages", "chat_sessions", "vault_protocol_logs",
    "daylight_exposure", "env_samples", "environment", "pollen_cache", "scan_notes", "activity",
)


class _Phone:
    def __init__(self) -> None:
        self.profile: Optional[dict] = None
        self.cols: Dict[str, List[dict]] = {}

    def ctx(self) -> dict:
        return {"profile": self.profile, "collections": self.cols}

    def apply(self, state: dict) -> None:
        if "profile" in state:
            self.profile = state["profile"]
        for c, d in state.items():
            if c == "profile" or not isinstance(d, dict):
                continue
            docs = {x["_id"]: x for x in self.cols.get(c, [])}
            for i in d.get("delete", []):
                docs.pop(i, None)
            for x in d.get("upsert", []):
                docs[x["_id"]] = x
            self.cols[c] = list(docs.values())


class Resp:
    def __init__(self, status: int, data: Any):
        self.status = status
        self.data = data


class LegacyBackend(Backend):
    def __init__(self, base_url: str, mongo_url: str, db_name: str):
        self.base = base_url.rstrip("/") + "/api"
        self.db = MongoClient(mongo_url)[db_name]
        self.phones: Dict[str, _Phone] = {}

    # ---- transport -----------------------------------------------------------
    def call(self, method: str, path: str, uid: Optional[str] = None, body: Any = None,
             headers: Optional[dict] = None, timeout: int = 60) -> Resp:
        url = self.base + path
        h = dict(headers or {})
        if not uid:
            r = requests.request(method, url, json=body, headers=h, timeout=timeout)
            try:
                return Resp(r.status_code, r.json())
            except ValueError:
                return Resp(r.status_code, r.text)
        p = self.phones.setdefault(uid, _Phone())
        h.update({
            "X-User-Id": uid, "Content-Type": "application/json", "X-Solis-Local": "1",
            "X-Solis-Tunnel": "1", "X-Solis-Method": method.upper(),
        })
        env = {"__ctx": p.ctx(), "__body": json.dumps(body, default=str) if body is not None else None}
        r = requests.post(url, data=json.dumps(env, default=str), headers=h, timeout=timeout)
        try:
            out = r.json()
        except ValueError:
            return Resp(r.status_code, r.text)
        if isinstance(out, dict) and "__solis" in out and "__data" in out:
            p.apply(out["__solis"] or {})
            return Resp(r.status_code, out["__data"])
        return Resp(r.status_code, out)

    def _ok(self, r: Resp) -> Any:
        assert r.status < 400, f"HTTP {r.status}: {r.data}"
        return r.data

    # ---- users / phone -----------------------------------------------------
    def new_user(self) -> str:
        uid = register_uid(f"CT_{uuid.uuid4().hex[:12]}")
        self._ok(self.call("GET", "/profile", uid))
        return uid

    def set_profile(self, uid: str, **fields: Any) -> Dict[str, Any]:
        cur = self._ok(self.call("GET", "/profile", uid))
        merged = {**cur, **fields}
        for k in ("pathology", "pharma", "surgical", "contraception"):
            if k in fields and isinstance(cur.get(k), dict):
                merged[k] = {**cur[k], **fields[k]}
        return self._ok(self.call("PUT", "/profile", uid, merged))

    def set_tier(self, uid: str, tier: str) -> None:
        # Tier is an account field the server owns; paid tiers normally arrive
        # through a verified Play purchase, so the test seeds it directly.
        self.db.profiles.update_one(
            {"user_id": uid}, {"$set": {"user_id": uid, "subscription_tier": tier, "tier": "free" if tier == "sanctuary" else "premium"}}, upsert=True,
        )

    def exhaust_voice_allowance(self, uid: str) -> None:
        """Free tier has used this month's Solis minutes (-> silent vault)."""
        from datetime import datetime, timezone
        month = datetime.now(timezone.utc).strftime("%Y-%m")
        self.db.sovereign_ladder.update_one(
            {"user_id": uid, "month": month},
            {"$set": {"user_id": uid, "month": month, "seconds_used": 10 ** 6}}, upsert=True,
        )

    def phone_rows(self, uid: str, collection: str) -> List[Dict[str, Any]]:
        return list(self.phones.get(uid, _Phone()).cols.get(collection, []))

    def server_health_docs(self, uid: str) -> Dict[str, int]:
        return {c: self.db[c].count_documents({"user_id": uid}) for c in HEALTH_COLLECTIONS}

    # ---- logging -------------------------------------------------------------
    def log_day(self, uid: str, day: str, **fields: Any) -> Dict[str, Any]:
        return self._ok(self.call("POST", "/logs", uid, {"date": day, **fields}))

    def health_sync(self, uid: str, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
        return self._ok(self.call("POST", "/health/sync", uid, {"rows": rows}))

    # ---- Solis AI --------------------------------------------------------------
    def chat(self, uid: str, text: str, local_date: Optional[str] = None,
             app_language: Optional[str] = None) -> Dict[str, Any]:
        body: Dict[str, Any] = {"text": text}
        if local_date:
            body["local_date"] = local_date
        h = {"X-App-Language": app_language} if app_language else None
        r = self.call("POST", "/solis/chat", uid, body, headers=h, timeout=120)
        if r.status >= 400:
            return {"status": r.status, "detail": r.data.get("detail") if isinstance(r.data, dict) else r.data}
        return {"status": r.status, **r.data}

    def chat_history(self, uid: str) -> List[Dict[str, Any]]:
        return self._ok(self.call("GET", "/solis/messages?limit=200", uid))

    def parse_log(self, uid: str, text: str) -> Dict[str, Any]:
        r = self.call("POST", "/solis/parse-log", uid, {"text": text})
        return {"status": r.status, "data": r.data}

    def opening(self, uid: str) -> Dict[str, Any]:
        return self._ok(self.call("GET", "/solis/opening", uid))

    def intro(self) -> Dict[str, Any]:
        return self._ok(self.call("GET", "/solis/intro"))

    def daily_briefing(self, uid: str) -> Dict[str, Any]:
        return self._ok(self.call("GET", "/v1/daily-briefing", uid))

    def cycle_summary(self, uid: str) -> Dict[str, Any]:
        return self._ok(self.call("GET", "/cycle/summary", uid))

    def cycle_forecast(self, uid: str, horizon: int = 21) -> Dict[str, Any]:
        return self._ok(self.call("GET", f"/cycle/forecast?horizon={horizon}", uid))

    # ---- Vault -------------------------------------------------------------------
    def _get(self, path: str, uid: Optional[str] = None) -> Any:
        r = self.call("GET", path, uid)
        return {"status": r.status, "data": r.data}

    def vault_count(self): return self._get("/vault/count")
    def vault_articles(self): return self._get("/vault/articles")
    def vault_article(self, article_id): return self._get(f"/vault/articles/{quote(article_id, safe='')}")
    def vault_protocols(self): return self._get("/vault/protocols")
    def vault_protocol(self, protocol_id): return self._get(f"/vault/protocols/{quote(protocol_id, safe='')}")
    def authorities_summary(self): return self._get("/vault/authorities/summary")
    def authorities_tags(self): return self._get("/vault/authorities/tags")
    def authorities_by_tag(self, tag): return self._get(f"/vault/authorities/tag/{quote(tag, safe='')}")

    def authorities(self, uid=None, category=None, block=None, q=None, limit=None, offset=0):
        params = []
        if category is not None:
            params.append(f"category={quote(category)}")
        if block is not None:
            params.append(f"block={block}")
        if q is not None:
            params.append(f"q={quote(q)}")
        if limit is not None:
            params.append(f"limit={limit}")
        if offset:
            params.append(f"offset={offset}")
        return self._get("/vault/authorities" + ("?" + "&".join(params) if params else ""), uid or self._reader())

    def _reader(self) -> str:
        # The authority endpoints want a user header; a fresh free account reads the Vault.
        if not getattr(self, "_reader_uid", None):
            self._reader_uid = self.new_user()
        return self._reader_uid

    def authority_find(self, q, uid=None): return self._get(f"/vault/authorities/find?q={quote(q)}", uid or self._reader())
    def authority_topic(self, kw, uid=None): return self._get(f"/vault/authorities/topic?kw={quote(kw)}", uid or self._reader())
    def authority_card(self, name, uid=None): return self._get(f"/vault/authorities/card/{quote(name, safe='')}", uid or self._reader())
    def insight_protocols(self, uid): return self._get("/insights/protocols", uid)
    def dtx_protocols(self, uid): return self._get("/dtx/protocols", uid)
    def dtx_protocol(self, uid, protocol_id): return self._get(f"/dtx/protocols/{quote(protocol_id, safe='')}", uid)
