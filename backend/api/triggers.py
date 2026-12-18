"""Event-triggered investigations (M6e): the people who hit a problem can start Bridger's investigation.

All triggers reuse the existing agent, policy engine, cases and audit unchanged; they only decide *when* an
investigation starts and record *who/what* started it (investigations.trigger / trigger_actor / trigger_ref).

  VIO_ROADSIDE    VIO officer verifies a licence at the roadside (VIO portal). Data-minimised result card.
  CITIZEN_REPORT  public tracker "My status looks wrong". Rate-limited per client; counts toward the LLM demo cap.
  MONITOR         Ops-enabled stalled-workflow monitor (FR-03): deterministic scan of FRSC's work queue.

If an investigation for the same application is already running (or waiting for a retry), it is reused.
No fines, offences or enforcement actions exist anywhere (PRD non-goal).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend import config
from backend.agents.orchestrator import ModePlan, run_investigation, start_investigation
from backend.agents.tools import ID_PATTERN
from backend.connectors import FrscAdapter, Outcome
from backend.database import db
from backend.reconciliation import canonical
from backend.security.auth import User
from backend.security.roles import STAFF, require

log = logging.getLogger("bridger.triggers")
router = APIRouter(prefix="/api", tags=["Triggers"])

ACTIVE = ("RUNNING", "WAITING_RETRY")
LICENCE_PATTERN = re.compile(r"^KW-LIC-[A-Z0-9-]{1,20}$")

# Friendly, data-free step labels for agency/citizen views (tool names → plain words; no summaries).
STEP_LABELS = {
    "get_licence_application": "Checked the FRSC licence record",
    "get_regulatory_record": "Checked FRSC payment verification",
    "get_revenue_record": "Checked the state revenue payment",
    "verify_payment_reference": "Checked the payment reference",
    "get_inspection_status": "Checked VIO competency",
    "compare_identifiers": "Compared records across agencies",
    "get_workflow_status": "Assessed the workflow",
    "retry_sync_request": "Retried an unavailable agency",
    "create_resolution_case": "Opened or updated a case",
    "route_case_to_agency": "Routed the case to an agency",
    "apply_authorised_sandbox_reconciliation": "Policy-checked payment sync",
    "request_authorisation": "Asked an officer to decide",
    "reverify_records": "Re-verified all three agencies",
    "generate_report": "Recorded the outcome",
}


# ------------------------------------------------------------------ shared launcher

def _launch(application_id: str, kind: str, actor: str, req: dict[str, Any], state: Any,
            background: BackgroundTasks | None) -> tuple[str, bool, ModePlan | None]:
    """Reuse an active investigation for this application, else start one (AI mode; normal fallback rules)."""
    active = db.active_investigation(application_id)
    if active is not None:
        db.link_trigger_request(req["id"], active["id"], reused=True)
        db.audit(actor if actor in ("citizen", "monitor") else "officer", "INVESTIGATION_REUSED",
                 f"application:{application_id}", active["status"], investigation_id=active["id"], trigger=kind,
                 detail=f"{kind} request {req['id']} joined the investigation already in progress")
        return active["id"], True, None
    inv_id, plan = start_investigation(application_id, "llm", trigger=kind, trigger_actor=actor, trigger_ref=req["id"])
    db.link_trigger_request(req["id"], inv_id, reused=False)
    kwargs = dict(transport=getattr(state, "sandbox_transport", None), llm_client=getattr(state, "llm_client", None),
                  backoff=getattr(state, "model_backoff", (2, 4, 8)))
    if background is not None:
        background.add_task(run_investigation, inv_id, application_id, plan, **kwargs)
    return inv_id, False, plan


def _elapsed_ms(inv: dict[str, Any]) -> int | None:
    try:
        start = datetime.fromisoformat(inv["started_at"])
        end = datetime.fromisoformat(inv["finished_at"]) if inv.get("finished_at") else datetime.now(timezone.utc)
        return int((end - start).total_seconds() * 1000)
    except (TypeError, ValueError):
        return None


def _progress(inv_id: str) -> list[dict[str, Any]]:
    return [{"step": e["seq"], "label": STEP_LABELS.get(e["tool"] or "", e["tool"] or "Step"), "outcome": e["outcome"]}
            for e in db.list_events(inv_id) if e["type"] == "TOOL_RESULT"]


# ------------------------------------------------------------------ Trigger A: VIO roadside verification

class RoadsideRequest(BaseModel):
    query: str = Field(min_length=3, max_length=40, description="Licence number (KW-LIC-…) or application id")
    note: str = Field(default="", max_length=300)


@router.post("/portal/vio/verifications", status_code=202)
async def roadside_verification(body: RoadsideRequest, request: Request, background: BackgroundTasks,
                                user: User = Depends(require("VIO"))):
    query = canonical(body.query)
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        frsc = FrscAdapter(client=http, timeout_s=3)
        if LICENCE_PATTERN.match(query):
            found = await frsc.get_by_licence(query)
        elif re.fullmatch(ID_PATTERN, query):
            found = await frsc.get_application(query)
        else:
            raise HTTPException(422, detail={"error": "INVALID_QUERY", "message": "Enter a licence number (KW-LIC-…) "
                                                                                 "or an application id."})
    if found.outcome == Outcome.NOT_FOUND:
        raise HTTPException(404, detail={"error": "NOT_FOUND", "message": "No licence or application found."})
    if found.outcome != Outcome.OK:
        raise HTTPException(503, detail={"error": "FRSC_UNAVAILABLE",
                                         "message": "FRSC is temporarily unavailable. Try again shortly."})
    app_id = found.data.application_id
    req = db.create_trigger_request("VIO_ROADSIDE", app_id, user.email, query=query, note=body.note or None,
                                    user_id=user.id, agency=user.agency)
    db.audit(user.actor, "VERIFICATION_REQUESTED", f"application:{app_id}", "ACCEPTED", user_id=user.id,
             agency=user.agency, trigger="VIO_ROADSIDE", detail=f"roadside verification {req['id']} for {query}"
                                                              + (f"; note: {body.note}" if body.note else ""))
    inv_id, reused, _ = _launch(app_id, "VIO_ROADSIDE", user.email, req, request.app.state, background)
    return {"request_id": req["id"], "application_id": app_id, "investigation_id": inv_id,
            "joined_existing_investigation": reused, "status": "CHECKING"}


@router.get("/portal/vio/verifications/{req_id}")
async def roadside_result(req_id: str, request: Request, user: User = Depends(require("VIO"))):
    """Minimal result for the roadside officer. Never exposes KW-IRS payer details, references or amounts."""
    req = db.get_trigger_request(req_id)
    if req is None or req["kind"] != "VIO_ROADSIDE":
        raise HTTPException(404, "verification not found")
    inv = db.get_investigation(req["investigation_id"]) if req["investigation_id"] else None
    if inv is None:
        raise HTTPException(404, "verification not found")
    done = inv["status"] not in ACTIVE
    verdict = inv.get("verdict") or {}
    check = verdict.get("deterministic_check") or {}
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        frsc = await FrscAdapter(client=http, timeout_s=3).get_application(req["application_id"])
    licence = ({"licence_number": frsc.data.licence_number, "licence_status": frsc.data.licence_status,
                "licence_expiry": frsc.data.licence_expiry, "source": "FRSC (fresh read)"}
               if frsc.outcome == Outcome.OK else {"licence_status": "UNAVAILABLE", "source": "FRSC unavailable"})
    case = db.get_case(verdict["case_id"]) if verdict.get("case_id") else None
    return {
        "request_id": req_id, "application_id": req["application_id"], "status": inv["status"], "done": done,
        "trigger": inv["trigger"], "mode": inv["mode"],
        "progress": _progress(inv["id"]),
        "result": None if not done else {
            "renewal_payment_confirmed": verdict.get("status") in ("RESOLVED", "VERIFIED"),
            "records_agree_across_agencies": check.get("status") == "VERIFIED",
            "licence": licence,
            "case": {"id": case["id"], "status": case["status"]} if case else None,
            "time_taken_ms": _elapsed_ms(inv),
        },
    }


# ------------------------------------------------------------------ Trigger B: citizen report

CITIZEN_REASONS = {
    "PAID_SHOWS_PENDING": "I paid but it shows pending",
    "COMPETENCY_NOT_RECORDED": "Competency done but not recorded",
}
CITIZEN_LIMIT = 3
CITIZEN_WINDOW = timedelta(minutes=10)


class CitizenReport(BaseModel):
    reason: Literal["PAID_SHOWS_PENDING", "COMPETENCY_NOT_RECORDED"]


def _client_hash(request: Request) -> str:
    ip = request.client.host if request.client else "unknown"
    salt = os.getenv("SANDBOX_SERVICE_TOKEN", "bridger")  # per-deployment salt; the IP itself is never stored
    return hashlib.sha256(f"{salt}:{ip}".encode()).hexdigest()[:24]


@router.post("/citizen/applications/{application_id}/reports", status_code=202)
async def citizen_report(application_id: str, body: CitizenReport, request: Request, background: BackgroundTasks):
    """Public: 'My status looks wrong'. Starts (or joins) an investigation. 3 reports per client per 10 minutes."""
    if not re.fullmatch(ID_PATTERN, application_id):
        raise HTTPException(422, "invalid application id")
    app_id = canonical(application_id)
    client = _client_hash(request)
    since = (datetime.now(timezone.utc) - CITIZEN_WINDOW).isoformat()
    if db.recent_trigger_requests("CITIZEN_REPORT", client, since) >= CITIZEN_LIMIT:
        db.audit("citizen", "CITIZEN_REPORT_RATE_LIMITED", f"application:{app_id}", "REJECTED", trigger="CITIZEN_REPORT")
        raise HTTPException(429, detail={"error": "RATE_LIMITED",
                                         "message": "You have sent several reports recently. Please try again in a few minutes."},
                            headers={"Retry-After": "600"})
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        found = await FrscAdapter(client=http, timeout_s=3).get_application(app_id)
    if found.outcome == Outcome.NOT_FOUND:
        raise HTTPException(404, detail={"error": "NOT_FOUND", "message": "We could not find that application."})
    req = db.create_trigger_request("CITIZEN_REPORT", app_id, "citizen", reason=body.reason, client_hash=client)
    db.audit("citizen", "CITIZEN_REPORT_RECEIVED", f"application:{app_id}", "ACCEPTED", trigger="CITIZEN_REPORT",
             detail=f"report {req['id']}: {CITIZEN_REASONS[body.reason]}")
    _launch(app_id, "CITIZEN_REPORT", "citizen", req, request.app.state, background)
    return {"report_id": req["id"], "status": "CHECKING",
            "message": "Thank you. Bridger is checking your records with each agency now."}


@router.get("/citizen/reports/{report_id}")
async def citizen_report_status(report_id: str):
    """Plain-English outcome only: no evidence, amounts, references or agent internals."""
    from backend.api.citizen import _message  # same wording as the tracker
    req = db.get_trigger_request(report_id)
    if req is None or req["kind"] != "CITIZEN_REPORT" or not req["investigation_id"]:
        raise HTTPException(404, "report not found")
    inv = db.get_investigation(req["investigation_id"]) or {}
    verdict = inv.get("verdict") or {}
    if inv.get("status") == "RUNNING":
        return {"report_id": report_id, "status": "CHECKING", "message": "Bridger is still checking your records."}
    if inv.get("status") == "WAITING_RETRY":
        return {"report_id": report_id, "status": "CHECKING",
                "message": "An agency system is busy. Bridger retries automatically; this does not mean anything "
                           "is wrong with your application."}
    case = db.get_case(verdict["case_id"]) if verdict.get("case_id") else None
    return {"report_id": report_id, "status": "DONE", "message": _message(verdict.get("status"), verdict.get("blocking_agency")),
            "case": {"id": case["id"], "status": case["status"]} if case else None}


# ------------------------------------------------------------------ Trigger C: stalled-workflow monitor

MONITOR_KEY = "monitor_enabled"
MONITOR_LAST = "monitor_last_scan"
MONITOR_MAX_PER_SCAN = 3


def monitor_enabled() -> bool:
    return db.get_setting(MONITOR_KEY, "false") == "true"


def _stale_hours() -> float:
    return float(os.getenv("MONITOR_STALE_HOURS", "24"))


def _cooldown() -> timedelta:
    return timedelta(minutes=float(os.getenv("MONITOR_COOLDOWN_MIN", "30")))


async def run_monitor_scan(state: Any, now: datetime | None = None) -> dict[str, Any]:
    """Deterministic scan of FRSC's work queue. Starts (and awaits) at most 3 investigations per scan."""
    now = now or datetime.now(timezone.utc)
    transport = getattr(state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        frsc = FrscAdapter(client=http, timeout_s=3)
        queues = [await frsc.work_queue("PAYMENT_VERIFICATION", "PENDING"), await frsc.work_queue("COMPETENCY_CHECK")]
    if any(q.outcome not in (Outcome.OK, Outcome.NOT_FOUND) for q in queues):
        summary = {"at": now.isoformat(), "error": "FRSC work queue unavailable", "started": [], "skipped": {}}
        db.set_setting(MONITOR_LAST, json.dumps(summary))
        return summary
    records = [r for q in queues if q.outcome == Outcome.OK for r in q.data]
    stale_before = now - timedelta(hours=_stale_hours())
    stalled = sorted((r for r in records if r.updated_at and r.updated_at < stale_before), key=lambda r: r.updated_at)
    started: list[dict[str, str]] = []
    to_run: list[tuple[str, str, ModePlan]] = []
    skipped: dict[str, str] = {}
    for rec in stalled:
        app_id = rec.application_id
        if db.active_cases(app_id):
            skipped[app_id] = "open case"
            continue
        if db.active_investigation(app_id):
            skipped[app_id] = "investigation in progress"
            continue
        last = db.last_trigger_time("MONITOR", app_id)
        if last and datetime.fromisoformat(last) > now - _cooldown():
            skipped[app_id] = "checked recently"
            continue
        if len(started) >= MONITOR_MAX_PER_SCAN:
            skipped[app_id] = "scan limit (next scan)"
            continue
        req = db.create_trigger_request("MONITOR", app_id, "monitor",
                                        reason=f"stalled at {rec.stage} since {rec.updated_at.isoformat()}")
        db.audit("monitor", "MONITOR_TRIGGERED", f"application:{app_id}", "STARTED", trigger="MONITOR",
                 detail=f"stalled at {rec.stage} (FRSC payment {rec.payment_verification}) since {rec.updated_at.isoformat()}")
        inv_id, _, plan = _launch(app_id, "MONITOR", "monitor", req, state, None)
        started.append({"application_id": app_id, "investigation_id": inv_id})
        if plan is not None:
            to_run.append((inv_id, app_id, plan))
    # Run them one after another: bounded, and the monitor never floods the agencies.
    for inv_id, app_id, plan in to_run:
        await run_investigation(inv_id, app_id, plan, transport=transport,
                                llm_client=getattr(state, "llm_client", None),
                                backoff=getattr(state, "model_backoff", (2, 4, 8)))
    summary = {"at": now.isoformat(), "stalled": len(stalled), "started": started, "skipped": skipped}
    db.set_setting(MONITOR_LAST, json.dumps(summary))
    return summary


class MonitorSetting(BaseModel):
    enabled: bool


def _monitor_state() -> dict[str, Any]:
    last = db.get_setting(MONITOR_LAST)
    return {"enabled": monitor_enabled(), "interval_s": float(os.getenv("MONITOR_INTERVAL_S", "60")),
            "stale_hours": _stale_hours(), "max_per_scan": MONITOR_MAX_PER_SCAN,
            "last_scan": json.loads(last) if last else None}


@router.get("/monitor")
async def get_monitor(_: User = Depends(require(*STAFF))):
    return _monitor_state()


@router.post("/monitor")
async def set_monitor(body: MonitorSetting, user: User = Depends(require(*STAFF))):
    db.set_setting(MONITOR_KEY, "true" if body.enabled else "false")
    db.audit(user.actor, "MONITOR_ENABLED" if body.enabled else "MONITOR_DISABLED", "monitor", "OK",
             user_id=user.id, agency=user.agency, trigger="MONITOR")
    return _monitor_state()


@router.post("/monitor/scan")
async def scan_now(request: Request, user: User = Depends(require(*STAFF))):
    """Run one scan immediately (also used by the demo). Works whether or not auto-monitor is on."""
    db.audit(user.actor, "MONITOR_SCAN_REQUESTED", "monitor", "OK", user_id=user.id, agency=user.agency,
             trigger="MONITOR")
    return await run_monitor_scan(request.app.state)


class MonitorWorker:
    """Every MONITOR_INTERVAL_S (default 60 s), if the Ops toggle is on, run one scan."""

    def __init__(self, state: Any):
        self._state = state
        self._task: asyncio.Task | None = None

    async def _loop(self) -> None:
        while True:
            try:
                if monitor_enabled():
                    await run_monitor_scan(self._state)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("monitor scan failed")
            await asyncio.sleep(float(os.getenv("MONITOR_INTERVAL_S", "60")))

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="bridger-monitor")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
