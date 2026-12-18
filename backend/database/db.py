"""Bridger operational database (data/bridger.db). Not an agency registry.

Tables: investigations, investigation_events, cases (minimal until M7).
No chain-of-thought is stored: events hold tool names, args, outcomes and one-line summaries.
"""

from __future__ import annotations

import json
import secrets
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS investigations (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    status TEXT NOT NULL,              -- RUNNING | COMPLETED | INCOMPLETE | FAILED | INTERRUPTED
    requested_mode TEXT NOT NULL,      -- llm | deterministic
    mode TEXT NOT NULL,                -- LLM | DETERMINISTIC_FALLBACK
    llm_attempted INTEGER NOT NULL DEFAULT 0,
    model TEXT,
    fallback_reason TEXT,
    verdict TEXT,                      -- JSON
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    model_turns INTEGER NOT NULL DEFAULT 0,
    tool_calls INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER
);
CREATE TABLE IF NOT EXISTS investigation_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    investigation_id TEXT NOT NULL REFERENCES investigations(id),
    seq INTEGER NOT NULL,
    type TEXT NOT NULL,                -- MODEL_TURN | TOOL_CALL | TOOL_RESULT | DECISION | ERROR
    tool TEXT,
    args TEXT,                         -- JSON
    outcome TEXT,
    summary TEXT,
    latency_ms INTEGER,
    model TEXT,
    prompt_tokens INTEGER,
    completion_tokens INTEGER,
    created_at TEXT NOT NULL,
    UNIQUE (investigation_id, seq)
);
CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    category TEXT NOT NULL,
    assigned_agency TEXT NOT NULL,
    status TEXT NOT NULL,              -- OPEN | CLOSED
    summary TEXT NOT NULL,
    evidence_refs TEXT NOT NULL,       -- JSON list
    investigation_id TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_inv ON investigation_events (investigation_id, seq);
