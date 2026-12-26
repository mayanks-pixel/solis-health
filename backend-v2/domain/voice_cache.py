"""
SOLIS · Batch-9 · FINAL PRODUCTION DEPLOYMENT DIRECTIVE — Part 1.4
Lazy voice caching for ElevenLabs streaming TTS.

Purpose
-------
Cache the raw MP3 bytes returned by ElevenLabs for a given
(voice_id, model, settings, text) tuple so repeat playback of hot
canned phrases (greetings, sign-offs, curated interceptor responses)
never re-hits the network.  This eliminates cold-start latency for
short strings, reduces cost, and works around minute-count consumption
on ElevenLabs' plan when Solis is repeating high-frequency lines.

Design
------
* Cache key = SHA-256 hex of a canonical join of
  `voice_id | model | json.dumps(settings, sort_keys=True) | text`.
  Any change in ANY of these four inputs produces a fresh key, so a
  voice-ID swap or a settings tweak transparently invalidates old
  entries.
* Store as `<cache_dir>/<hash>.mp3`.  Cache dir defaults to
  `<system temp dir>/solis_voice_cache` but can be overridden via the
  `SOLIS_VOICE_CACHE_DIR` env var.
* Soft LRU eviction — when total on-disk size exceeds the configured
  ceiling (default 50 MB, override via `SOLIS_VOICE_CACHE_MAX_BYTES`)
  we delete files by ascending mtime until we are back under budget.
* Fully thread-safe reads (each request opens its own file handle).
  Writes go via a temp-file + `os.replace` atomic rename so partial
  writes never leak into the cache.
* Pure stdlib — zero new dependencies.

Public surface
--------------
* `cache_key(voice_id, model, settings, text)` → 64-char hex string.
* `get_cached_bytes(key)`                       → `bytes | None`.
* `set_cached_bytes(key, data)`                 → None.
* `cache_stats()`                               → dict with counts +
                                                  total-size bytes.
* `stream_cached_bytes(key, chunk_size=4096)`   → async generator that
                                                  yields raw MP3 chunks
                                                  from the cached file
                                                  so callers can plug it
                                                  straight into a
                                                  `StreamingResponse`.
"""
from __future__ import annotations

import hashlib
import json
import os
import tempfile
import time
from pathlib import Path
from typing import Any, AsyncGenerator, Dict, Optional


# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
CACHE_DIR: Path = Path(
    os.environ.get("SOLIS_VOICE_CACHE_DIR")
    or os.path.join(tempfile.gettempdir(), "solis_voice_cache")
)
MAX_BYTES: int = int(
    os.environ.get("SOLIS_VOICE_CACHE_MAX_BYTES", str(50 * 1024 * 1024))  # 50 MB
)

CACHE_DIR.mkdir(parents=True, exist_ok=True)


# ---------------------------------------------------------------------------
# Key derivation
# ---------------------------------------------------------------------------
def cache_key(
    voice_id: str,
    model: str,
    settings: Dict[str, Any],
    text: str,
) -> str:
    """Return the 64-char SHA-256 hex digest for this synthesis request.

    Deterministic across processes: `settings` is serialised with
    `sort_keys=True` so dict-ordering never mutates the key.  `text` is
    NOT normalised — whitespace and casing matter because ElevenLabs
    treats them as significant.
    """
    canonical = "|".join([
        (voice_id or "").strip(),
        (model or "").strip(),
        json.dumps(settings or {}, sort_keys=True, separators=(",", ":")),
        text or "",
    ])
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _path_for(key: str) -> Path:
    return CACHE_DIR / f"{key}.mp3"


# ---------------------------------------------------------------------------
# Read / write
# ---------------------------------------------------------------------------
def get_cached_bytes(key: str) -> Optional[bytes]:
    """Return the cached MP3 bytes for `key`, or `None` if uncached."""
    path = _path_for(key)
    if not path.is_file():
        return None
    try:
        data = path.read_bytes()
        # Touch mtime so LRU sees this as recently used.
        try:
            os.utime(path, None)
        except OSError:
            pass
        return data
    except OSError:
        return None


