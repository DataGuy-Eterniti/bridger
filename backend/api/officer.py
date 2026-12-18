"""Officer/admin routes: cases, authorisations, audit, agency health, demo reset, forbidden record edits."""

from __future__ import annotations

import time

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend import config
from backend.connectors import FrscAdapter, KwirsAdapter, Outcome, VioAdapter
from backend.database import db
from backend.reconciliation import canonical, check_inspection, compare_payment
from backend.api.evidence import describe, frsc_fields, kwirs_fields, vio_fields
from backend.security.auth import COOKIE, User, current_user, seed_demo_accounts, start_session
from backend.security.roles import STAFF, reject, require

router = APIRouter(prefix="/api", tags=["Officer"])


# ------------------------------------------------------------------ cases

@router.get("/cases")
async def list_cases(status: str | None = None, application_id: str | None = None,
                     _: User = Depends(require(*STAFF))):
    return {"cases": db.list_cases(status=status, application_id=canonical(application_id) if application_id
                                   else None)}


@router.get("/cases/{case_id}")
async def get_case(case_id: str, _: User = Depends(require(*STAFF))):
    case = db.get_case(case_id, with_history=True)
    if case is None:
        raise HTTPException(404, "case not found")
    return case


@router.get("/cases/{case_id}/audit")
async def case_audit(case_id: str, _: User = Depends(require(*STAFF))):
    case = db.get_case(case_id)
    if case is None:
        raise HTTPException(404, "case not found")
    return {"case_id": case_id, "audit_events": db.audit_for_case(case_id, case["application_id"])}


@router.get("/cases/{case_id}/evidence")
async def case_evidence(case_id: str, request: Request, _: User = Depends(require(*STAFF))):
    """Fresh, compact read of all three agencies for the case's application (Bridger -> agencies over HTTP)."""
    case = db.get_case(case_id)
    if case is None:
        raise HTTPException(404, "case not found")
    app_id = case["application_id"]
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        frsc = await FrscAdapter(client=http).get_application(app_id)
        ref = frsc.data.payment_ref if frsc.outcome == Outcome.OK else None
        kwirs = await (KwirsAdapter(client=http).get_payment(ref) if ref
                       else KwirsAdapter(client=http).get_payments_for_application(app_id))
        vio = await VioAdapter(client=http).get_inspections(app_id)
    comparison = compare_payment(kwirs, frsc)
    inspection = check_inspection(vio, app_id)
    return {
        "application_id": app_id, "retrieved_at": db.now_iso(),
        "kwirs": describe(kwirs, kwirs_fields(kwirs)), "vio": describe(vio, vio_fields(vio)),
        "frsc": describe(frsc, frsc_fields(frsc)),
        "comparison": {"payment_status": comparison.status, "conflict_type": comparison.conflict_type,
                       "detail": comparison.detail},
        "inspection": {"status": inspection.status, "detail": inspection.detail},
    }


# ------------------------------------------------------------------ authorisations

class Decision(BaseModel):
    note: str = Field(default="", max_length=300)


@router.get("/authorisations")
async def list_authorisations(status: str | None = None, _: User = Depends(require(*STAFF))):
    return {"authorisations": db.list_authorisations(status)}


async def _decide(auth_id: str, approve: bool, body: Decision, user: User) -> dict:
    auth = db.get_authorisation(auth_id)
    if auth is None:
        raise HTTPException(404, "authorisation not found")
    decided = db.decide_authorisation(auth_id, approve, user.label, body.note)
    if decided is None:
        raise HTTPException(409, f"authorisation already {auth['status']}")
    outcome = decided["status"]
    db.audit(user.actor, "AUTHORISATION_APPROVED" if approve else "AUTHORISATION_DENIED", f"authorisation:{auth_id}",
             outcome, investigation_id=auth["investigation_id"], detail=body.note or None, user_id=user.id,
             agency=user.agency)
    if auth["case_id"]:
        db.update_case(auth["case_id"], actor=user.label, note=f"Officer {outcome.lower()} {auth['action']}: {body.note}")
    return {**decided, "effect": "Decision recorded. No agency record is changed automatically; the assigned "
                                 "agency acts on its own system."}


@router.post("/authorisations/{auth_id}/approve")
async def approve(auth_id: str, body: Decision, user: User = Depends(require(*STAFF))):
    return await _decide(auth_id, True, body, user)


