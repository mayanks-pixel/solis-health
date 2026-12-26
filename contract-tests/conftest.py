"""Boots a throw-away MongoDB + the backend under test, with the fake LLM.

Environment knobs:
  SOLIS_BACKEND_DIR  backend folder to run           (default: ../backend)
  SOLIS_APP          ASGI app for uvicorn              (default: server:app)
  SOLIS_ADAPTER      adapters.<name>                   (default: legacy)
  SOLIS_HEALTH_PATH  URL polled until the backend is up (default: /api/solis/intro)
  SOLIS_BASE_URL     use an already-running backend instead of starting one
                     (then SOLIS_MONGO_URL / SOLIS_DB_NAME must point at its DB)
  UPDATE_GOLDEN=1    record golden snapshots instead of comparing
  SOLIS_FAKE_NOW     moment the tests and the backend start at (default: when the
                     goldens were recorded); "real" uses the real clock
"""
from __future__ import annotations

import importlib
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

import pytest
import requests

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

from fake_llm_control import FakeLLM  # noqa: E402

# Moon phase, "12 Nov" in prose and date-seeded wording depend on the day, so the
# tests and the backend both run at the moment the goldens were recorded. The
# clock still ticks. An already-running backend (SOLIS_BASE_URL) keeps real time.
GOLDEN_NOW = "2026-11-12T15:50:00+00:00"
FAKE_NOW = "real" if os.environ.get("SOLIS_BASE_URL") else os.environ.get("SOLIS_FAKE_NOW", GOLDEN_NOW)
CLOCK_OFFSET = ""
if FAKE_NOW != "real":
    import time_machine

    CLOCK_OFFSET = str(datetime.fromisoformat(FAKE_NOW).timestamp() - time.time())
    time_machine.travel(time.time() + float(CLOCK_OFFSET), tick=True).start()


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait(url: str, proc: subprocess.Popen, log: Path, secs: int = 60) -> None:
    deadline = time.time() + secs
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"process exited early:\n{log.read_text()[-4000:]}")
        try:
            requests.get(url, timeout=1)
            return
        except requests.RequestException:
            time.sleep(0.3)
    raise RuntimeError(f"timed out waiting for {url}:\n{log.read_text()[-4000:]}")


@pytest.fixture(scope="session")
def stack():
    tmp = Path(tempfile.mkdtemp(prefix="solis-ct-"))
    llm = FakeLLM(tmp / "llm")
    procs = []
    try:
        if os.environ.get("SOLIS_BASE_URL"):
            base = os.environ["SOLIS_BASE_URL"]
            mongo_url = os.environ["SOLIS_MONGO_URL"]
            db_name = os.environ["SOLIS_DB_NAME"]
        else:
            mongod = shutil.which("mongod")
            assert mongod, "mongod not found on PATH"
            mport = _free_port()
            (tmp / "db").mkdir()
            mlog = tmp / "mongod.log"
            mp = subprocess.Popen(
                [mongod, "--dbpath", str(tmp / "db"), "--port", str(mport), "--bind_ip", "127.0.0.1",
                 "--logpath", str(mlog),
                 # mongod runs on the real clock and would expire fake-dated documents
                 "--setParameter", "ttlMonitorEnabled=false"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            procs.append(mp)
            mongo_url = f"mongodb://127.0.0.1:{mport}"
            db_name = "solis_contract"
            from pymongo import MongoClient
            for _ in range(100):
                try:
                    MongoClient(mongo_url, serverSelectionTimeoutMS=300).admin.command("ping")
                    break
                except Exception:
                    time.sleep(0.2)

            backend_dir = Path(os.environ.get("SOLIS_BACKEND_DIR", ROOT.parent / "backend")).resolve()
            bport = _free_port()
            env = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")}
            env.update({
                "MONGO_URL": mongo_url,
                "DB_NAME": db_name,
                "EMERGENT_LLM_KEY": "sk-emergent-contract-test",
                "FAKE_LLM_DIR": str(llm.dir),
                "PYTHONPATH": os.pathsep.join([str(ROOT / "fake_clock"), str(ROOT / "fake_llm"), str(backend_dir)]),
                "SOLIS_CLOCK_OFFSET": CLOCK_OFFSET,
                "MASTER_USER_IDS": "",
                # Ranking ties used to fall to hash order (fixed). Every run
                # now uses a different seed so any new hash-order dependence
                # shows up as a failure. Set SOLIS_HASHSEED to reproduce one.
                "PYTHONHASHSEED": os.environ.get("SOLIS_HASHSEED", "random"),
            })
            blog = tmp / "backend.log"
            bp = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", os.environ.get("SOLIS_APP", "server:app"),
                 "--host", "127.0.0.1", "--port", str(bport), "--log-level", "warning"],
                cwd=str(backend_dir), env=env, stdout=open(blog, "w"), stderr=subprocess.STDOUT,
            )
            procs.append(bp)
            base = f"http://127.0.0.1:{bport}"
            _wait(base + os.environ.get("SOLIS_HEALTH_PATH", "/api/solis/intro"), bp, blog)

        adapter_mod = importlib.import_module("adapters." + os.environ.get("SOLIS_ADAPTER", "legacy"))
        cls = next(v for k, v in vars(adapter_mod).items() if k.endswith("Backend") and k != "Backend")
        yield {"api": cls(base, mongo_url, db_name), "llm": llm, "tmp": tmp}
    finally:
        for p in reversed(procs):
            p.terminate()
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
        if os.environ.get("SOLIS_LOG_COPY") and (tmp / "backend.log").exists():
            shutil.copy(tmp / "backend.log", os.environ["SOLIS_LOG_COPY"])
        shutil.rmtree(tmp, ignore_errors=True)


@pytest.fixture(scope="session")
def api(stack):
    return stack["api"]


@pytest.fixture()
def llm(stack):
    stack["llm"].reset()
    yield stack["llm"]
    stack["llm"].reset()
