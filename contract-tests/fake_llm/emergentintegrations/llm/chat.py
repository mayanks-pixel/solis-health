"""Fake `emergentintegrations.llm.chat` for contract tests.

Stands in for the real LLM so Solis AI can be tested deterministically:

* Every call is RECORDED (session id, provider/model, full system prompt, user
  text, attached files) as one JSON line in $FAKE_LLM_DIR/calls.jsonl.
* The reply is SCRIPTED from $FAKE_LLM_DIR/script.json, re-read on every call
  so a test can change it while the backend keeps running:

    {"rules": [
       {"session_prefix": "solis-", "contains": "cramps", "reply": "..."},
       {"session_prefix": "parse-", "reply": "{\"flow\": \"heavy\"}"},
       {"session_prefix": "solis-", "raise": "boom"}
     ],
     "default": "FAKE_REPLY"}

  The first rule whose `session_prefix` / `contains` (case-insensitive, on the
  user text) both match wins. `raise` makes send_message throw.

The same package is used for the current backend and for any rewrite: a new
backend that falls back to emergentintegrations when no direct API keys are
configured is exercised through exactly this seam.
"""
from __future__ import annotations

import json
import os
import threading
import time
from typing import Any, List, Optional

_LOCK = threading.Lock()


def _dir() -> str:
    d = os.environ.get("FAKE_LLM_DIR") or "/tmp/fake_llm"
    os.makedirs(d, exist_ok=True)
    return d


def _script() -> dict:
    p = os.path.join(_dir(), "script.json")
    try:
        with open(p) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _record(entry: dict) -> None:
    entry["t"] = time.time()
    with _LOCK, open(os.path.join(_dir(), "calls.jsonl"), "a") as f:
        f.write(json.dumps(entry) + "\n")


def _pick(session_id: str, text: str) -> dict:
    s = _script()
    for rule in s.get("rules", []):
        if not session_id.startswith(rule.get("session_prefix", "")):
            continue
        needle = rule.get("contains")
        if needle and needle.lower() not in (text or "").lower():
            continue
        return rule
    return {"reply": s.get("default", "FAKE_REPLY")}


class ImageContent:
    def __init__(self, image_base64: str = "", *a: Any, **k: Any):
        self.image_base64 = image_base64


class FileContentWithMimeType:
    def __init__(self, *a: Any, **k: Any):
        self.args = a
        self.kwargs = k


class UserMessage:
    def __init__(self, text: str = "", file_contents: Optional[List[Any]] = None, **k: Any):
        self.text = text
        self.file_contents = file_contents or []


class LlmChat:
    def __init__(self, api_key: str = "", session_id: str = "", system_message: str = "", **k: Any):
        self.api_key = api_key
        self.session_id = session_id
        self.system_message = system_message
        self.provider: Optional[str] = None
        self.model: Optional[str] = None

    def with_model(self, provider: str, model: str) -> "LlmChat":
        self.provider, self.model = provider, model
        return self

    def __getattr__(self, name: str):
        # with_max_tokens / with_params / ... -> chainable no-ops
        if name.startswith("with_"):
            return lambda *a, **k: self
        raise AttributeError(name)

    async def send_message(self, message: UserMessage) -> str:
        text = getattr(message, "text", "") or ""
        rule = _pick(self.session_id, text)
        _record({
            "kind": "chat",
            "session_id": self.session_id,
            "provider": self.provider,
            "model": self.model,
            "system_message": self.system_message,
            "text": text,
            "n_files": len(getattr(message, "file_contents", []) or []),
            "rule": rule.get("name"),
        })
        if rule.get("raise"):
            raise RuntimeError(str(rule["raise"]))
        return str(rule.get("reply", "FAKE_REPLY"))
