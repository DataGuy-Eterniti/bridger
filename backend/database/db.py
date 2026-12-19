"""Bridger operational database (data/bridger.db). Not an agency registry.

Tables: investigations, investigation_events, cases, case_history, authorisations, audit_events,
retry_jobs, workflow_state. audit_events is append-only: there is no update/delete code path, and
SQLite triggers abort any UPDATE or DELETE. No chain-of-thought is stored anywhere.
LLM usage guards live in a separate ledger (usage.py) so a demo reset cannot clear them.
"""

from __future__ import annotations

import json
import secrets
import os
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend import config

from . import usage

ACTIVE_CASE_STATUSES = ("OPEN", "AUTO_RESOLVING", "ESCALATED")
CASE_STATUSES = ACTIVE_CASE_STATUSES + ("RESOLVED",)

SCHEMA = """
CREATE TABLE IF NOT EXISTS investigations (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    status TEXT NOT NULL,              -- RUNNING | WAITING_RETRY | COMPLETED | INCOMPLETE | FAILED | INTERRUPTED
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
    duration_ms INTEGER,
    trigger TEXT NOT NULL DEFAULT 'OPS_MANUAL',   -- OPS_MANUAL | VIO_ROADSIDE | CITIZEN_REPORT | MONITOR | AGENCY_ACTION
    trigger_actor TEXT,                           -- who/what started it (email, "citizen", "monitor")
    trigger_ref TEXT                              -- trigger request id, if any
);
CREATE TABLE IF NOT EXISTS investigation_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    investigation_id TEXT NOT NULL REFERENCES investigations(id),
    seq INTEGER NOT NULL,
    type TEXT NOT NULL,                -- MODEL_TURN | TOOL_CALL | TOOL_RESULT | DECISION | ERROR
    tool TEXT,
    args TEXT,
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
    status TEXT NOT NULL,              -- OPEN | AUTO_RESOLVING | RESOLVED | ESCALATED
    summary TEXT NOT NULL,
    evidence_refs TEXT NOT NULL,       -- JSON list
    investigation_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    resolved_at TEXT,
    resolved_by TEXT                   -- agent | system | officer
);
CREATE TABLE IF NOT EXISTS case_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id TEXT NOT NULL REFERENCES cases(id),
    at TEXT NOT NULL,
    actor TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    note TEXT
);
CREATE TABLE IF NOT EXISTS authorisations (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    case_id TEXT,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL,              -- PENDING | APPROVED | DENIED
    requested_by TEXT NOT NULL,
    investigation_id TEXT,
    decided_by TEXT,
    decision_note TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    actor TEXT NOT NULL,               -- agent | officer | admin | citizen | system
    action TEXT NOT NULL,
    resource TEXT NOT NULL,
    outcome TEXT NOT NULL,
    policy_reasons TEXT,               -- JSON list
    investigation_id TEXT,
    detail TEXT,
    user_id TEXT,                      -- signed-in officer, when a human acted
    agency TEXT,                       -- that officer's agency
    trigger TEXT                       -- investigation trigger, when the event relates to one
);
CREATE TABLE IF NOT EXISTS trigger_requests (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,                -- VIO_ROADSIDE | CITIZEN_REPORT | MONITOR
    application_id TEXT NOT NULL,
    query TEXT,                        -- what the requester entered (licence number or application id)
    reason TEXT,
    note TEXT,
    actor TEXT NOT NULL,
    user_id TEXT,
    agency TEXT,
    client_hash TEXT,                  -- sha256 of client IP (citizen rate limiting), never the IP itself
    investigation_id TEXT,
    reused_investigation INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS audit_events_no_update BEFORE UPDATE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_events_no_delete BEFORE DELETE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;
CREATE TABLE IF NOT EXISTS retry_jobs (
    id TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL,         -- investigation|agency|method|path
    investigation_id TEXT NOT NULL,
    application_id TEXT NOT NULL,
    agency TEXT NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    status TEXT NOT NULL,              -- PENDING | RUNNING | SUCCEEDED | FAILED
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL,
    next_attempt_at REAL NOT NULL,     -- unix seconds
    last_error TEXT,
    requested_by TEXT NOT NULL,        -- agent | system
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,          -- lower-cased
    name TEXT NOT NULL,
    agency TEXT NOT NULL,                -- BRIDGER_OPS | KWIRS | VIO | FRSC
    password_hash TEXT NOT NULL,         -- scrypt$n$r$p$salt$hash
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,         -- sha256 of the cookie token; the raw token is never stored
    user_id TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    expires_at REAL NOT NULL             -- unix seconds
);
CREATE TABLE IF NOT EXISTS workflow_state (
    application_id TEXT PRIMARY KEY,
    tracked_stage TEXT NOT NULL,
    investigation_id TEXT,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_inv ON investigation_events (investigation_id, seq);
CREATE INDEX IF NOT EXISTS idx_cases_app ON cases (application_id, category, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_case ON cases (application_id, category)
    WHERE status IN ('OPEN', 'AUTO_RESOLVING', 'ESCALATED');
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_job ON retry_jobs (fingerprint) WHERE status IN ('PENDING', 'RUNNING');
CREATE INDEX IF NOT EXISTS idx_jobs_due ON retry_jobs (status, next_attempt_at);
"""

