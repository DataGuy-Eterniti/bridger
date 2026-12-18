"""Agency portals (KW-IRS, VIO, FRSC). Every query is scoped server-side to the signed-in user's agency.

An agency officer sees only: cases assigned to their agency, Bridger's automation against their own system
(reads, policy-guarded writes, retries, cases routed to them) and approvals on their own cases. Officer actions
are written to the append-only audit log with the user's id and agency.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from backend import config
from backend.agents.orchestrator import reverify_after_agency_action
from backend.agents.tools import ID_PATTERN
from backend.connectors import FrscAdapter, KwirsAdapter, Outcome, VioAdapter
from backend.database import db
from backend.reconciliation import canonical
from backend.security.auth import AGENCY_NAMES, User
from backend.security.roles import AGENCY_PORTALS, reject, require

from .evidence import agency_record

router = APIRouter(prefix="/api/portal", tags=["Agency portals"])
portal_user = require(*AGENCY_PORTALS)

# Bridger tools that touch each agency's own system.
AGENCY_TOOLS = {
    "FRSC": ("get_licence_application", "get_regulatory_record", "compare_identifiers", "get_workflow_status",
             "apply_authorised_sandbox_reconciliation", "reverify_records"),
    "KWIRS": ("get_revenue_record", "verify_payment_reference", "compare_identifiers", "get_workflow_status",
              "reverify_records"),
    "VIO": ("get_inspection_status", "get_workflow_status", "reverify_records"),
}
ADAPTERS = {"FRSC": FrscAdapter, "KWIRS": KwirsAdapter, "VIO": VioAdapter}


def _activity_sql(agency: str) -> tuple[str, list]:
    tools = AGENCY_TOOLS[agency]
    where = (f"(e.type = 'TOOL_RESULT' AND e.tool IN ({','.join('?' * len(tools))})) "
             "OR (e.tool = 'retry_sync_request' AND e.type = 'TOOL_RESULT' AND e.summary LIKE ?) "
             "OR (e.tool IN ('route_case_to_agency', 'create_resolution_case') AND e.type = 'TOOL_RESULT' "
             "AND (e.summary LIKE ? OR e.summary LIKE ?))")
    return where, [*tools, f"% {agency} %", f"%-> {agency}%", f"%to {agency} %"]


def _scoped_case(case_id: str, user: User, request: Request) -> dict:
    case = db.get_case(case_id, with_history=True)
    if case is None:
        raise HTTPException(404, "case not found")
    if case["assigned_agency"] != user.agency:
        raise reject(request, user, f"case {case_id} is not assigned to {user.agency}")
    return case


@router.get("/summary")
async def summary(request: Request, user: User = Depends(portal_user)):
    cases = [c for c in db.list_cases() if c["assigned_agency"] == user.agency]
    by_status: dict[str, int] = {}
    for c in cases:
        by_status[c["status"]] = by_status.get(c["status"], 0) + 1
    case_ids = {c["id"] for c in cases}
    approvals = [a for a in db.list_authorisations("PENDING") if a["case_id"] in case_ids]
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    where, args = _activity_sql(user.agency)
    with db.connect() as conn:
        reads = conn.execute(f"SELECT COUNT(*) FROM investigation_events e WHERE ({where}) AND e.created_at >= ?",
                             (*args, today)).fetchone()[0]
        writes = conn.execute("SELECT COUNT(*) FROM audit_events WHERE action = 'SANDBOX_WRITE' AND outcome = 'OK' "
                              "AND resource LIKE ? AND created_at >= ?", (f"{user.agency}:%", today)).fetchone()[0]
        retries = conn.execute("SELECT COALESCE(SUM(attempts), 0) FROM retry_jobs WHERE agency = ? AND created_at >= ?",
                               (user.agency, today)).fetchone()[0]
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        health = await ADAPTERS[user.agency](client=http, timeout_s=3).health()
    return {
        "agency": user.agency, "agency_name": AGENCY_NAMES[user.agency],
        "cases": {"open": sum(by_status.get(s, 0) for s in ("OPEN", "AUTO_RESOLVING")),
                  "escalated": by_status.get("ESCALATED", 0), "resolved": by_status.get("RESOLVED", 0),
                  "total": len(cases)},
        "approvals_waiting": len(approvals),
        "sandbox_health": {"status": "UP" if health.outcome == Outcome.OK else "UNAVAILABLE",
                           "latency_ms": health.latency_ms},
        "automation_today": {"bridger_actions_on_your_system": reads, "policy_guarded_writes": writes,
                             "automatic_retries": retries},
    }


@router.get("/activity")
async def activity(after: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=500),
                   user: User = Depends(portal_user)):
    where, args = _activity_sql(user.agency)
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT e.id, e.investigation_id, i.application_id, i.trigger, e.type, e.tool, e.outcome, e.summary, "
            "e.latency_ms, e.created_at FROM investigation_events e JOIN investigations i ON i.id = e.investigation_id "
            f"WHERE e.id > ? AND ({where}) ORDER BY e.id LIMIT ?", (after, *args, limit)).fetchall()
    return {"agency": user.agency, "events": [dict(r) for r in rows]}


@router.get("/cases")
async def cases(user: User = Depends(portal_user)):
    return {"agency": user.agency, "cases": [c for c in db.list_cases() if c["assigned_agency"] == user.agency]}


@router.get("/cases/{case_id}")
async def case_detail(case_id: str, request: Request, user: User = Depends(portal_user)):
    case = _scoped_case(case_id, user, request)
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        own = await agency_record(user.agency, case["application_id"], http)
    return {**case, "your_system_record": own}


class Ack(BaseModel):
    note: str = Field(default="", max_length=300)


@router.post("/cases/{case_id}/acknowledge")
async def acknowledge(case_id: str, body: Ack, request: Request, user: User = Depends(portal_user)):
    case = _scoped_case(case_id, user, request)
    db.update_case(case_id, actor=user.label, note=f"Acknowledged by {user.name} ({user.agency})"
                   + (f": {body.note}" if body.note else ""))
    db.audit(user.actor, "CASE_ACKNOWLEDGED", f"case:{case_id}", case["status"], user_id=user.id,
             agency=user.agency, detail=body.note or None)
    return {"case_id": case_id, "acknowledged_by": user.public()}


class ApprovalDecision(BaseModel):
    decision: str = Field(pattern=r"^(approve|deny)$")
    note: str = Field(default="", max_length=300)


@router.get("/approvals")
async def approvals(user: User = Depends(portal_user)):
    case_ids = {c["id"] for c in db.list_cases() if c["assigned_agency"] == user.agency}
    return {"approvals": [a for a in db.list_authorisations() if a["case_id"] in case_ids]}


@router.post("/approvals/{auth_id}")
async def decide(auth_id: str, body: ApprovalDecision, request: Request, user: User = Depends(portal_user)):
    auth_row = db.get_authorisation(auth_id)
    if auth_row is None:
        raise HTTPException(404, "authorisation not found")
    case = db.get_case(auth_row["case_id"]) if auth_row["case_id"] else None
    if case is None or case["assigned_agency"] != user.agency:
        raise reject(request, user, f"authorisation {auth_id} does not belong to {user.agency}")
    approve = body.decision == "approve"
    decided = db.decide_authorisation(auth_id, approve, user.label, body.note)
    if decided is None:
        raise HTTPException(409, f"authorisation already {auth_row['status']}")
    db.audit(user.actor, "AUTHORISATION_APPROVED" if approve else "AUTHORISATION_DENIED", f"authorisation:{auth_id}",
             decided["status"], investigation_id=auth_row["investigation_id"], detail=body.note or None,
             user_id=user.id, agency=user.agency)
    db.update_case(case["id"], actor=user.label,
                   note=f"{user.agency} officer {decided['status'].lower()} {auth_row['action']}: {body.note}")
    return {**decided, "effect": "Decision recorded. Agency records change only on the agency's own system."}


class Endorsement(BaseModel):
    application_id: str = Field(pattern=ID_PATTERN)
    certificate_ref: str = Field(pattern=r"^VIO-CERT-[A-Za-z0-9-]{1,30}$")
    note: str = Field(default="", max_length=300)


@router.post("/vio/endorsements", status_code=201)
async def record_endorsement(body: Endorsement, request: Request, user: User = Depends(require("VIO"))):
    """VIO officer records a PASSED competency endorsement on VIO's own (sandbox) system, then Bridger re-verifies."""
    app_id = canonical(body.application_id)
    if not re.fullmatch(r"^[A-Z0-9][A-Z0-9-]{2,39}$", app_id):
        raise HTTPException(422, "invalid application id")
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        result = await VioAdapter(client=http).record_endorsement(app_id, body.certificate_ref.upper(), user.label,
                                                                  body.note, config.service_token())
    db.audit(user.actor, "VIO_ENDORSEMENT_RECORDED", f"VIO:{app_id}:inspection", result.outcome.value,
             user_id=user.id, agency=user.agency,
             detail=f"PASSED {body.certificate_ref.upper()} ({result.error or 'recorded'})" + (
                 f"; note: {body.note}" if body.note else ""))
    if result.outcome != Outcome.OK:
        status = 409 if result.error and "409" in result.error else 502
        raise HTTPException(status, detail={"error": "ENDORSEMENT_NOT_RECORDED", "agency_response": result.error
                                            or result.outcome.value})
    reverification = await reverify_after_agency_action(app_id, trigger="VIO endorsement recorded",
                                                        user_label=user.label, transport=transport)
    return {"application_id": app_id, "inspection": result.data[0].model_dump(mode="json"),
            "reverification": reverification}
