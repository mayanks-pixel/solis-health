"""Fake Whisper for contract tests. Transcript comes from script.json -> "stt"."""
from __future__ import annotations

from typing import Any

from emergentintegrations.llm.chat import _record, _script


class _Result:
    def __init__(self, text: str):
        self.text = text


class OpenAISpeechToText:
    def __init__(self, api_key: str = "", **k: Any):
        self.api_key = api_key

    async def transcribe(self, file: Any = None, model: str = "", **k: Any) -> _Result:
        s = _script()
        _record({"kind": "stt", "model": model, "prompt": k.get("prompt")})
        if s.get("stt_raise"):
            raise RuntimeError(str(s["stt_raise"]))
        return _Result(str(s.get("stt", "FAKE TRANSCRIPT")))
