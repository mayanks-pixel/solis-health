"""Phase 2-4 flows that the contract suite does not reach: usage, voice lease,
trial claim, scan / photo / voice-log gates, PDF export, environment, backup
key, account fields from the profile, and the no-health-data-on-server rule
across a whole session.
"""
from __future__ import annotations

import json
from datetime import date, datetime, timezone

import pytest

from conftest import auth, device, run


class Phone:
    """What the app keeps locally, applied from each response's `changes`."""

    def __init__(self):
        self.profile = None
        self.cols = {}

    def body(self, manifest, path, **extra):
        cols = manifest["POST /v2" + path]
        return {"phone": {"profile": self.profile, "collections": {c: self.cols.get(c, []) for c in cols}}, **extra}

    def apply(self, changes):
        if "profile" in changes:
            self.profile = changes["profile"]
        for c, d in changes.items():
            if c == "profile":
                continue
            docs = {x["_id"]: x for x in self.cols.get(c, [])}
            for i in d.get("delete", []):
                docs.pop(i, None)
            for x in d.get("upsert", []):
                docs[x["_id"]] = x
            self.cols[c] = list(docs.values())


async def post(c, tok, phone, manifest, path, **extra):
    r = await c.post("/v2" + path, headers=auth(tok), json=phone.body(manifest, path, **extra))
    if r.status_code < 400:
        phone.apply(r.json()["changes"])
    return r


@pytest.fixture()
def fake_ai(monkeypatch):
    from app.providers import llm
    calls = []

    async def chat(session_id, system, text, images_b64=None, model=None):
        calls.append({"session_id": session_id, "text": text, "images": len(images_b64 or [])})
        if session_id.startswith("scan-"):
            return llm.ChatResult(json.dumps({"item_name": "Magnesium glycinate", "kind": "supplement",
                                              "brand": "Acme", "dose": "200 mg", "summary": "Mineral."}))
        if session_id.startswith("voicelog-"):
            return llm.ChatResult(json.dumps({"symptoms": ["Cramps", "Not a symptom"], "flow": "heavy", "pain": 4}))
        return llm.ChatResult("A calm answer.")

    async def transcribe(path, prompt="Solis"):
        return "heavy flow and bad cramps today"

    monkeypatch.setattr(llm, "chat", chat)
    monkeypatch.setattr(llm, "transcribe", transcribe)
    monkeypatch.setattr(llm, "chat_provider", lambda: "anthropic")
    return calls


async def resonance(db, uid):
    await db.subscriptions.insert_one({"_id": f"{uid}:t", "account_id": uid, "tier": "resonance", "status": "active",
                                       "expires_at": None, "updated_at": datetime.now(timezone.utc)})


def test_profile_save_sends_name_to_account_and_health_to_phone(env):
    async def t(c, db):
        s = await device(c)
        m = (await c.get("/v2/phone-manifest")).json()["collections"]
        ph = Phone()
        r = await post(c, s["token"], ph, m, "/profile/get")
        prof = r.json()["data"]
        prof.update({"first_name": "Priya", "pathology": {**prof["pathology"], "pcos": True}})
        r = await post(c, s["token"], ph, m, "/profile/save", profile=prof)
        assert r.status_code == 200, r.text
        acc = await db.accounts.find_one({"_id": s["account_id"]})
        assert acc["first_name"] == "Priya"
        assert ph.profile["pathology"]["pcos"] is True
        assert "first_name" not in ph.profile, "names live on the account, not in the phone's health profile"
        assert "pathology" not in acc
    run(t)


def test_usage_and_voice_lease(env):
    async def t(c, db):
        s = await device(c)
        u = (await c.get("/v2/usage", headers=auth(s["token"]))).json()
        assert u  # free plan snapshot
        r = await c.post("/v2/usage/voice", headers=auth(s["token"]), json={"action": "start", "device_id": "phone-a"})
        assert r.status_code == 200, r.text
        sid = r.json()["session_id"]
        r2 = await c.post("/v2/usage/voice", headers=auth(s["token"]), json={"action": "start", "device_id": "phone-b"})
        assert r2.status_code == 409, "a second phone cannot use the same minutes at once"
        r = await c.post("/v2/usage/voice", headers=auth(s["token"]),
                         json={"action": "end", "session_id": sid, "elapsed_ms": 1500})
        assert r.status_code == 200 and r.json()["billed_ms"] >= 0
        usage = [d async for d in db.usage.find({"account_id": s["account_id"]})]
        assert any("tts_ms_used" in d for d in usage)
        assert await db.voice_sessions.count_documents({"user_id": s["account_id"]}) == 0
    run(t)


def test_trial_claim_and_ladder(env):
    async def t(c, db):
        s = await device(c)
        today = date.today().isoformat()
        r = await c.post("/v2/usage/trial-claim", headers=auth(s["token"]), json={"claim_date": today})
        assert r.status_code == 200 and r.json()["locked"] is True
        acc = await db.accounts.find_one({"_id": s["account_id"]})
        assert acc["free_anchor"] == today
        r = await c.post("/v2/usage/trial-claim", headers=auth(s["token"]), json={"claim_date": "2099-01-01"})
        assert r.status_code == 400
        m = (await c.get("/v2/phone-manifest")).json()["collections"]
        ph = Phone()
        r = await post(c, s["token"], ph, m, "/usage/ladder/ping", seconds=120)
        assert r.status_code == 200, r.text
        st = (await post(c, s["token"], ph, m, "/usage/ladder")).json()["data"]
        assert st["seconds_used"] >= 120
    run(t)


