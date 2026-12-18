"""VIO sandbox (driving competency / inspections). Own SQLite file: sim_vio.db."""

from __future__ import annotations

import json

from fastapi import APIRouter, Query

from .common import health as _health, apply_fault, connect, envelope, seed_dir

AGENCY = "vio"
router = APIRouter(prefix="/vio", tags=["VIO sandbox"])

SCHEMA = """
CREATE TABLE IF NOT EXISTS inspections (
    inspection_id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PASSED','PENDING','FAILED')),
    certificate_ref TEXT,
    inspected_at TEXT
);
"""
FIELDS = ("inspection_id", "application_id", "type", "status", "certificate_ref", "inspected_at")


def is_empty() -> bool:
    with connect(AGENCY) as conn:
        conn.executescript(SCHEMA)
        return conn.execute("SELECT COUNT(*) FROM inspections").fetchone()[0] == 0


def seed() -> int:
    rows = json.loads((seed_dir() / "vio_inspections.json").read_text(encoding="utf-8"))["inspections"]
    with connect(AGENCY) as conn:
        conn.executescript("DROP TABLE IF EXISTS inspections;" + SCHEMA)
        conn.executemany(
            f"INSERT INTO inspections ({', '.join(FIELDS)}) VALUES ({', '.join('?' * len(FIELDS))})",
            [tuple(r[f] for f in FIELDS) for r in rows],
        )
    return len(rows)


@router.get("/inspections")
async def list_inspections(application_id: str = Query(...)):
    if (fault := await apply_fault(AGENCY, application_id)) is not None:
        return fault
    with connect(AGENCY) as conn:
        cur = conn.execute(
            f"SELECT {', '.join(FIELDS)} FROM inspections WHERE application_id = ? ORDER BY inspected_at",
            (application_id,),
        )
        rows = [dict(r) for r in cur.fetchall()]
    return envelope(AGENCY, application_id, rows)


@router.get("/health")
async def health():
    return _health(AGENCY)