def set_cached_bytes(key: str, data: bytes) -> None:
    """Atomically persist `data` to the cache under `key`.

    Best-effort: silently drops the write on OSError so a bad disk
    never breaks the streaming request.  Triggers LRU eviction after
    the write.
    """
    if not data:
        return
    path = _path_for(key)
    tmp = path.with_suffix(".mp3.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)  # atomic on POSIX
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except Exception:
            pass
        return
    _evict_if_over_budget()


# ---------------------------------------------------------------------------
# LRU eviction
# ---------------------------------------------------------------------------
def _evict_if_over_budget() -> None:
    """Delete oldest-mtime files until total size ≤ MAX_BYTES.

    Runs synchronously after every write.  For a 50 MB cache full of
    ~30 KB canned-phrase clips (~1700 entries) the sort cost is
    negligible.
    """
    try:
        entries = [
            (p, p.stat()) for p in CACHE_DIR.glob("*.mp3") if p.is_file()
        ]
    except OSError:
        return
    total = sum(s.st_size for _, s in entries)
    if total <= MAX_BYTES:
        return
    # Sort by mtime ASC — oldest first.
    entries.sort(key=lambda e: e[1].st_mtime)
    for path, st in entries:
        if total <= MAX_BYTES:
            break
        try:
            path.unlink()
            total -= st.st_size
        except OSError:
            continue


# ---------------------------------------------------------------------------
# Diagnostics
# ---------------------------------------------------------------------------
def cache_stats() -> Dict[str, Any]:
    """Return `{count, total_bytes, max_bytes, dir}` for status endpoints."""
    try:
        entries = [p for p in CACHE_DIR.glob("*.mp3") if p.is_file()]
        total = sum(p.stat().st_size for p in entries)
        return {
            "count": len(entries),
            "total_bytes": total,
            "max_bytes": MAX_BYTES,
            "utilisation": (total / MAX_BYTES) if MAX_BYTES else 0.0,
            "dir": str(CACHE_DIR),
        }
    except OSError:
        return {"count": 0, "total_bytes": 0, "max_bytes": MAX_BYTES, "dir": str(CACHE_DIR)}


def clear_cache() -> int:
    """Delete every cached file.  Returns the count removed.  Test-only."""
    n = 0
    for p in CACHE_DIR.glob("*.mp3"):
        try:
            p.unlink()
            n += 1
        except OSError:
            pass
    return n


# ---------------------------------------------------------------------------
# Streaming replay
# ---------------------------------------------------------------------------
async def stream_cached_bytes(
    key: str,
    chunk_size: int = 4096,
) -> AsyncGenerator[bytes, None]:
    """Yield the cached MP3 for `key` in `chunk_size` byte chunks.

    Raises `FileNotFoundError` if the entry is missing — callers should
    fall through to the live ElevenLabs stream in that case.
    """
    path = _path_for(key)
    if not path.is_file():
        raise FileNotFoundError(str(path))
    # Touch mtime for LRU freshness.
    try:
        os.utime(path, None)
    except OSError:
        pass
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(chunk_size)
            if not chunk:
                break
            yield chunk


# ---------------------------------------------------------------------------
# Boot-time helpers (optional pre-warm)
# ---------------------------------------------------------------------------
def entry_last_modified(key: str) -> Optional[float]:
    """Return the mtime epoch seconds for a cached entry, or None."""
    path = _path_for(key)
    if not path.is_file():
        return None
    try:
        return path.stat().st_mtime
    except OSError:
        return None


__all__ = [
    "CACHE_DIR",
    "MAX_BYTES",
    "cache_key",
    "get_cached_bytes",
    "set_cached_bytes",
    "cache_stats",
    "clear_cache",
    "stream_cached_bytes",
    "entry_last_modified",
]