CREATE INDEX IF NOT EXISTS idx_cases_app ON cases (application_id, category, status);
"""

_initialised: set[Path] = set()


def db_path() -> Path:
    return config.data_dir() / "bridger.db"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    path = db_path()
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        if path not in _initialised:
            conn.executescript(SCHEMA)
            _initialised.add(path)
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def new_id(prefix: str) -> str:
    return f"{prefix}-{datetime.now(timezone.utc):%Y%m%d}-{secrets.token_hex(3).upper()}"


# ------------------------------------------------------------ investigations

def create_investigation(application_id: str, requested_mode: str, mode: str, llm_attempted: bool,
                         model: str | None, fallback_reason: str | None) -> str:
    inv_id = new_id("INV")
    with connect() as conn:
        conn.execute(
            "INSERT INTO investigations (id, application_id, status, requested_mode, mode, llm_attempted, model, "
            "fallback_reason, started_at) VALUES (?, ?, 'RUNNING', ?, ?, ?, ?, ?, ?)",
            (inv_id, application_id, requested_mode, mode, int(llm_attempted), model, fallback_reason, now_iso()),
        )
    return inv_id


def update_investigation(inv_id: str, **fields: Any) -> None:
    if "verdict" in fields and fields["verdict"] is not None:
        fields["verdict"] = json.dumps(fields["verdict"])
    cols = ", ".join(f"{k} = ?" for k in fields)
    with connect() as conn:
        conn.execute(f"UPDATE investigations SET {cols} WHERE id = ?", (*fields.values(), inv_id))


def add_usage(inv_id: str, prompt_tokens: int, completion_tokens: int, cost: float | None) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE investigations SET prompt_tokens = prompt_tokens + ?, completion_tokens = completion_tokens + ?, "
            "cost_usd = CASE WHEN ? IS NULL THEN cost_usd ELSE COALESCE(cost_usd, 0) + ? END, "
            "model_turns = model_turns + 1 WHERE id = ?",
            (prompt_tokens, completion_tokens, cost, cost, inv_id),
        )


def increment_tool_calls(inv_id: str) -> None:
    with connect() as conn:
        conn.execute("UPDATE investigations SET tool_calls = tool_calls + 1 WHERE id = ?", (inv_id,))


def get_investigation(inv_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM investigations WHERE id = ?", (inv_id,)).fetchone()
    if row is None:
        return None
    out = dict(row)
    out["verdict"] = json.loads(out["verdict"]) if out["verdict"] else None
    out["llm_attempted"] = bool(out["llm_attempted"])
    return out


def mark_interrupted() -> int:
    """On startup: runs left RUNNING by a previous process can never finish."""
    with connect() as conn:
        cur = conn.execute("UPDATE investigations SET status = 'INTERRUPTED', finished_at = ? WHERE status = 'RUNNING'",
                           (now_iso(),))
        return cur.rowcount


def count_llm_investigations() -> int:
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM investigations WHERE llm_attempted = 1").fetchone()[0]


def total_tokens() -> int:
    with connect() as conn:
        return conn.execute(
            "SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) FROM investigations").fetchone()[0]


# ------------------------------------------------------------ events

def add_event(inv_id: str, seq: int, type_: str, *, tool: str | None = None, args: Any = None,
              outcome: str | None = None, summary: str | None = None, latency_ms: int | None = None,
              model: str | None = None, prompt_tokens: int | None = None,
              completion_tokens: int | None = None) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO investigation_events (investigation_id, seq, type, tool, args, outcome, summary, latency_ms, "
            "model, prompt_tokens, completion_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (inv_id, seq, type_, tool, json.dumps(args) if args is not None else None, outcome,
             (summary or "")[:300], latency_ms, model, prompt_tokens, completion_tokens, now_iso()),
        )


def list_events(inv_id: str, after: int = 0) -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT seq, type, tool, args, outcome, summary, latency_ms, model, prompt_tokens, completion_tokens, "
            "created_at FROM investigation_events WHERE investigation_id = ? AND seq > ? ORDER BY seq",
            (inv_id, after),
        ).fetchall()
    events = []
    for r in rows:
        e = dict(r)
        e["args"] = json.loads(e["args"]) if e["args"] else None
        events.append(e)
    return events


# ------------------------------------------------------------ cases (minimal; full logic in M7)

def create_or_reuse_case(application_id: str, category: str, assigned_agency: str, summary: str,
                         evidence_refs: list[str], investigation_id: str | None) -> tuple[dict[str, Any], bool]:
    """Return (case, reused). An OPEN case with the same application + category is reused (S10)."""
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM cases WHERE application_id = ? AND category = ? AND status = 'OPEN'",
            (application_id, category),
        ).fetchone()
        if row is not None:
            case = dict(row)
            case["evidence_refs"] = json.loads(case["evidence_refs"])
            return case, True
        case = {
            "id": new_id("CASE"), "application_id": application_id, "category": category,
            "assigned_agency": assigned_agency, "status": "OPEN", "summary": summary,
            "evidence_refs": evidence_refs, "investigation_id": investigation_id, "created_at": now_iso(),
        }
        conn.execute(
            "INSERT INTO cases (id, application_id, category, assigned_agency, status, summary, evidence_refs, "
            "investigation_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (case["id"], application_id, category, assigned_agency, "OPEN", summary, json.dumps(evidence_refs),
             investigation_id, case["created_at"]),
        )
    return case, False


# ------------------------------------------------------------ metrics

def metrics() -> dict[str, Any]:
    with connect() as conn:
        def scalar(sql: str) -> Any:
            return conn.execute(sql).fetchone()[0]

        by_status = dict(conn.execute("SELECT status, COUNT(*) FROM investigations GROUP BY status").fetchall())
        by_mode = dict(conn.execute("SELECT mode, COUNT(*) FROM investigations GROUP BY mode").fetchall())
        fallback_reasons = dict(conn.execute(
            "SELECT fallback_reason, COUNT(*) FROM investigations WHERE fallback_reason IS NOT NULL "
            "GROUP BY fallback_reason").fetchall())
        return {
            "investigations_total": scalar("SELECT COUNT(*) FROM investigations"),
            "investigations_by_status": by_status,
            "investigations_by_mode": by_mode,
            "fallback_reasons": fallback_reasons,
            "llm_investigations_used": scalar("SELECT COUNT(*) FROM investigations WHERE llm_attempted = 1"),
            "llm_investigations_cap": config.demo_max_llm_investigations(),
            "model_turns": scalar("SELECT COALESCE(SUM(model_turns), 0) FROM investigations"),
            "tool_calls": scalar("SELECT COUNT(*) FROM investigation_events WHERE type = 'TOOL_CALL'"),
            "unknown_tool_rejections": scalar(
                "SELECT COUNT(*) FROM investigation_events WHERE type = 'ERROR' AND outcome = 'UNKNOWN_TOOL'"),
            "prompt_tokens": scalar("SELECT COALESCE(SUM(prompt_tokens), 0) FROM investigations"),
            "completion_tokens": scalar("SELECT COALESCE(SUM(completion_tokens), 0) FROM investigations"),
            "cost_usd": scalar("SELECT SUM(cost_usd) FROM investigations"),
            "token_budget": config.token_budget(),
            "avg_duration_ms": scalar(
                "SELECT CAST(AVG(duration_ms) AS INTEGER) FROM investigations WHERE duration_ms IS NOT NULL"),
            "cases_open": scalar("SELECT COUNT(*) FROM cases WHERE status = 'OPEN'"),
            "cases_total": scalar("SELECT COUNT(*) FROM cases"),
        }
