"""In-process tests for v2-only code (accounts, billing, schema).

A throw-away mongod is started once; every test gets an empty database, a
fresh Motor client on its own event loop, and an httpx client over ASGI.
"""
from __future__ import annotations

import asyncio
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "domain"))


def _port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
def mongo_url():
    tmp = Path(tempfile.mkdtemp(prefix="solis-v2-unit-"))
    port = _port()
    p = subprocess.Popen([shutil.which("mongod"), "--dbpath", str(tmp), "--port", str(port),
                          "--bind_ip", "127.0.0.1", "--logpath", str(tmp / "log")],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"mongodb://127.0.0.1:{port}"
    from pymongo import MongoClient
    for _ in range(100):
        try:
            MongoClient(url, serverSelectionTimeoutMS=300).admin.command("ping")
            break
        except Exception:
            time.sleep(0.2)
    yield url
    p.terminate()
    p.wait(timeout=10)
    shutil.rmtree(tmp, ignore_errors=True)


@pytest.fixture()
def env(mongo_url, monkeypatch):
    """Fresh settings + empty database for one test."""
    monkeypatch.setenv("MONGO_URL", mongo_url)
    monkeypatch.setenv("DB_NAME", f"t_{uuid.uuid4().hex[:10]}")
    monkeypatch.setenv("REVENUECAT_WEBHOOK_SECRET", "whsec-test")
    for k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "EMERGENT_LLM_KEY", "REVENUECAT_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    import app.config as config
    monkeypatch.setattr(config, "settings", config.Settings())
    for mod in ("app.db.mongo", "app.providers.llm", "app.api.account", "app.api.billing",
                "app.services.billing", "app.services.accounts", "app.api.vault"):
        m = sys.modules.get(mod) or __import__(mod, fromlist=["x"])
        if hasattr(m, "settings"):
            monkeypatch.setattr(m, "settings", config.settings)
    yield config.settings


def run(coro_fn):
    """Run an async test body with a fresh Motor client and an ASGI client."""
    import httpx

    from app.db import mongo
    from app.main import app

    async def _main():
        mongo.close()
        await mongo.ensure_schema()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
            try:
                return await coro_fn(c, mongo.db())
            finally:
                mongo.close()

    return asyncio.run(_main())


async def device(c):
    r = await c.post("/v2/auth/device", json={"device_id": "pixel-8"})
    assert r.status_code == 200, r.text
    return r.json()


def auth(token):
    return {"Authorization": f"Bearer {token}"}