_MIGRATIONS = {"cases": {"updated_at": "TEXT", "resolved_at": "TEXT", "resolved_by": "TEXT"},
               "audit_events": {"user_id": "TEXT", "agency": "TEXT", "trigger": "TEXT"},
               "investigations": {"trigger": "TEXT NOT NULL DEFAULT 'OPS_MANUAL'", "trigger_actor": "TEXT",
                                  "trigger_ref": "TEXT"}}
_initialised: set[Path] = set()


def db_path() -> Path:
    return config.data_dir() / "bridger.db"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _migrate(conn: sqlite3.Connection) -> None:
    """Add columns introduced after M4 to an existing dev database."""
    for table, cols in _MIGRATIONS.items():
        existing = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        if not existing:
            continue
        for col, kind in cols.items():
            if col not in existing:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    path = db_path()
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    if os.getenv("BRIDGER_SQLITE_FAST") == "1":  # tests only: skip fsync; production keeps SQLite defaults
        conn.execute("PRAGMA synchronous=OFF")
        conn.execute("PRAGMA journal_mode=MEMORY")
    try:
        if path not in _initialised:
            _migrate(conn)
            conn.executescript(SCHEMA)
            _initialised.add(path)
            usage.backfill([tuple(r) for r in conn.execute(  # pre-ledger LLM runs still count towards the cap
                "SELECT id, started_at, model, prompt_tokens, completion_tokens, cost_usd FROM investigations "
                "WHERE llm_attempted = 1").fetchall()])
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def reset_database() -> None:
    """Demo reset: delete bridger.db (the LLM usage ledger is a separate file and is kept)."""
    path = db_path()
    _initialised.discard(path)
    for p in (path, path.with_name(path.name + "-journal")):
        if p.exists():
            p.unlink()


def new_id(prefix: str) -> str:
    return f"{prefix}-{datetime.now(timezone.utc):%Y%m%d}-{secrets.token_hex(3).upper()}"


def _loads(value: str | None, default: Any = None) -> Any:
    return json.loads(value) if value else default


# ------------------------------------------------------------ investigations

TRIGGERS = ("OPS_MANUAL", "VIO_ROADSIDE", "CITIZEN_REPORT", "MONITOR", "AGENCY_ACTION")


def create_investigation(application_id: str, requested_mode: str, mode: str, llm_attempted: bool,
                         model: str | None, fallback_reason: str | None, *, trigger: str = "OPS_MANUAL",
                         trigger_actor: str | None = None, trigger_ref: str | None = None) -> str:
    if trigger not in TRIGGERS:
        raise ValueError(f"unknown trigger {trigger}")
    inv_id = new_id("INV")
    with connect() as conn:
        conn.execute(
            "INSERT INTO investigations (id, application_id, status, requested_mode, mode, llm_attempted, model, "
            "fallback_reason, started_at, trigger, trigger_actor, trigger_ref) "
            "VALUES (?, ?, 'RUNNING', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (inv_id, application_id, requested_mode, mode, int(llm_attempted), model, fallback_reason, now_iso(),
             trigger, trigger_actor, trigger_ref),
        )
    if llm_attempted:
        usage.record_llm_investigation(inv_id, model)
    return inv_id


