"""A MongoDB user with only readWrite must be able to restart the server."""
import asyncio

import pytest
from pymongo.errors import OperationFailure

from app.db import mongo


class FakeCollection:
    async def create_indexes(self, _):
        return []


class FakeDb:
    def __init__(self, validators, code=13):
        self.validators, self.code, self.commands = validators, code, []

    async def list_collections(self):
        async def cursor():
            for name, v in self.validators.items():
                yield {"name": name, "options": {"validator": v}}
        return cursor()

    async def command(self, cmd):
        self.commands.append(cmd["collMod"])
        raise OperationFailure("refused", self.code)

    def __getitem__(self, _):
        return FakeCollection()


def test_unchanged_validators_skip_collmod():
    d = FakeDb(dict(mongo.VALIDATORS))
    asyncio.run(mongo.ensure_schema(d))
    assert d.commands == []


def test_changed_validator_without_permission_does_not_stop_startup():
    d = FakeDb({**mongo.VALIDATORS, "accounts": {}})
    asyncio.run(mongo.ensure_schema(d))
    assert d.commands == ["accounts"]


def test_other_collmod_errors_still_fail():
    with pytest.raises(OperationFailure):
        asyncio.run(mongo.ensure_schema(FakeDb({**mongo.VALIDATORS, "accounts": {}}, code=72)))