def test_scan_gate_limit_and_confirm(env, fake_ai):
    async def t(c, db):
        s = await device(c)
        m = (await c.get("/v2/phone-manifest")).json()["collections"]
        img = {"image": ("label.jpg", b"\xff\xd8fakejpeg", "image/jpeg")}
        r = await c.post("/v2/solis/scan", headers=auth(s["token"]), files=img)
        assert r.status_code == 402, "scan is a Resonance feature"
        await resonance(db, s["account_id"])
        r = await c.post("/v2/solis/scan", headers=auth(s["token"]), files=img)
        assert r.status_code == 200, r.text
        res = r.json()["data"]["result"]
        assert res["item_name"] == "Magnesium glycinate" and r.json()["data"]["image_retained"] is False
        ph = Phone()
        r = await post(c, s["token"], ph, m, "/solis/scan/confirm", confirm={
            "ownership": "mine", **{k: res[k] for k in ("item_name", "kind", "brand", "dose", "summary")}})
        assert r.status_code == 200, r.text
        assert ph.cols["scan_notes"] and "[Scanned supplement]" in ph.cols["logs"][0]["notes"]
    run(t)


def test_chat_image_daily_photo_limit(env, fake_ai):
    async def t(c, db):
        s = await device(c)
        await resonance(db, s["account_id"])
        ph = Phone()
        codes = []
        for _ in range(3):
            r = await c.post("/v2/solis/chat-image", headers=auth(s["token"]),
                             files={"image": ("x.jpg", b"\xff\xd8jpeg", "image/jpeg")},
                             data={"text": "what is this?", "phone": json.dumps({"collections": {"chat_messages": ph.cols.get("chat_messages", [])}})})
            codes.append(r.status_code)
            if r.status_code == 200:
                ph.apply(r.json()["changes"])
        assert codes == [200, 200, 429] or codes[:2] == [200, 200] and codes[2] >= 400, codes
        assert len(ph.cols["chat_messages"]) == 4
        assert fake_ai[0]["images"] == 1
    run(t)


def test_voice_log_writes_the_day(env, fake_ai):
    async def t(c, db):
        s = await device(c)
        await resonance(db, s["account_id"])
        day = date.today().isoformat()
        r = await c.post("/v2/solis/voice-log", headers=auth(s["token"]),
                         files={"audio": ("n.m4a", b"\x00" * 2000, "audio/m4a")}, data={"date": day})
        assert r.status_code == 200, r.text
        log = r.json()["data"]["log"]
        from v1_features import LOG_SYMPTOMS
        assert log["flow"] == "heavy" and log["pain"] == 4
        assert set(log["symptoms"]) <= set(LOG_SYMPTOMS), "only the app's own symptom names are saved"
        saved = [d for d in r.json()["changes"]["logs"]["upsert"] if d["date"] == day]
        assert saved and saved[0]["flow"] == "heavy"
    run(t)


def test_export_pdf_and_environment(env):
    async def t(c, db):
        s = await device(c)
        m = (await c.get("/v2/phone-manifest")).json()["collections"]
        ph = Phone()
        await post(c, s["token"], ph, m, "/logs/save", log={"date": date.today().isoformat(), "flow": "light", "pain": 2})
        r = await c.post("/v2/export/report.pdf", headers=auth(s["token"]), json=ph.body(m, "/export/report.pdf", days=30))
        assert r.status_code == 200, r.text[:300]
        assert r.headers["content-type"].startswith("application/pdf") and r.content[:4] == b"%PDF"
        for path in ("/environment/today", "/environment/history"):
            r = await post(c, s["token"], ph, m, path)
            assert r.status_code == 200, (path, r.text)
    run(t)


def test_backup_key_needs_sign_in(env):
    async def t(c, db):
        s = await device(c)
        assert (await c.post("/v2/backup/key", headers=auth(s["token"]))).status_code == 403
        e = (await c.post("/v2/auth/register", headers=auth(s["token"]),
                          json={"email": "a@b.co", "password": "rightpass1"})).json()
        k1 = (await c.post("/v2/backup/key", headers=auth(e["token"]))).json()["key"]
        k2 = (await c.post("/v2/backup/key", headers=auth(e["token"]))).json()["key"]
        assert k1 == k2 and len(k1) == 64
    run(t)


def test_whole_session_leaves_no_health_data_on_server(env, fake_ai):
    async def t(c, db):
        s = await device(c)
        m = (await c.get("/v2/phone-manifest")).json()["collections"]
        ph = Phone()
        today = date.today().isoformat()
        await post(c, s["token"], ph, m, "/profile/get")
        await post(c, s["token"], ph, m, "/logs/save", log={"date": today, "flow": "heavy", "symptoms": ["Cramps"],
                                                              "notes": "very private note"})
        await post(c, s["token"], ph, m, "/health/merge", rows=[{"date": today, "hrv": 41.37, "steps": 54321,
                                                                   "source": "health_connect"}])
        r = await post(c, s["token"], ph, m, "/solis/chat", text="I have cramps", local_date=today)
        assert r.status_code == 200, r.text
        assert ph.cols["chat_messages"] and ph.cols["biometrics"] and ph.cols["activity"]
        dump = ""
        for name in await db.list_collection_names():
            async for d in db[name].find({}):
                dump += json.dumps(d, default=str)
        for secret in ("very private note", "Cramps", "I have cramps", "A calm answer", "41.37", "54321"):
            assert secret not in dump, f"'{secret}' reached the server database"
    run(t)