def update_investigation(inv_id: str, **fields: Any) -> None:
    if "verdict" in fields and fields["verdict"] is not None:
        fields["verdict"] = json.dumps(fields["verdict"], default=str)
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
    usage.add_tokens(inv_id, prompt_tokens, completion_tokens, cost)


def increment_tool_calls(inv_id: str) -> None:
    with connect() as conn:
        conn.execute("UPDATE investigations SET tool_calls = tool_calls + 1 WHERE id = ?", (inv_id,))


def _inv_row(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    out = dict(row)
    out["verdict"] = _loads(out["verdict"])
    out["llm_attempted"] = bool(out["llm_attempted"])
    return out


def get_investigation(inv_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        return _inv_row(conn.execute("SELECT * FROM investigations WHERE id = ?", (inv_id,)).fetchone())


def list_investigations(limit: int = 50, application_id: str | None = None) -> list[dict[str, Any]]:
    sql, args = "SELECT * FROM investigations", []
    if application_id:
        sql, args = sql + " WHERE application_id = ?", [application_id]
    with connect() as conn:
        rows = conn.execute(sql + " ORDER BY started_at DESC LIMIT ?", (*args, limit)).fetchall()
    return [_inv_row(r) for r in rows]


def active_investigation(application_id: str) -> dict[str, Any] | None:
    """An investigation for this application that is still RUNNING or WAITING_RETRY (deduplicates triggers)."""
    with connect() as conn:
        row = conn.execute("SELECT * FROM investigations WHERE application_id = ? AND status IN ('RUNNING', "
                           "'WAITING_RETRY') ORDER BY started_at DESC LIMIT 1", (application_id,)).fetchone()
    return _inv_row(row)


def latest_investigation(application_id: str) -> dict[str, Any] | None:
    found = list_investigations(1, application_id)
    return found[0] if found else None


def mark_interrupted() -> int:
    """On startup: runs left RUNNING by a previous process can never finish (WAITING_RETRY ones resume)."""
    with connect() as conn:
        cur = conn.execute("UPDATE investigations SET status = 'INTERRUPTED', finished_at = ? WHERE status = 'RUNNING'",
                           (now_iso(),))
        return cur.rowcount


def count_llm_investigations() -> int:
    return usage.llm_investigations()


def total_tokens() -> int:
    return int(usage.totals()["total_tokens"])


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


def max_seq(inv_id: str) -> int:
    with connect() as conn:
        return conn.execute("SELECT COALESCE(MAX(seq), 0) FROM investigation_events WHERE investigation_id = ?",
                            (inv_id,)).fetchone()[0]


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
        e["args"] = _loads(e["args"])
        events.append(e)
    return events


# ------------------------------------------------------------ audit (append-only)

def audit(actor: str, action: str, resource: str, outcome: str, *, policy_reasons: list[str] | None = None,
          investigation_id: str | None = None, detail: str | None = None, user_id: str | None = None,
          agency: str | None = None, trigger: str | None = None) -> None:
    with connect() as conn:
        if trigger is None and investigation_id:
            row = conn.execute("SELECT trigger FROM investigations WHERE id = ?", (investigation_id,)).fetchone()
            trigger = row[0] if row else None
        conn.execute(
            "INSERT INTO audit_events (created_at, actor, action, resource, outcome, policy_reasons, investigation_id, "
            "detail, user_id, agency, trigger) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (now_iso(), actor, action, resource, outcome,
             json.dumps(policy_reasons) if policy_reasons is not None else None, investigation_id,
             (detail or "")[:500] or None, user_id, agency, trigger),
        )


def list_audit(after_id: int = 0, limit: int = 200, action: str | None = None,
               investigation_id: str | None = None) -> list[dict[str, Any]]:
    sql, args = "SELECT * FROM audit_events WHERE id > ?", [after_id]
    if action:
        sql, args = sql + " AND action = ?", [*args, action]
    if investigation_id:
        sql, args = sql + " AND investigation_id = ?", [*args, investigation_id]
    with connect() as conn:
        rows = conn.execute(sql + " ORDER BY id LIMIT ?", (*args, limit)).fetchall()
    out = []
    for r in rows:
        e = dict(r)
        e["policy_reasons"] = _loads(e["policy_reasons"])
        out.append(e)
    return out


def audit_for_case(case_id: str, application_id: str) -> list[dict[str, Any]]:
    """Audit events touching a case or its application (policy decisions, sandbox writes, workflow)."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM audit_events WHERE resource = ? OR resource = ? OR resource LIKE ? ORDER BY id",
            (f"case:{case_id}", f"application:{application_id}", f"FRSC:{application_id}:%"),
        ).fetchall()
    out = []
    for r in rows:
        e = dict(r)
        e["policy_reasons"] = _loads(e["policy_reasons"])
        out.append(e)
    return out


# ------------------------------------------------------------ cases

def _case_row(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    case = dict(row)
    case["evidence_refs"] = _loads(case["evidence_refs"], [])
    return case


def _history(conn: sqlite3.Connection, case_id: str, actor: str, from_status: str | None, to_status: str,
             note: str) -> None:
    conn.execute("INSERT INTO case_history (case_id, at, actor, from_status, to_status, note) VALUES (?, ?, ?, ?, ?, ?)",
                 (case_id, now_iso(), actor, from_status, to_status, note[:300]))


def create_or_reuse_case(application_id: str, category: str, assigned_agency: str, summary: str,
                         evidence_refs: list[str], investigation_id: str | None, actor: str = "system",
                         status: str = "OPEN") -> tuple[dict[str, Any], bool]:
    """Return (case, reused). One ACTIVE case per (application, category) (S10), enforced by a unique index."""
    with connect() as conn:
        placeholders = ",".join("?" * len(ACTIVE_CASE_STATUSES))
        row = conn.execute(
            f"SELECT * FROM cases WHERE application_id = ? AND category = ? AND status IN ({placeholders})",
            (application_id, category, *ACTIVE_CASE_STATUSES),
        ).fetchone()
        if row is not None:
            case = _case_row(row)
            new_refs = [r for r in evidence_refs if r not in case["evidence_refs"]]
            if new_refs:
                case["evidence_refs"] += new_refs
                conn.execute("UPDATE cases SET evidence_refs = ?, updated_at = ? WHERE id = ?",
                             (json.dumps(case["evidence_refs"]), now_iso(), case["id"]))
            return case, True
        at = now_iso()
        case = {"id": new_id("CASE"), "application_id": application_id, "category": category,
                "assigned_agency": assigned_agency, "status": status, "summary": summary,
                "evidence_refs": evidence_refs, "investigation_id": investigation_id, "created_at": at,
                "updated_at": at, "resolved_at": None, "resolved_by": None}
        conn.execute(
            "INSERT INTO cases (id, application_id, category, assigned_agency, status, summary, evidence_refs, "
            "investigation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (case["id"], application_id, category, assigned_agency, status, summary, json.dumps(evidence_refs),
             investigation_id, at, at),
        )
        _history(conn, case["id"], actor, None, status, f"Opened: {summary}")
    return case, False


def get_case(case_id: str, with_history: bool = False) -> dict[str, Any] | None:
    with connect() as conn:
        case = _case_row(conn.execute("SELECT * FROM cases WHERE id = ?", (case_id,)).fetchone())
        if case and case.get("investigation_id"):
            row = conn.execute("SELECT trigger, trigger_actor FROM investigations WHERE id = ?",
                               (case["investigation_id"],)).fetchone()
            case["trigger"], case["trigger_actor"] = (row[0], row[1]) if row else (None, None)
        if case and with_history:
            case["history"] = [dict(r) for r in conn.execute(
                "SELECT at, actor, from_status, to_status, note FROM case_history WHERE case_id = ? ORDER BY id",
                (case_id,)).fetchall()]
            case["authorisations"] = [dict(r) for r in conn.execute(
                "SELECT * FROM authorisations WHERE case_id = ? ORDER BY created_at", (case_id,)).fetchall()]
    return case


def list_cases(status: str | None = None, application_id: str | None = None, limit: int = 200) -> list[dict]:
    sql, args = "SELECT * FROM cases WHERE 1=1", []
    if status:
        sql, args = sql + " AND status = ?", [*args, status]
    if application_id:
        sql, args = sql + " AND application_id = ?", [*args, application_id]
    with connect() as conn:
        rows = conn.execute(sql + " ORDER BY created_at DESC LIMIT ?", (*args, limit)).fetchall()
    return [_case_row(r) for r in rows]


def active_cases(application_id: str) -> list[dict[str, Any]]:
    return [c for c in list_cases(application_id=application_id) if c["status"] in ACTIVE_CASE_STATUSES]


def update_case(case_id: str, *, actor: str, note: str, status: str | None = None,
                assigned_agency: str | None = None, resolved_by: str | None = None) -> dict[str, Any]:
    if status is not None and status not in CASE_STATUSES:
        raise ValueError(f"invalid case status {status}")
    with connect() as conn:
        case = _case_row(conn.execute("SELECT * FROM cases WHERE id = ?", (case_id,)).fetchone())
        if case is None:
            raise KeyError(case_id)
        new_status = status or case["status"]
        at = now_iso()
        conn.execute(
            "UPDATE cases SET status = ?, assigned_agency = ?, updated_at = ?, resolved_at = ?, resolved_by = ? "
            "WHERE id = ?",
            (new_status, assigned_agency or case["assigned_agency"], at,
             at if new_status == "RESOLVED" else case["resolved_at"],
             resolved_by if new_status == "RESOLVED" else case["resolved_by"], case_id),
        )
        _history(conn, case_id, actor, case["status"], new_status, note)
    return get_case(case_id)


# ------------------------------------------------------------ authorisations

def create_authorisation(application_id: str, case_id: str | None, action: str, reason: str, requested_by: str,
                         investigation_id: str | None) -> dict[str, Any]:
    auth = {"id": new_id("AUTH"), "application_id": application_id, "case_id": case_id, "action": action,
            "reason": reason, "status": "PENDING", "requested_by": requested_by,
            "investigation_id": investigation_id, "created_at": now_iso()}
    with connect() as conn:
        conn.execute(
            "INSERT INTO authorisations (id, application_id, case_id, action, reason, status, requested_by, "
            "investigation_id, created_at) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)",
            (auth["id"], application_id, case_id, action, reason, requested_by, investigation_id, auth["created_at"]),
        )
    return auth


def get_authorisation(auth_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM authorisations WHERE id = ?", (auth_id,)).fetchone()
    return dict(row) if row else None


def list_authorisations(status: str | None = None) -> list[dict[str, Any]]:
    sql, args = "SELECT * FROM authorisations", []
    if status:
        sql, args = sql + " WHERE status = ?", [status]
    with connect() as conn:
        return [dict(r) for r in conn.execute(sql + " ORDER BY created_at DESC", args).fetchall()]


def decide_authorisation(auth_id: str, approve: bool, decided_by: str, note: str) -> dict[str, Any] | None:
    """PENDING -> APPROVED|DENIED once. Returns None if not found or already decided."""
    with connect() as conn:
        cur = conn.execute(
            "UPDATE authorisations SET status = ?, decided_by = ?, decision_note = ?, decided_at = ? "
            "WHERE id = ? AND status = 'PENDING'",
            ("APPROVED" if approve else "DENIED", decided_by, note[:300], now_iso(), auth_id),
        )
        if cur.rowcount != 1:
            return None
    return get_authorisation(auth_id)


# ------------------------------------------------------------ retry jobs

def enqueue_job(investigation_id: str, application_id: str, agency: str, method: str, path: str,
                requested_by: str, first_delay_s: float, max_attempts: int) -> tuple[dict[str, Any], bool]:
    """Return (job, reused). The fingerprint is unique while the job is PENDING or RUNNING."""
    fingerprint = f"{investigation_id}|{agency}|{method}|{path}"
    with connect() as conn:
        row = conn.execute("SELECT * FROM retry_jobs WHERE fingerprint = ? AND status IN ('PENDING', 'RUNNING')",
                           (fingerprint,)).fetchone()
        if row is not None:
            return dict(row), True
        at = now_iso()
        job = {"id": new_id("JOB"), "fingerprint": fingerprint, "investigation_id": investigation_id,
               "application_id": application_id, "agency": agency, "method": method, "path": path,
               "status": "PENDING", "attempts": 0, "max_attempts": max_attempts,
               "next_attempt_at": time.time() + first_delay_s, "last_error": None, "requested_by": requested_by,
               "created_at": at, "updated_at": at}
        conn.execute(
            "INSERT INTO retry_jobs (id, fingerprint, investigation_id, application_id, agency, method, path, status, "
            "attempts, max_attempts, next_attempt_at, requested_by, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?, ?, ?, ?)",
            (job["id"], fingerprint, investigation_id, application_id, agency, method, path, max_attempts,
             job["next_attempt_at"], requested_by, at, at),
        )
    return job, False


def claim_due_jobs(now: float, limit: int = 10) -> list[dict[str, Any]]:
    """Atomically claim due PENDING jobs whose investigation is not still RUNNING."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT j.* FROM retry_jobs j LEFT JOIN investigations i ON i.id = j.investigation_id "
            "WHERE j.status = 'PENDING' AND j.next_attempt_at <= ? AND COALESCE(i.status, '') != 'RUNNING' "
            "ORDER BY j.next_attempt_at LIMIT ?", (now, limit)).fetchall()
        claimed = []
        for r in rows:
            cur = conn.execute("UPDATE retry_jobs SET status = 'RUNNING', updated_at = ? WHERE id = ? AND "
                               "status = 'PENDING'", (now_iso(), r["id"]))
            if cur.rowcount == 1:
                claimed.append({**dict(r), "status": "RUNNING"})
    return claimed


