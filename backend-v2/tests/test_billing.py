from __future__ import annotations

import time

from conftest import auth, device, run

HDR = {"Authorization": "Bearer whsec-test"}


def ev(uid, etype, ev_id, product="solis_resonance_999", ents=("resonance",), exp_days=30, ts=None, **extra):
    now_ms = int(time.time() * 1000)
    e = {"id": ev_id, "type": etype, "app_user_id": uid, "product_id": product,
         "entitlement_ids": list(ents), "store": "PLAY_STORE",
         "expiration_at_ms": now_ms + exp_days * 86400000,
         "event_timestamp_ms": ts if ts is not None else now_ms}
    e.update(extra)
    return {"api_version": "1.0", "event": e}


async def tier(c, token):
    return (await c.get("/v2/me", headers=auth(token))).json()["tier"]


def test_webhook_needs_the_secret(env):
    async def t(c, db):
        for h in ({}, {"Authorization": "Bearer wrong"}):
            r = await c.post("/v2/billing/revenuecat/webhook", headers=h, json=ev("x", "TEST", "e0"))
            assert r.status_code == 401
    run(t)


def test_purchase_unlocks_and_expiry_relocks(env):
    async def t(c, db):
        s = await device(c)
        uid, tok = s["account_id"], s["token"]
        assert await tier(c, tok) == "sanctuary"
        r = await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "INITIAL_PURCHASE", "e1"))
        assert r.json()["applied"] is True
        assert await tier(c, tok) == "resonance"
        # cancelling keeps the plan until it expires
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "CANCELLATION", "e2"))
        me = (await c.get("/v2/me", headers=auth(tok))).json()
        assert me["tier"] == "resonance" and me["subscription"]["will_renew"] is False
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "EXPIRATION", "e3"))
        assert await tier(c, tok) == "sanctuary"
    run(t)


def test_duplicate_and_out_of_order_events(env):
    async def t(c, db):
        s = await device(c)
        uid, tok = s["account_id"], s["token"]
        t0 = int(time.time() * 1000)
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "EXPIRATION", "x2", ts=t0))
        # an older purchase event arriving late must not reopen the plan
        r = await c.post("/v2/billing/revenuecat/webhook", headers=HDR,
                         json=ev(uid, "INITIAL_PURCHASE", "x1", ts=t0 - 60000))
        assert r.json()["applied"] is False
        assert await tier(c, tok) == "sanctuary"
        # the same event twice is ignored
        r = await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "EXPIRATION", "x2", ts=t0))
        assert r.json() == {"ignored": "duplicate"}
    run(t)


def test_expired_by_date_without_event(env):
    async def t(c, db):
        s = await device(c)
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR,
                     json=ev(s["account_id"], "RENEWAL", "r1", exp_days=-1))
        assert await tier(c, s["token"]) == "sanctuary"
    run(t)


def test_billing_issue_grace_keeps_plan(env):
    async def t(c, db):
        s = await device(c)
        uid = s["account_id"]
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "INITIAL_PURCHASE", "g1",
                     product="solis_companion_499", ents=("companion",)))
        grace = int(time.time() * 1000) + 3 * 86400000
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(
            uid, "BILLING_ISSUE", "g2", product="solis_companion_499", ents=("companion",),
            grace_period_expiration_at_ms=grace))
        me = (await c.get("/v2/me", headers=auth(s["token"]))).json()
        assert me["tier"] == "companion" and me["subscription"]["status"] == "grace"
    run(t)


def test_best_plan_wins_and_unknown_products_ignored(env):
    async def t(c, db):
        s = await device(c)
        uid = s["account_id"]
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "INITIAL_PURCHASE", "b1",
                     product="solis_companion_499", ents=("companion",)))
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(uid, "INITIAL_PURCHASE", "b2"))
        assert await tier(c, s["token"]) == "resonance"
        r = await c.post("/v2/billing/revenuecat/webhook", headers=HDR,
                         json=ev(uid, "INITIAL_PURCHASE", "b3", product="other_app_sku", ents=()))
        assert r.json() == {"ignored": "unknown_product_or_user"}
        r = await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev("no-such-account", "INITIAL_PURCHASE", "b4"))
        assert r.json() == {"ignored": "unknown_account"}
    run(t)


def test_transfer_moves_the_plan(env):
    async def t(c, db):
        a, b = await device(c), await device(c)
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json=ev(a["account_id"], "INITIAL_PURCHASE", "t1"))
        await c.post("/v2/billing/revenuecat/webhook", headers=HDR, json={"event": {
            "id": "t2", "type": "TRANSFER", "transferred_from": [a["account_id"]], "transferred_to": [b["account_id"]]}})
        assert await tier(c, a["token"]) == "sanctuary"
        assert await tier(c, b["token"]) == "resonance"
    run(t)


def test_refresh_without_revenuecat_key_is_harmless(env):
    async def t(c, db):
        s = await device(c)
        r = await c.post("/v2/billing/refresh", headers=auth(s["token"]))
        assert r.status_code == 200 and r.json()["written"] == 0 and r.json()["tier"] == "sanctuary"
        st = (await c.get("/v2/billing/status", headers=auth(s["token"]))).json()
        assert st["tier"] == "sanctuary" and len(st["plans"]) >= 3
    run(t)


def test_refresh_reads_revenuecat(env, monkeypatch):
    import app.services.billing as b
    from app.config import settings
    import dataclasses
    monkeypatch.setattr(b, "settings", dataclasses.replace(settings, revenuecat_api_key="sk_test"))

    class _R:
        def raise_for_status(self): pass
        def json(self):
            return {"subscriber": {
                "entitlements": {"companion": {"product_identifier": "solis_companion_499"}},
                "subscriptions": {"solis_companion_499": {"expires_date": "2099-01-01T00:00:00Z", "store": "play_store"}}}}

    class _C:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): pass
        async def get(self, url, headers=None):
            assert url.endswith("/subscribers/" + self.uid) and headers["Authorization"] == "Bearer sk_test"
            return _R()

    async def t(c, db):
        s = await device(c)
        _C.uid = s["account_id"]
        monkeypatch.setattr(b.httpx, "AsyncClient", _C)
        r = await c.post("/v2/billing/refresh", headers=auth(s["token"]))
        assert r.json()["written"] == 1 and r.json()["tier"] == "companion"
    run(t)
