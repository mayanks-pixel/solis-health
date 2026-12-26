from __future__ import annotations

from datetime import date

import pytest

from conftest import auth, device, run


def test_guest_then_profile_fields(env):
    async def t(c, db):
        s = await device(c)
        me = (await c.get("/v2/me", headers=auth(s["token"]))).json()
        assert me["kind"] == "guest" and me["tier"] == "sanctuary" and me["age"] is None
        r = await c.patch("/v2/me", headers=auth(s["token"]), json={
            "first_name": "Priya", "country": "in", "date_of_birth": "1990-06-15", "locale": "hi"})
        assert r.status_code == 200, r.text
        me = r.json()
        assert me["country"] == "IN" and me["date_of_birth"] == "1990-06-15"
        t_ = date.today()
        assert me["age"] == t_.year - 1990 - ((t_.month, t_.day) < (6, 15))
        # editable later, and clearable
        me = (await c.patch("/v2/me", headers=auth(s["token"]), json={"country": "GB", "first_name": ""})).json()
        assert me["country"] == "GB" and me["first_name"] is None
    run(t)


@pytest.mark.parametrize("bad", [{"country": "India"}, {"date_of_birth": "15-06-1990"},
                                 {"date_of_birth": "2024-01-01"}, {"first_name": "x" * 81}])
def test_bad_account_fields_rejected(env, bad):
    async def t(c, db):
        s = await device(c)
        r = await c.patch("/v2/me", headers=auth(s["token"]), json=bad)
        assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_request"
    run(t)


def test_no_or_bad_token_is_401(env):
    async def t(c, db):
        for h in ({}, auth("nope"), {"Authorization": "Basic abc"}):
            r = await c.get("/v2/me", headers=h)
            assert r.status_code == 401 and r.json()["error"]["code"] == "unauthorized"
    run(t)


def test_logout_ends_session(env):
    async def t(c, db):
        s = await device(c)
        assert (await c.post("/v2/auth/logout", headers=auth(s["token"]))).status_code == 200
        assert (await c.get("/v2/me", headers=auth(s["token"]))).status_code == 401
    run(t)


def test_register_upgrades_guest_in_place_and_login_elsewhere(env):
    async def t(c, db):
        s = await device(c)
        await c.patch("/v2/me", headers=auth(s["token"]), json={"first_name": "Priya"})
        r = await c.post("/v2/auth/register", headers=auth(s["token"]),
                         json={"email": " Priya@Example.com ", "password": "correct horse"})
        assert r.status_code == 200, r.text
        e = r.json()
        assert e["account_id"] == s["account_id"] and e["kind"] == "email"
        me = (await c.get("/v2/me", headers=auth(e["token"]))).json()
        assert me["email"] == "priya@example.com" and me["first_name"] == "Priya"
        row = await db.accounts.find_one({"_id": s["account_id"]})
        assert row["password_hash"].startswith("scrypt$") and "correct horse" not in row["password_hash"]
        # another phone: its own guest, then log in -> the same account
        s2 = await device(c)
        r = await c.post("/v2/auth/login", headers=auth(s2["token"]),
                         json={"email": "PRIYA@example.com", "password": "correct horse"})
        assert r.status_code == 200, r.text
        assert r.json()["account_id"] == s["account_id"]
        # the email can't be registered twice
        s3 = await device(c)
        r = await c.post("/v2/auth/register", headers=auth(s3["token"]),
                         json={"email": "priya@example.com", "password": "another one"})
        assert r.status_code == 409 and r.json()["error"]["code"] == "email_in_use"
    run(t)


@pytest.mark.parametrize("body,code", [
    ({"email": "not-an-email", "password": "longenough"}, "invalid_email"),
    ({"email": "a@b.co", "password": "short"}, "weak_password"),
])
def test_register_validates(env, body, code):
    async def t(c, db):
        r = await c.post("/v2/auth/register", json=body)
        assert r.status_code == 422 and r.json()["error"]["code"] == code
    run(t)