def finish_job(job_id: str, *, succeeded: bool, attempts: int, error: str | None = None,
               next_attempt_at: float | None = None) -> None:
    """succeeded -> SUCCEEDED; failed with next_attempt_at -> PENDING again; failed without -> FAILED."""
    status = "SUCCEEDED" if succeeded else ("PENDING" if next_attempt_at is not None else "FAILED")
    with connect() as conn:
        conn.execute(
            "UPDATE retry_jobs SET status = ?, attempts = ?, last_error = ?, next_attempt_at = COALESCE(?, "
            "next_attempt_at), updated_at = ? WHERE id = ?",
            (status, attempts, error, next_attempt_at, now_iso(), job_id),
        )


def requeue_running_jobs() -> int:
    """Startup: jobs left RUNNING by a dead process go back to PENDING (attempt not counted)."""
    with connect() as conn:
        return conn.execute("UPDATE retry_jobs SET status = 'PENDING', updated_at = ? WHERE status = 'RUNNING'",
                            (now_iso(),)).rowcount


def list_jobs(investigation_id: str | None = None, status: str | None = None) -> list[dict[str, Any]]:
    sql, args = "SELECT * FROM retry_jobs WHERE 1=1", []
    if investigation_id:
        sql, args = sql + " AND investigation_id = ?", [*args, investigation_id]
    if status:
        sql, args = sql + " AND status = ?", [*args, status]
    with connect() as conn:
        return [dict(r) for r in conn.execute(sql + " ORDER BY created_at", args).fetchall()]


