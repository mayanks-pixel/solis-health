"""Shared plumbing: normalisation of volatile values + golden snapshots."""
from __future__ import annotations

import difflib
import json
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
GOLDEN = ROOT / "golden"
UPDATE = os.environ.get("UPDATE_GOLDEN") == "1"


def today() -> date:
    """The date the backend considers 'today' (it works in UTC)."""
    return datetime.now(timezone.utc).date()


_UUID = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I)
_TS = re.compile(r"\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?\b")
_DATE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_UID = re.compile(r"\bCT_[0-9a-f]{12}\b")
_MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
_WEEKDAYS = "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday"
_PROSE_DATE = re.compile(
    rf"\b(?:(?:{_WEEKDAYS}),?\s+)?(?:\d{{1,2}}\s+(?:{_MONTHS})|(?:{_MONTHS})\s+\d{{1,2}})(?:,?\s+\d{{4}})?\b"
)
_WEEKDAY = re.compile(rf"\b(?:{_WEEKDAYS})\b")


def _rel_date(m: re.Match) -> str:
    try:
        d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return m.group(0)
    n = (d - today()).days
    if abs(n) > 3 * 366:
        return m.group(0)  # fixed historical dates (citations etc.) stay as-is
    return "{D%+d}" % n if n else "{D0}"


def _sign_offs():
    """cycle_engine picks one phase sign-off at random per briefing. The pool
    itself is the contract (golden/phase_sign_offs.json); which line was drawn
    is not."""
    global _SIGN_OFFS
    if _SIGN_OFFS is None:
        pool = json.loads((GOLDEN / "phase_sign_offs.json").read_text())
        _SIGN_OFFS = sorted(((line, phase) for phase, lines in pool.items() for line in lines),
                            key=lambda x: -len(x[0]))
    return _SIGN_OFFS


_SIGN_OFFS = None

# Account ids created by the adapters. Their format differs per backend
# (legacy "CT_<hex>", v2 a UUID), so they are replaced by "<uid>" first.
UIDS: set = set()


def register_uid(uid: str) -> str:
    UIDS.add(uid)
    return uid


def norm_text(s: str) -> str:
    for u in UIDS:
        if u in s:
            s = s.replace(u, "<uid>")
    for line, phase in _sign_offs():
        if line in s:
            s = s.replace(line, f"<sign-off:{phase}>")
    s = _UUID.sub("<id>", s)
    s = _UID.sub("<uid>", s)
    s = _TS.sub("<ts>", s)
    s = _DATE.sub(_rel_date, s)
    s = _PROSE_DATE.sub("<date>", s)
    s = _WEEKDAY.sub("<weekday>", s)
    return s


def norm(v: Any) -> Any:
    if isinstance(v, str):
        return norm_text(v)
    if isinstance(v, list):
        return [norm(x) for x in v]
    if isinstance(v, dict):
        return {k: norm(x) for k, x in v.items()}
    return v


def check_golden(name: str, data: Any) -> None:
    """Compare `data` (normalised) with golden/<name>.json; UPDATE_GOLDEN=1 rewrites it."""
    path = GOLDEN / f"{name}.json"
    got = json.dumps(norm(data), indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    if UPDATE or not path.exists():
        if not UPDATE:
            raise AssertionError(f"golden/{name}.json is missing -- run with UPDATE_GOLDEN=1 against the reference backend")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(got)
        return
    want = path.read_text()
    if got != want:
        diff = "".join(difflib.unified_diff(
            want.splitlines(True), got.splitlines(True), f"golden/{name}.json", "actual", n=2,
        ))
        raise AssertionError(f"{name} differs from golden:\n{diff[:6000]}")


def sha(v: Any) -> str:
    import hashlib
    return hashlib.sha256(json.dumps(v, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
