"""REST routes for investigations and metrics (mounted under /api). Officer/admin only."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from backend.agents.deterministic import CONTINUATION_LABEL, LABEL
from backend.agents.orchestrator import FALLBACK, run_investigation, start_investigation
from backend.agents.tools import ID_PATTERN
from backend.database import db
from backend.reconciliation import canonical
from backend.security.auth import User
from backend.security.roles import STAFF, require

router = APIRouter(prefix="/api", tags=["Investigations"])
AI_LABEL = "AI investigation (LLM tool calling)"


class InvestigationRequest(BaseModel):
    application_id: str = Field(pattern=ID_PATTERN)
    mode: Literal["llm", "deterministic"] | None = None


def _public(inv: dict) -> dict:
    inv = dict(inv)
    inv["mode_label"] = LABEL if inv["mode"] == FALLBACK else AI_LABEL
    if (inv.get("verdict") or {}).get("resumed_by"):
        inv["continuation_label"] = CONTINUATION_LABEL
    inv["retry_jobs"] = db.list_jobs(inv["id"])
    return inv


@router.post("/investigations", status_code=202)
async def create_investigation(req: InvestigationRequest, background: BackgroundTasks, request: Request,
                               user: User = Depends(require(*STAFF))):
    application_id = canonical(req.application_id)
    inv_id, plan = start_investigation(application_id, req.mode, trigger="OPS_MANUAL", trigger_actor=user.email)
    db.audit(user.actor, "INVESTIGATION_REQUESTED", f"application:{application_id}", plan.mode, investigation_id=inv_id,
             user_id=user.id, agency=user.agency)
    state = request.app.state
    background.add_task(
        run_investigation, inv_id, application_id, plan,
        transport=getattr(state, "sandbox_transport", None),  # tests inject an ASGI transport
        llm_client=getattr(state, "llm_client", None),         # tests inject a scripted fake
        backoff=getattr(state, "model_backoff", (2, 4, 8)),
    )
    return {"id": inv_id, "application_id": application_id, "status": "RUNNING", "mode": plan.mode,
            "model": plan.model, "fallback_reason": plan.fallback_reason, "requested_by": user.email,
            "mode_label": LABEL if plan.mode == FALLBACK else AI_LABEL}


@router.get("/investigations")
async def list_investigations(application_id: str | None = None, limit: int = Query(50, ge=1, le=200),
                              _: User = Depends(require(*STAFF))):
    return {"investigations": [_public(i) for i in db.list_investigations(limit, canonical(application_id)
                                                                          if application_id else None)]}


@router.get("/investigations/{inv_id}")
async def get_investigation(inv_id: str, _: User = Depends(require(*STAFF))):
    inv = db.get_investigation(inv_id)
    if inv is None:
        raise HTTPException(404, "investigation not found")
    return _public(inv)


@router.get("/investigations/{inv_id}/events")
async def get_events(inv_id: str, after: int = Query(0, ge=0), _: User = Depends(require(*STAFF))):
    if db.get_investigation(inv_id) is None:
        raise HTTPException(404, "investigation not found")
    return {"investigation_id": inv_id, "events": db.list_events(inv_id, after)}


@router.get("/metrics")
async def get_metrics(_: User = Depends(require(*STAFF))):
    m = db.metrics()
    m["total_tokens"] = m["prompt_tokens"] + m["completion_tokens"]
    m["source"] = "counted from data/bridger.db (LLM usage guard from data/llm_usage.db)"
    return m
