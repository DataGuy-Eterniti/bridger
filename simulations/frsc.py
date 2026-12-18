"""FRSC sandbox (federal licence applications). Own SQLite file: sim_frsc.db.

The only write is PATCH .../payment-verification, limited to PENDING -> VERIFIED and guarded by
the X-Bridger-Service-Token header. It changes payment_verification and updated_at only and keeps
its own history table.
"""

from __future__ import annotations

import hmac
import json
import os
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
    notes TEXT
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
          "payment_ref", "payment_amount_ngn", "updated_at", "notes")


def is_empty() -> bool:
    with connect(AGENCY) as conn:
        conn.executescript(SCHEMA)
        return conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0] == 0


def seed() -> int:
    rows = json.loads((seed_dir() / "frsc_applications.json").read_text(encoding="utf-8"))["applications"]
    with connect(AGENCY) as conn:
        conn.executescript(
            "DROP TABLE IF EXISTS applications; DROP TABLE IF EXISTS payment_verification_history;" + SCHEMA
        )
        conn.executemany(
            f"INSERT INTO applications ({', '.join(FIELDS)}) VALUES ({', '.join('?' * len(FIELDS))})",
            [tuple(r[f] for f in FIELDS) for r in rows],
        )
    return len(rows)


def _get(application_id: str) -> dict | None:
    with connect(AGENCY) as conn:
        row = conn.execute(
            f"SELECT {', '.join(FIELDS)} FROM applications WHERE application_id = ?", (application_id,)
        ).fetchone()
    return dict(row) if row else None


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
    return envelope(AGENCY, application_id, _get(application_id))


@router.get("/health")
async def health():
    return _health(AGENCY)
