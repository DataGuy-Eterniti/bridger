"""Citizen view: minimal progress only. No evidence, amounts, references, names or agency notes."""

from __future__ import annotations

import re

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request

from backend import config
from backend.agents.tools import ID_PATTERN
from backend.connectors import FrscAdapter, Outcome
from backend.database import db
from backend.reconciliation import canonical
from backend.security.roles import require
from backend.workflows import licence

router = APIRouter(prefix="/api/citizen", tags=["Citizen"])

AGENCY_NAMES = {"KWIRS": "State revenue service (KW-IRS)", "VIO": "Vehicle Inspection Office (VIO)",
                "FRSC": "Federal Road Safety Corps (FRSC)", "BRIDGER_OPS": "Bridger operations team"}


def _message(status: str | None, agency: str | None) -> str:
    who = AGENCY_NAMES.get(agency or "", "the responsible agency")
    return {
        "RESOLVED": "Your payment has been confirmed across agencies. Your next step is biometric capture at FRSC.",
        "VERIFIED": "Your payment and competency checks agree across agencies. No action is needed from you.",
        "PENDING_SYNC": "Your payment was received. We are confirming it with FRSC.",
        "CONFLICT": f"Agency records for your payment do not match. Your case has been sent to {who} for review. "
                    "Please do not pay again.",
        "BLOCKED": f"A required step is not yet recorded by {who}. Your case has been sent to them.",
        "UNKNOWN": f"{who} is temporarily unavailable. Bridger retries automatically; this does not mean "
                   "anything is wrong with your application.",
    }.get(status or "", "No issue has been investigated for this application yet.")


@router.get("/applications/{application_id}")
async def citizen_application(application_id: str, request: Request,
                              _: str = Depends(require("citizen", "officer", "admin"))):
    if not re.fullmatch(ID_PATTERN, application_id):
        raise HTTPException(422, "invalid application id")
    app_id = canonical(application_id)
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        frsc = await FrscAdapter(client=http, timeout_s=3).get_application(app_id)
    inv = db.latest_investigation(app_id)
    if frsc.outcome == Outcome.NOT_FOUND and inv is None:
        raise HTTPException(404, "application not found")

    verdict = (inv or {}).get("verdict") or {}
    status = verdict.get("status")
    agency = verdict.get("blocking_agency")
    if inv and inv["status"] in ("RUNNING", "WAITING_RETRY"):
        status, agency = ("UNKNOWN", agency) if inv["status"] == "WAITING_RETRY" else (None, None)
    tracked = db.get_tracked_stage(app_id)
    stage = licence.citizen_stage(tracked["tracked_stage"] if tracked else None,
                                  frsc.data.stage if frsc.outcome == Outcome.OK else None)
    cases = db.list_cases(application_id=app_id)
    active = [c for c in cases if c["status"] in db.ACTIVE_CASE_STATUSES]
    case = (active or cases or [None])[0]
    return {
        "application_id": app_id,
        "stage": stage if frsc.outcome != Outcome.UNAVAILABLE or tracked else "Temporarily unavailable",
        "blocking_step": AGENCY_NAMES.get(agency or "") if status not in ("RESOLVED", "VERIFIED") else None,
        "case": {"id": case["id"], "status": case["status"]} if case else None,
        "message": _message(status, agency),
        "simulated": True,
    }
