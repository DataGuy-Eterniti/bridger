"""LLM usage ledger in its own file (data/llm_usage.db).

Kept apart from bridger.db so POST /api/demo/reset (which clears bridger.db) can never reset the
public-demo guards: DEMO_MAX_LLM_INVESTIGATIONS and OPENROUTER_TOKEN_BUDGET are counted here.
"""

from __future__ import annotations

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from backend import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS llm_usage (
    investigation_id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    model TEXT,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL
);
"""
_initialised: set[Path] = set()


def ledger_path() -> Path:
    return config.data_dir() / "llm_usage.db"


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    path = ledger_path()
    conn = sqlite3.connect(path, timeout=10)
    if os.getenv("BRIDGER_SQLITE_FAST") == "1":  # tests only: skip fsync; production keeps SQLite defaults
        conn.execute("PRAGMA synchronous=OFF")
        conn.execute("PRAGMA journal_mode=MEMORY")
    try:
        if path not in _initialised:
            conn.executescript(SCHEMA)
            _initialised.add(path)
        yield conn
        conn.commit()
    finally:
        conn.close()


def record_llm_investigation(investigation_id: str, model: str | None) -> None:
    with _connect() as conn:
        conn.execute("INSERT OR IGNORE INTO llm_usage (investigation_id, started_at, model) VALUES (?, ?, ?)",
                     (investigation_id, datetime.now(timezone.utc).isoformat(), model))


def add_tokens(investigation_id: str, prompt_tokens: int, completion_tokens: int, cost: float | None) -> None:
    with _connect() as conn:
        conn.execute(
            "UPDATE llm_usage SET prompt_tokens = prompt_tokens + ?, completion_tokens = completion_tokens + ?, "
            "cost_usd = CASE WHEN ? IS NULL THEN cost_usd ELSE COALESCE(cost_usd, 0) + ? END "
            "WHERE investigation_id = ?",
            (prompt_tokens, completion_tokens, cost, cost, investigation_id),
        )


def llm_investigations() -> int:
    with _connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM llm_usage").fetchone()[0]


def totals() -> dict[str, float | int | None]:
    with _connect() as conn:
        row = conn.execute("SELECT COUNT(*), COALESCE(SUM(prompt_tokens), 0), COALESCE(SUM(completion_tokens), 0), "
                           "SUM(cost_usd) FROM llm_usage").fetchone()
    return {"llm_investigations": row[0], "prompt_tokens": row[1], "completion_tokens": row[2],
            "total_tokens": row[1] + row[2], "cost_usd": row[3]}


def backfill(rows: list[tuple]) -> None:
    """Import LLM investigations recorded before the ledger existed (idempotent)."""
    if not rows:
        return
    with _connect() as conn:
        conn.executemany(
            "INSERT OR IGNORE INTO llm_usage (investigation_id, started_at, model, prompt_tokens, completion_tokens, "
            "cost_usd) VALUES (?, ?, ?, ?, ?, ?)", rows)
