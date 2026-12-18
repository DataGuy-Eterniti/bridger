"""KW-IRS sandbox (state revenue / payments). Own SQLite file: sim_kwirs.db.

transaction_ref is deliberately NOT unique: the seed contains one reference recorded against two
applications (scenario S07), so lookups by reference return a list.
"""

from __future__ import annotations

import json

from fastapi import APIRouter, Query

from .common import health as _health, apply_fault, connect, envelope, not_found, seed_dir

AGENCY = "kwirs"
router = APIRouter(prefix="/kwirs", tags=["KW-IRS sandbox"])

SCHEMA = """
CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_ref TEXT NOT NULL,
    application_id TEXT NOT NULL,
    payer_name TEXT NOT NULL,
    amount_ngn INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('CONFIRMED','PENDING','FAILED')),
    paid_at TEXT
);
"""
FIELDS = ("transaction_ref", "application_id", "payer_name", "amount_ngn", "purpose", "status", "paid_at")


def is_empty() -> bool:
    with connect(AGENCY) as conn:
        conn.executescript(SCHEMA)
        return conn.execute("SELECT COUNT(*) FROM payments").fetchone()[0] == 0


def seed() -> int:
    rows = json.loads((seed_dir() / "kwirs_payments.json").read_text(encoding="utf-8"))["payments"]
    with connect(AGENCY) as conn:
        conn.executescript("DROP TABLE IF EXISTS payments;" + SCHEMA)
        conn.executemany(
            f"INSERT INTO payments ({', '.join(FIELDS)}) VALUES ({', '.join('?' * len(FIELDS))})",
            [tuple(r[f] for f in FIELDS) for r in rows],
        )
    return len(rows)


def _rows(where: str, value: str) -> list[dict]:
    with connect(AGENCY) as conn:
        cur = conn.execute(f"SELECT {', '.join(FIELDS)} FROM payments WHERE {where} = ? ORDER BY id", (value,))
        return [dict(r) for r in cur.fetchall()]


@router.get("/payments/{transaction_ref}")
async def get_payment(transaction_ref: str):
    if (fault := await apply_fault(AGENCY, transaction_ref)) is not None:
        return fault
    rows = _rows("transaction_ref", transaction_ref)
    if not rows:
        return not_found(AGENCY, transaction_ref)
    return envelope(AGENCY, transaction_ref, rows)


@router.get("/payments")
async def list_payments(application_id: str = Query(...)):
    if (fault := await apply_fault(AGENCY, application_id)) is not None:
        return fault
    return envelope(AGENCY, application_id, _rows("application_id", application_id))


@router.get("/health")
async def health():
    return _health(AGENCY)