def test_wrong_password_and_unknown_email_look_the_same(env):
    async def t(c, db):
        await c.post("/v2/auth/register", json={"email": "a@b.co", "password": "rightpass1"})
        r1 = await c.post("/v2/auth/login", json={"email": "a@b.co", "password": "wrongpass1"})
        r2 = await c.post("/v2/auth/login", json={"email": "nobody@b.co", "password": "wrongpass1"})
        assert r1.status_code == r2.status_code == 401
        assert r1.json() == r2.json()
    run(t)


def test_lockout_after_repeated_wrong_passwords(env):
    from app.services import accounts

    async def t(c, db):
        await c.post("/v2/auth/register", json={"email": "a@b.co", "password": "rightpass1"})
        for _ in range(accounts.MAX_FAILED_LOGINS):
            assert (await c.post("/v2/auth/login", json={"email": "a@b.co", "password": "nope-nope"})).status_code == 401
        r = await c.post("/v2/auth/login", json={"email": "a@b.co", "password": "rightpass1"})
        assert r.status_code == 429 and r.json()["error"]["code"] == "account_locked"
    run(t)


def test_change_password_signs_out_other_phones(env):
    async def t(c, db):
        a = (await c.post("/v2/auth/register", json={"email": "a@b.co", "password": "rightpass1"})).json()
        b = (await c.post("/v2/auth/login", json={"email": "a@b.co", "password": "rightpass1"})).json()
        r = await c.post("/v2/auth/password", headers=auth(a["token"]),
                         json={"current_password": "wrong", "new_password": "newpass123"})
        assert r.status_code == 401
        r = await c.post("/v2/auth/password", headers=auth(a["token"]),
                         json={"current_password": "rightpass1", "new_password": "newpass123"})
        assert r.status_code == 200, r.text
        assert (await c.get("/v2/me", headers=auth(b["token"]))).status_code == 401
        assert (await c.get("/v2/me", headers=auth(r.json()["token"]))).status_code == 200
        assert (await c.post("/v2/auth/login", json={"email": "a@b.co", "password": "rightpass1"})).status_code == 401
        assert (await c.post("/v2/auth/login", json={"email": "a@b.co", "password": "newpass123"})).status_code == 200
    run(t)


def test_delete_account_removes_server_rows(env):
    async def t(c, db):
        s = await device(c)
        uid = s["account_id"]
        await db.backup_keys.insert_one({"_id": uid, "wrapped_key": "k", "created_at": __import__("datetime").datetime.now()})
        r = await c.delete("/v2/me", headers=auth(s["token"]))
        assert r.status_code == 200 and r.json()["deleted"]["accounts"] == 1
        assert await db.accounts.count_documents({"_id": uid}) == 0
        assert await db.sessions.count_documents({"account_id": uid}) == 0
        assert await db.backup_keys.count_documents({"_id": uid}) == 0
    run(t)


def test_schema_refuses_health_data(env):
    """No server collection accepts a health field, even written directly."""
    from datetime import datetime, timezone

    from pymongo.errors import WriteError

    async def t(c, db):
        now = datetime.now(timezone.utc)
        bad = [
            ("accounts", {"_id": "a", "kind": "guest", "created_at": now, "updated_at": now, "last_period_start": "2026-01-01"}),
            ("accounts", {"_id": "b", "kind": "guest", "created_at": now, "updated_at": now, "pathology": {"pcos": True}}),
            ("usage", {"_id": "a:2026-11", "account_id": "a", "period": "2026-11", "hrv": 40}),
            ("subscriptions", {"_id": "s", "account_id": "a", "tier": "resonance", "status": "active",
                               "updated_at": now, "symptoms": ["Cramps"]}),
            ("accounts", {"_id": "c", "kind": "guest", "created_at": now, "updated_at": now, "country": "India"}),
        ]
        for coll, doc in bad:
            with pytest.raises(WriteError):
                await db[coll].insert_one(doc)
        names = await db.list_collection_names()
        for health in ("logs", "biometrics", "chat_messages", "activity", "profiles"):
            assert health not in names
    run(t)
