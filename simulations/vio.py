"""VIO sandbox (driving competency / inspections). Own SQLite file: sim_vio.db."""

from __future__ import annotations

import hmac
import json
import os
import re

from fastapi import APIRouter, Header, Query
from pydantic import BaseModel, Field

from .common import health as _health, apply_fault, connect, envelope, error, now_iso, seed_dir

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



class InspectionRecord(BaseModel):
    application_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9-]{2,39}$")
    certificate_ref: str = Field(pattern=r"^VIO-CERT-[A-Za-z0-9-]{1,30}$")
    officer: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=300)


@router.post("/inspections", status_code=201)
async def record_inspection(body: InspectionRecord, x_bridger_service_token: str | None = Header(default=None)):
    """Record a PASSED driving-competency endorsement (a VIO officer action made through the VIO portal).

    Token-guarded like the FRSC write. At most one PASSED endorsement per application (409 otherwise).
    """
    expected = os.getenv("SANDBOX_SERVICE_TOKEN", "")
    if not expected or not x_bridger_service_token or not hmac.compare_digest(
            x_bridger_service_token.encode(), expected.encode()):
        return error(AGENCY, body.application_id, 403, "FORBIDDEN", "Missing or invalid service token.")
    if (fault := await apply_fault(AGENCY, body.application_id)) is not None:
        return fault
    with connect(AGENCY) as conn:
        conn.executescript(SCHEMA)
        if conn.execute("SELECT 1 FROM inspections WHERE application_id = ? AND status = 'PASSED'",
                        (body.application_id,)).fetchone():
            return error(AGENCY, body.application_id, 409, "ALREADY_ENDORSED",
                         "A PASSED competency endorsement already exists for this application.")
        ids = [r[0] for r in conn.execute("SELECT inspection_id FROM inspections").fetchall()]
        nums = [int(m.group(1)) for i in ids if (m := re.match(r"VIO-INS-(\d+)$", i))]
        row = {"inspection_id": f"VIO-INS-{(max(nums) + 1) if nums else 1:04d}", "application_id": body.application_id,
               "type": "DRIVING_COMPETENCY", "status": "PASSED", "certificate_ref": body.certificate_ref,
               "inspected_at": now_iso()}
        conn.execute(f"INSERT INTO inspections ({', '.join(FIELDS)}) VALUES ({', '.join('?' * len(FIELDS))})",
                     tuple(row[f] for f in FIELDS))
    return envelope(AGENCY, body.application_id, [row])