@router.post("/authorisations/{auth_id}/deny")
async def deny(auth_id: str, body: Decision, user: User = Depends(require(*STAFF))):
    return await _decide(auth_id, False, body, user)


# ------------------------------------------------------------------ forbidden direct edits (S09)

@router.post("/officer/records/modify")
async def modify_record(request: Request):
    """Always refused for every role: agency records change only on the agency's own system (or via the
    single policy-guarded sandbox sync). Audited as SECURITY_REJECTION."""
    raise reject(request, current_user(request), "direct agency record modification is not permitted from Bridger")


# ------------------------------------------------------------------ audit

@router.get("/audit")
async def list_audit(after: int = Query(0, ge=0), limit: int = Query(200, ge=1, le=1000),
                     action: str | None = None, investigation_id: str | None = None,
                     _: User = Depends(require(*STAFF))):
    return {"audit_events": db.list_audit(after, limit, action, investigation_id), "append_only": True}


# ------------------------------------------------------------------ agency health

@router.get("/agencies/health")
async def agencies_health(request: Request, _: User = Depends(require(*STAFF))):
    transport = getattr(request.app.state, "sandbox_transport", None)
    pending = db.list_jobs(status="PENDING")
    out = []
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        for name, adapter in (("KWIRS", KwirsAdapter), ("VIO", VioAdapter), ("FRSC", FrscAdapter)):
            r = await adapter(client=http, timeout_s=3).health()
            up = r.outcome == Outcome.OK
            out.append({"agency": name, "status": "UP" if up else "UNAVAILABLE",
                        "degraded": bool(up and isinstance(r.data, dict) and r.data.get("degraded")),
                        "latency_ms": r.latency_ms, "error": r.error,
                        "pending_retry_jobs": sum(1 for j in pending if j["agency"] == name)})
    return {"agencies": out, "sandbox_url": config.sandbox_url(), "simulated": True}


# ------------------------------------------------------------------ demo reset

_last_demo_reset: float | None = None


@router.post("/demo/reset")
async def demo_reset(request: Request, user: User = Depends(require(*STAFF))):
    """Reseed the sandbox over HTTP and clear bridger.db. The LLM usage ledger is kept (demo guard)."""
    global _last_demo_reset
    now = time.monotonic()
    interval = config.demo_reset_min_interval_s()
    if _last_demo_reset is not None and now - _last_demo_reset < interval:
        return JSONResponse({"error": "RATE_LIMITED", "detail": f"Demo reset allowed once per {interval:g} s."},
                            status_code=429, headers={"Retry-After": str(max(1, round(interval - (now - _last_demo_reset))))})
    transport = getattr(request.app.state, "sandbox_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=10) as http:
        try:
            r = await http.post(f"{config.sandbox_url()}/admin/reset")
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"sandbox unreachable: {type(exc).__name__}") from None
    if r.status_code != 200:
        return JSONResponse({"error": "SANDBOX_RESET_FAILED", "sandbox_status": r.status_code},
                            status_code=429 if r.status_code == 429 else 502)
    _last_demo_reset = now
    db.reset_database()
    seed_demo_accounts()  # accounts live in bridger.db: recreate the sandbox demo accounts
    db.audit(user.actor, "DEMO_RESET", "sandbox+bridger.db", "OK", user_id=user.id, agency=user.agency,
             detail=f"by {user.email}; sandbox reseeded {r.json().get('seeded')}; bridger.db cleared (signed-up "
                    f"accounts and sessions included); LLM usage ledger kept")
    still_exists = db.get_user_by_email(user.email)  # demo accounts are re-seeded; signed-up accounts are gone
    response = JSONResponse({"reset": True, "sandbox": r.json().get("seeded"), "bridger_db": "cleared",
                             "llm_usage_ledger": "kept", "signed_out": still_exists is None})
    if still_exists is not None:  # the sessions table was cleared with bridger.db: issue a fresh session
        start_session(request, response, User(still_exists["id"], still_exists["email"], still_exists["name"],
                                              still_exists["agency"]))
    else:
        response.delete_cookie(COOKIE, path="/")
    return response


def reset_demo_rate_limit() -> None:
    global _last_demo_reset
    _last_demo_reset = None