def active_jobs(investigation_id: str) -> list[dict[str, Any]]:
    return [j for j in list_jobs(investigation_id) if j["status"] in ("PENDING", "RUNNING")]


# ------------------------------------------------------------ workflow tracking

def set_tracked_stage(application_id: str, stage: str, investigation_id: str | None) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO workflow_state (application_id, tracked_stage, investigation_id, updated_at) "
            "VALUES (?, ?, ?, ?) ON CONFLICT(application_id) DO UPDATE SET tracked_stage = excluded.tracked_stage, "
            "investigation_id = excluded.investigation_id, updated_at = excluded.updated_at",
            (application_id, stage, investigation_id, now_iso()),
        )


def get_tracked_stage(application_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM workflow_state WHERE application_id = ?", (application_id,)).fetchone()
    return dict(row) if row else None


# ------------------------------------------------------------ metrics

def metrics() -> dict[str, Any]:
    with connect() as conn:
        def scalar(sql: str) -> Any:
            return conn.execute(sql).fetchone()[0]

        def grouped(sql: str) -> dict[str, int]:
            return dict(conn.execute(sql).fetchall())

        m = {
            "investigations_total": scalar("SELECT COUNT(*) FROM investigations"),
            "investigations_by_status": grouped("SELECT status, COUNT(*) FROM investigations GROUP BY status"),
            "investigations_by_mode": grouped("SELECT mode, COUNT(*) FROM investigations GROUP BY mode"),
            "investigations_by_trigger": grouped("SELECT trigger, COUNT(*) FROM investigations GROUP BY trigger"),
            "fallback_reasons": grouped("SELECT fallback_reason, COUNT(*) FROM investigations "
                                        "WHERE fallback_reason IS NOT NULL GROUP BY fallback_reason"),
            "model_turns": scalar("SELECT COALESCE(SUM(model_turns), 0) FROM investigations"),
            "tool_calls": scalar("SELECT COUNT(*) FROM investigation_events WHERE type = 'TOOL_CALL'"),
            "unknown_tool_rejections": scalar(
                "SELECT COUNT(*) FROM investigation_events WHERE type = 'ERROR' AND outcome = 'UNKNOWN_TOOL'"),
            "prompt_tokens": scalar("SELECT COALESCE(SUM(prompt_tokens), 0) FROM investigations"),
            "completion_tokens": scalar("SELECT COALESCE(SUM(completion_tokens), 0) FROM investigations"),
            "cost_usd": scalar("SELECT SUM(cost_usd) FROM investigations"),
            "avg_duration_ms": scalar(
                "SELECT CAST(AVG(duration_ms) AS INTEGER) FROM investigations WHERE duration_ms IS NOT NULL"),
            "cases_total": scalar("SELECT COUNT(*) FROM cases"),
            "cases_by_status": grouped("SELECT status, COUNT(*) FROM cases GROUP BY status"),
            "cases_by_category": grouped("SELECT category, COUNT(*) FROM cases GROUP BY category"),
            "cases_open": scalar("SELECT COUNT(*) FROM cases WHERE status IN ('OPEN', 'AUTO_RESOLVING', 'ESCALATED')"),
            "cases_resolved": scalar("SELECT COUNT(*) FROM cases WHERE status = 'RESOLVED'"),
            "cases_escalated": scalar("SELECT COUNT(*) FROM cases WHERE status = 'ESCALATED'"),
            "autonomous_resolutions": scalar(
                "SELECT COUNT(*) FROM cases WHERE status = 'RESOLVED' AND resolved_by IN ('agent', 'system')"),
            "policy_allow": scalar("SELECT COUNT(*) FROM audit_events WHERE action = 'POLICY_DECISION' "
                                   "AND outcome = 'ALLOW'"),
            "policy_deny": scalar("SELECT COUNT(*) FROM audit_events WHERE action = 'POLICY_DECISION' "
                                  "AND outcome = 'DENY'"),
            "security_rejections": scalar("SELECT COUNT(*) FROM audit_events WHERE action = 'SECURITY_REJECTION'"),
            "retry_jobs_by_status": grouped("SELECT status, COUNT(*) FROM retry_jobs GROUP BY status"),
            "retry_attempts": scalar("SELECT COALESCE(SUM(attempts), 0) FROM retry_jobs"),
            "pending_authorisations": scalar("SELECT COUNT(*) FROM authorisations WHERE status = 'PENDING'"),
            "audit_events": scalar("SELECT COUNT(*) FROM audit_events"),
        }
    ledger = usage.totals()
    m["llm_investigations_used"] = ledger["llm_investigations"]
    m["llm_investigations_cap"] = config.demo_max_llm_investigations()
    m["llm_tokens_all_time"] = ledger["total_tokens"]
    m["llm_cost_usd_all_time"] = ledger["cost_usd"]
    m["token_budget"] = config.token_budget()
    return m


# ------------------------------------------------------------ users & sessions

def get_user_by_email(email: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    return dict(row) if row else None


def get_user(user_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def create_user(email: str, name: str, agency: str, password_hash: str, is_demo: bool = False) -> dict[str, Any]:
    user = {"id": new_id("USR"), "email": email, "name": name, "agency": agency, "password_hash": password_hash,
            "is_demo": int(is_demo), "created_at": now_iso()}
    with connect() as conn:
        conn.execute("INSERT INTO users (id, email, name, agency, password_hash, is_demo, created_at) "
                     "VALUES (?, ?, ?, ?, ?, ?, ?)", tuple(user.values()))
    return user


def create_users_if_absent(users: list[tuple[str, str, str, str, bool]]) -> int:
    """Insert (email, name, agency, password_hash, is_demo) rows whose email is new, in one transaction."""
    with connect() as conn:
        existing = {r[0] for r in conn.execute("SELECT email FROM users").fetchall()}
        rows = [(new_id("USR"), e, n, a, h, int(d), now_iso()) for e, n, a, h, d in users if e not in existing]
        conn.executemany("INSERT INTO users (id, email, name, agency, password_hash, is_demo, created_at) "
                         "VALUES (?, ?, ?, ?, ?, ?, ?)", rows)
    return len(rows)


def set_demo_password_hashes(hashes: dict[str, str]) -> int:
    """Replace the password hash of existing demo accounts (is_demo = 1 only)."""
    if not hashes:
        return 0
    with connect() as conn:
        cur = conn.executemany("UPDATE users SET password_hash = ? WHERE email = ? AND is_demo = 1",
                               [(h, e) for e, h in hashes.items()])
    return cur.rowcount


def demo_emails_missing(emails: list[str]) -> list[str]:
    with connect() as conn:
        existing = {r[0] for r in conn.execute("SELECT email FROM users").fetchall()}
    return [e for e in emails if e not in existing]


def create_session(token_hash: str, user_id: str, expires_at: float) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
        conn.execute("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (token_hash, user_id, now_iso(), expires_at))


def session_user(token_hash: str, now: float) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
            (token_hash, now)).fetchone()
    return dict(row) if row else None


def delete_session(token_hash: str) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))


# ------------------------------------------------------------ trigger requests & settings

def create_trigger_request(kind: str, application_id: str, actor: str, *, query: str | None = None,
                           reason: str | None = None, note: str | None = None, user_id: str | None = None,
                           agency: str | None = None, client_hash: str | None = None) -> dict[str, Any]:
    req = {"id": new_id("REQ"), "kind": kind, "application_id": application_id, "query": query, "reason": reason,
           "note": note, "actor": actor, "user_id": user_id, "agency": agency, "client_hash": client_hash,
           "investigation_id": None, "reused_investigation": 0, "created_at": now_iso()}
    with connect() as conn:
        conn.execute("INSERT INTO trigger_requests (id, kind, application_id, query, reason, note, actor, user_id, "
                     "agency, client_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                     (req["id"], kind, application_id, query, reason, note, actor, user_id, agency, client_hash,
                      req["created_at"]))
    return req


def link_trigger_request(req_id: str, investigation_id: str, reused: bool) -> None:
    with connect() as conn:
        conn.execute("UPDATE trigger_requests SET investigation_id = ?, reused_investigation = ? WHERE id = ?",
                     (investigation_id, int(reused), req_id))


def get_trigger_request(req_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM trigger_requests WHERE id = ?", (req_id,)).fetchone()
    return dict(row) if row else None


def recent_trigger_requests(kind: str, client_hash: str, since_iso: str) -> int:
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM trigger_requests WHERE kind = ? AND client_hash = ? AND created_at >= ?",
                            (kind, client_hash, since_iso)).fetchone()[0]


def last_trigger_time(kind: str, application_id: str) -> str | None:
    with connect() as conn:
        row = conn.execute("SELECT MAX(created_at) FROM trigger_requests WHERE kind = ? AND application_id = ?",
                           (kind, application_id)).fetchone()
    return row[0] if row else None


def get_setting(key: str, default: str | None = None) -> str | None:
    with connect() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row[0] if row else default


def set_setting(key: str, value: str) -> None:
    with connect() as conn:
        conn.execute("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE "
                     "SET value = excluded.value, updated_at = excluded.updated_at", (key, value, now_iso()))
