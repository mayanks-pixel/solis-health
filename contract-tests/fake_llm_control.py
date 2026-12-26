"""Test-side control of the fake LLM (see fake_llm/emergentintegrations/llm/chat.py)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import List, Optional


class FakeLLM:
    def __init__(self, directory: Path):
        self.dir = Path(directory)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.reset()

    def reset(self) -> None:
        self.script(rules=[], default="FAKE_REPLY")
        (self.dir / "calls.jsonl").write_text("")

    def script(self, rules: Optional[List[dict]] = None, default: str = "FAKE_REPLY",
               stt: Optional[str] = None, stt_raise: Optional[str] = None) -> None:
        s = {"rules": rules or [], "default": default}
        if stt is not None:
            s["stt"] = stt
        if stt_raise:
            s["stt_raise"] = stt_raise
        (self.dir / "script.json").write_text(json.dumps(s))

    def calls(self, kind: str = "chat", session_prefix: str = "") -> List[dict]:
        out = []
        for line in (self.dir / "calls.jsonl").read_text().splitlines():
            if not line.strip():
                continue
            c = json.loads(line)
            if c.get("kind") == kind and str(c.get("session_id", "")).startswith(session_prefix):
                out.append(c)
        return out

    def clear_calls(self) -> None:
        (self.dir / "calls.jsonl").write_text("")
