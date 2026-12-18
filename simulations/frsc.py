"""FRSC sandbox (federal licence applications). Own SQLite file: sim_frsc.db.

The only write is PATCH .../payment-verification, limited to PENDING -> VERIFIED and guarded by
the X-Bridger-Service-Token header. It changes payment_verification and updated_at only and keeps
its own history table.
"""

from __future__ import annotations

import hmac
import json
import os
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Header
from pydantic import BaseModel, Field

from .common import health as _health, apply_fault, connect, envelope, error, not_found, now_iso, seed_dir

AGENCY = "frsc"
router = APIRouter(prefix="/frsc", tags=["FRSC sandbox"])

SCHEMA = """
CREATE TABLE IF NOT EXISTS applications (
    application_id TEXT PRIMARY KEY,
    applicant_name TEXT NOT NULL,
    licence_class TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN
        ('PAYMENT_VERIFICATION','COMPETENCY_CHECK','BIOMETRIC_CAPTURE','PRODUCTION','READY')),
    payment_verification TEXT NOT NULL CHECK (payment_verification IN ('VERIFIED','PENDING','REJECTED')),
    payment_ref TEXT,
    payment_amount_ngn INTEGER,
    updated_at TEXT,
    notes TEXT,
    application_type TEXT NOT NULL DEFAULT 'NEW' CHECK (application_type IN ('NEW','RENEWAL')),
    licence_number TEXT UNIQUE,
    licence_status TEXT,               -- NOT_ISSUED | RENEWAL_PENDING | VALID (set by FRSC only)
    licence_expiry TEXT
);
CREATE TABLE IF NOT EXISTS payment_verification_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id TEXT NOT NULL,
    from_status TEXT NOT NULL,
    to_status TEXT NOT NULL,
    reason TEXT NOT NULL,
    actor TEXT NOT NULL,
    at TEXT NOT NULL
);
"""
FIELDS = ("application_id", "applicant_name", "licence_class", "stage", "payment_verification",
          "payment_ref", "payment_amount_ngn", "updated_at", "notes", "application_type", "licence_number",
          "licence_status", "licence_expiry")


def is_empty() -> bool:
    """True if there is nothing to serve, or the table predates the M6e renewal columns (then reseed)."""
    with connect(AGENCY) as conn:
        conn.executescript(SCHEMA)
        columns = {r[1] for r in conn.execute("PRAGMA table_info(applications)")}
        if "licence_status" not in columns:
            return True
        return conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0] == 0


def seed() -> int:
    rows = json.loads((seed_dir() / "frsc_applications.json").read_text(encoding="utf-8"))["applications"]
    with connect(AGENCY) as conn:
        conn.executescript(
            "DROP TABLE IF EXISTS applications; DROP TABLE IF EXISTS payment_verification_history;" + SCHEMA
        )
        conn.executemany(
            f"INSERT INTO applications ({', '.join(FIELDS)}) VALUES ({', '.join('?' * len(FIELDS))})",
            [tuple(r.get(f) for f in FIELDS) for r in rows],
        )
    return len(rows)


def _get(application_id: str) -> dict | None:
    with connect(AGENCY) as conn:
        row = conn.execute(
            f"SELECT {', '.join(FIELDS)} FROM applications WHERE application_id = ?", (application_id,)
        ).fetchone()
    return dict(row) if row else None


@router.get("/applications")
async def list_applications(stage: str | None = None, payment_verification: str | None = None):
    """FRSC work queue (used by Bridger's stalled-workflow monitor). Filters are exact matches."""
    if (fault := await apply_fault(AGENCY, "queue")) is not None:
        return fault
    sql, args = f"SELECT {', '.join(FIELDS)} FROM applications WHERE 1=1", []
    if stage:
        sql, args = sql + " AND stage = ?", [*args, stage]
    if payment_verification:
        sql, args = sql + " AND payment_verification = ?", [*args, payment_verification]
    with connect(AGENCY) as conn:
        rows = [dict(r) for r in conn.execute(sql + " ORDER BY updated_at", args).fetchall()]
    return envelope(AGENCY, "queue", rows)


