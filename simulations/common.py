"""Shared sandbox helpers: data paths, response envelope, fault injection.

Each agency owns its own SQLite file. Nothing in backend/ may import this package;
Bridger reaches the agencies only over HTTP (CLAUDE.md, Architecture).
"""

from __future__ import annotations

import asyncio
import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi.responses import JSONResponse, Response

REPO_ROOT = Path(__file__).resolve().parent.parent

AGENCIES = ("kwirs", "vio", "frsc")
SOURCES = {"kwirs": "KWIRS-SANDBOX", "vio": "VIO-SANDBOX", "frsc": "FRSC-SANDBOX"}
FAULT_MODES = ("none", "timeout", "http_503", "malformed", "slow")


def data_dir() -> Path:
    """Directory holding the sandbox .db files (env BRIDGER_DATA_DIR, default ./data)."""
    path = Path(os.getenv("BRIDGER_DATA_DIR") or REPO_ROOT / "data")
    path.mkdir(parents=True, exist_ok=True)
    return path


def seed_dir() -> Path:
    return Path(os.getenv("BRIDGER_SEED_DIR") or REPO_ROOT / "data" / "synthetic")


def db_path(agency: str) -> Path:
    return data_dir() / f"sim_{agency}.db"


@contextmanager
def connect(agency: str) -> Iterator[sqlite3.Connection]:
    """Open the agency's own DB; commit on success, roll back on error, always close."""
    conn = sqlite3.connect(db_path(agency), timeout=5)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def envelope(agency: str, record_ref: str, data: Any) -> dict[str, Any]:
    return {"source": SOURCES[agency], "record_ref": record_ref, "retrieved_at": now_iso(), "data": data}


def not_found(agency: str, record_ref: str) -> JSONResponse:
    body = envelope(agency, record_ref, None)
    body["error"] = "NOT_FOUND"
    return JSONResponse(body, status_code=404)


def error(agency: str, record_ref: str, status_code: int, code: str, detail: str) -> JSONResponse:
    body = envelope(agency, record_ref, None)
    body["error"] = code
    body["detail"] = detail
    return JSONResponse(body, status_code=status_code)


# ---------------------------------------------------------------- faults

@dataclass
class Fault:
    mode: str = "none"
    remaining: int | None = None  # None = persistent


_faults: dict[str, Fault] = {a: Fault() for a in AGENCIES}


def set_fault(agency: str, mode: str, count: int | None) -> Fault:
    _faults[agency] = Fault(mode=mode, remaining=None if mode == "none" else count)
    return _faults[agency]


def clear_faults() -> None:
    for agency in AGENCIES:
        _faults[agency] = Fault()


def fault_state() -> dict[str, dict[str, Any]]:
    return {a: {"mode": f.mode, "remaining": f.remaining} for a, f in _faults.items()}


def _take_fault(agency: str) -> str:
    """Consume one fault for this request; return the mode to apply."""
    fault = _faults[agency]
    if fault.mode == "none":
        return "none"
    if fault.remaining is not None:
        if fault.remaining <= 0:
            _faults[agency] = Fault()
            return "none"
        fault.remaining -= 1
        if fault.remaining == 0:
            _faults[agency] = Fault()
    return fault.mode


async def apply_fault(agency: str, record_ref: str) -> Response | None:
    """Return a faulty response to send instead of the real one, or None to proceed.

    timeout: hangs for SIM_TIMEOUT_S (default 10 s, longer than Bridger's 5 s client timeout), then 504.
    slow:    delays SIM_SLOW_S (default 2 s), then answers normally.
    """
    mode = _take_fault(agency)
    if mode == "none":
        return None
    if mode == "slow":
        await asyncio.sleep(float(os.getenv("SIM_SLOW_S", "2")))
        return None
    if mode == "timeout":
        await asyncio.sleep(float(os.getenv("SIM_TIMEOUT_S", "10")))
        return error(agency, record_ref, 504, "GATEWAY_TIMEOUT", "Simulated upstream timeout.")
    if mode == "http_503":
        return error(agency, record_ref, 503, "SERVICE_UNAVAILABLE", "Simulated outage.")
    if mode == "malformed":
        # Truncated JSON on a 200: the client must classify this as MALFORMED, never OK.
        return Response(content='{"source": "' + SOURCES[agency] + '", "data": [{"broken', status_code=200,
                        media_type="application/json")
    return None
