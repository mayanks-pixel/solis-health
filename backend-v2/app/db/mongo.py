"""MongoDB: the client, the seven server collections, their validators and indexes.

Only account and billing data lives here. Every validator uses
`additionalProperties: false`, so a health field (logs, biometrics, chat...)
cannot be written to the server even by mistake.
"""
from __future__ import annotations

import logging
from typing import Any, Dict

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo import ASCENDING, IndexModel
from pymongo.errors import CollectionInvalid, OperationFailure

from app.config import settings

log = logging.getLogger("solis.db")

_client: AsyncIOMotorClient | None = None


def db() -> AsyncIOMotorDatabase:
    global _client
    if _client is None:
        _client = AsyncIOMotorClient(settings.mongo_url, tz_aware=True)
    return _client[settings.db_name]


def close() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None


def _obj(required, props: Dict[str, Any]) -> Dict[str, Any]:
    return {"$jsonSchema": {
        "bsonType": "object", "required": list(required),
        "additionalProperties": False, "properties": props,
    }}


STR = {"bsonType": "string"}
DATE = {"bsonType": "date"}
NUM = {"bsonType": ["int", "long", "double"], "minimum": 0}
BOOL = {"bsonType": "bool"}
COUNT = {"bsonType": ["int", "long", "double"]}  # may dip below 0 on a voice refund
TIER = {"enum": ["sanctuary", "companion", "resonance", "sovereign"]}

VALIDATORS: Dict[str, Dict[str, Any]] = {
    "accounts": _obj(["_id", "kind", "created_at", "updated_at"], {
        "_id": STR,
        "kind": {"enum": ["guest", "email"]},
        "email": {"bsonType": "string", "maxLength": 320},
        "password_hash": {"bsonType": "string", "maxLength": 512},
        "password_changed_at": DATE,
        "failed_logins": COUNT,
        "locked_until": DATE,
        "first_name": {"bsonType": "string", "maxLength": 80},
        "last_name": {"bsonType": "string", "maxLength": 80},
        "country": {"bsonType": "string", "pattern": "^[A-Z]{2}$"},
        "date_of_birth": {"bsonType": "string", "pattern": "^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$"},
        "locale": {"bsonType": "string", "maxLength": 16},
        "free_anchor": {"bsonType": "string", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"},
        "created_at": DATE, "updated_at": DATE,
    }),
    "sessions": _obj(["_id", "account_id", "created_at", "expires_at"], {
        "_id": STR, "account_id": STR, "device_id": STR, "created_at": DATE, "expires_at": DATE,
    }),
    "subscriptions": _obj(["_id", "account_id", "tier", "status", "updated_at"], {
        "_id": STR, "account_id": STR, "product_id": STR, "entitlement": STR, "tier": TIER,
        "status": {"enum": ["active", "grace", "on_hold", "canceled", "expired"]},
        "expires_at": {"bsonType": ["date", "null"]}, "will_renew": BOOL,
        "store": STR, "updated_at": DATE,
    }),
    # One doc per account and allowance period (free: rolling 30 days; paid:
    # billing period) plus one per calendar month for the free voice ladder.
    "usage": _obj(["_id", "account_id", "period"], {
        "_id": STR, "account_id": STR, "period": STR,
        "tokens_used": COUNT, "messages": COUNT, "tts_ms_used": COUNT, "tts_utterances": COUNT,
        "seconds_used": COUNT, "last_tts_at": DATE, "updated_at": DATE,
    }),
    "usage_daily": _obj(["_id", "account_id", "day", "expires_at"], {
        "_id": STR, "account_id": STR, "day": STR, "kind": STR, "count": COUNT, "expires_at": DATE,
    }),
    # Live voice lease (one per account) so two phones cannot spend the same minutes.
    "voice_sessions": _obj(["user_id", "session_id", "last_beat"], {
        "_id": {"bsonType": ["objectId", "string"]}, "user_id": STR, "device_id": {"bsonType": ["string", "null"]},
        "session_id": STR, "started_at": DATE, "last_beat": DATE, "ms_billed": COUNT,
    }),
    "backup_keys": _obj(["_id", "wrapped_key", "created_at"], {
        "_id": STR, "wrapped_key": {"bsonType": "string", "maxLength": 4096}, "created_at": DATE,
    }),
    "events": _obj(["_id", "received_at"], {"_id": STR, "source": STR, "received_at": DATE}),
}

INDEXES: Dict[str, list] = {
    "accounts": [
        IndexModel([("email", ASCENDING)], unique=True,
                   partialFilterExpression={"email": {"$type": "string"}}, name="email_unique"),
    ],
    "sessions": [
        IndexModel([("account_id", ASCENDING)], name="account"),
        IndexModel([("expires_at", ASCENDING)], expireAfterSeconds=0, name="ttl"),
    ],
    "subscriptions": [IndexModel([("account_id", ASCENDING), ("status", ASCENDING)], name="account_status")],
    "usage": [IndexModel([("account_id", ASCENDING)], name="account")],
    "voice_sessions": [
        IndexModel([("user_id", ASCENDING)], unique=True, name="one_per_account"),
        IndexModel([("last_beat", ASCENDING)], expireAfterSeconds=86400, name="ttl"),
    ],
    "usage_daily": [IndexModel([("expires_at", ASCENDING)], expireAfterSeconds=0, name="ttl")],
    "backup_keys": [],
    "events": [IndexModel([("received_at", ASCENDING)], expireAfterSeconds=30 * 86400, name="ttl")],
}


async def _update_validator(d: AsyncIOMotorDatabase, name: str, validator: dict) -> None:
    try:
        await d.command({"collMod": name, "validator": validator,
                         "validationLevel": "strict", "validationAction": "error"})
    except OperationFailure as e:
        if e.code != 13:  # 13 = Unauthorized
            raise
        log.error("%s: validator is out of date and this MongoDB user may not run collMod; "
                  "grant it dbAdmin on this database and restart", name)


async def ensure_schema(database: AsyncIOMotorDatabase | None = None) -> None:
    """Create collections with validators (or update them) and their indexes. Idempotent."""
    d = database if database is not None else db()
    existing = {c["name"]: c.get("options", {}) async for c in await d.list_collections()}
    for name, validator in VALIDATORS.items():
        if name in existing:
            # Unchanged validators need no collMod, which a readWrite-only user may not run.
            if existing[name].get("validator") != validator:
                await _update_validator(d, name, validator)
        else:
            try:
                await d.create_collection(name, validator=validator,
                                          validationLevel="strict", validationAction="error")
            except CollectionInvalid:
                pass
        if INDEXES[name]:
            try:
                await d[name].create_indexes(INDEXES[name])
            except OperationFailure as e:  # an older index with the same name / keys
                log.warning("index setup for %s: %s", name, e)
