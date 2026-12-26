"""Solis API v2 (Android). Run: uvicorn app.main:app"""
from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import ROOT, settings

# Domain modules (Vault, Solis AI, safety, cycle engine) moved over unchanged
# from the old backend; they import each other by plain module name.
_DOMAIN = str(ROOT / "domain")
if _DOMAIN not in sys.path:
    sys.path.insert(0, _DOMAIN)

from app import errors  # noqa: E402
from app.api import account, billing, extras, phone, solis, vault  # noqa: E402
from app.db import mongo  # noqa: E402
from app.providers import llm  # noqa: E402

log = logging.getLogger("solis")


@asynccontextmanager
async def lifespan(_: FastAPI):
    await mongo.ensure_schema()
    log.warning("Solis v2 up: %s", llm.describe())  # which provider, never the keys
    yield
    mongo.close()


app = FastAPI(title="Solis API v2 (Android)", version="2.0.0", lifespan=lifespan)
errors.install(app)
if settings.cors_origins:
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins),
                       allow_methods=["*"], allow_headers=["*"])

v2 = APIRouter(prefix="/v2")
v2.include_router(account.router)
v2.include_router(billing.router)
v2.include_router(vault.router)
v2.include_router(phone.router)
v2.include_router(solis.router)
v2.include_router(extras.router)


@v2.get("/healthz")
async def healthz():
    return {"ok": True}


app.include_router(v2)