@router.get("/licences/{licence_number}")
async def get_by_licence(licence_number: str):
    """Look up an application by its licence number (roadside verification)."""
    if (fault := await apply_fault(AGENCY, licence_number)) is not None:
        return fault
    with connect(AGENCY) as conn:
        row = conn.execute(f"SELECT {', '.join(FIELDS)} FROM applications WHERE licence_number = ?",
                           (licence_number,)).fetchone()
    if row is None:
        return not_found(AGENCY, licence_number)
    return envelope(AGENCY, licence_number, dict(row))


@router.get("/applications/{application_id}")
async def get_application(application_id: str):
    if (fault := await apply_fault(AGENCY, application_id)) is not None:
        return fault
    row = _get(application_id)
    if row is None:
        return not_found(AGENCY, application_id)
    return envelope(AGENCY, application_id, row)


class PaymentVerificationUpdate(BaseModel):
    status: Literal["VERIFIED", "PENDING", "REJECTED"]
    reason: str = Field(min_length=1, max_length=500)
    actor: str = Field(min_length=1, max_length=100)


@router.patch("/applications/{application_id}/payment-verification")
async def update_payment_verification(
    application_id: str,
    body: PaymentVerificationUpdate,
    x_bridger_service_token: str | None = Header(default=None),
):
    expected = os.getenv("SANDBOX_SERVICE_TOKEN", "")
    if not expected or not x_bridger_service_token or not hmac.compare_digest(
        x_bridger_service_token.encode(), expected.encode()
    ):
        return error(AGENCY, application_id, 403, "FORBIDDEN", "Missing or invalid service token.")
    if (fault := await apply_fault(AGENCY, application_id)) is not None:
        return fault

    current = _get(application_id)
    if current is None:
        return not_found(AGENCY, application_id)
    if not (current["payment_verification"] == "PENDING" and body.status == "VERIFIED"):
        return error(
            AGENCY, application_id, 409, "INVALID_TRANSITION",
            f"Only PENDING -> VERIFIED is allowed (current {current['payment_verification']}, "
            f"requested {body.status}).",
        )

    at = now_iso()
    with connect(AGENCY) as conn:
        cur = conn.execute(
            "UPDATE applications SET payment_verification = 'VERIFIED', updated_at = ? "
            "WHERE application_id = ? AND payment_verification = 'PENDING'",
            (at, application_id),
        )
        if cur.rowcount != 1:  # lost a race with another writer
            return error(AGENCY, application_id, 409, "INVALID_TRANSITION", "Record is no longer PENDING.")
        conn.execute(
            "INSERT INTO payment_verification_history "
            "(application_id, from_status, to_status, reason, actor, at) VALUES (?, 'PENDING', 'VERIFIED', ?, ?, ?)",
            (application_id, body.reason, body.actor, at),
        )
        # FRSC's OWN business rule (simulated): a renewal whose payment is now verified becomes VALID with a new
        # expiry. This is FRSC acting on its own record; Bridger's request only ever asks for payment VERIFIED.
        if current.get("application_type") == "RENEWAL" and current.get("licence_status") == "RENEWAL_PENDING":
            expiry = (datetime.now(timezone.utc) + timedelta(days=3 * 365)).date().isoformat()
            conn.execute("UPDATE applications SET licence_status = 'VALID', licence_expiry = ? WHERE application_id = ?",
                         (expiry, application_id))
            conn.execute(
                "INSERT INTO payment_verification_history (application_id, from_status, to_status, reason, actor, at) "
                "VALUES (?, 'RENEWAL_PENDING', 'VALID', 'FRSC renewal rule: renewal fee verified', 'frsc-system', ?)",
                (application_id, at))
    return envelope(AGENCY, application_id, _get(application_id))


@router.get("/health")
async def health():
    return _health(AGENCY)
