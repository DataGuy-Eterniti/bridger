"""Public, read-only aggregate numbers for the landing page. Counts only: no IDs, evidence, tokens or costs."""

from __future__ import annotations

import httpx
from fastapi import APIRouter, Request

from backend.connectors import FrscAdapter, KwirsAdapter, Outcome, VioAdapter
from backend.database import db

router = APIRouter(prefix="/api/public", tags=["Public"])


@router.get("/stats")
async def stats(request: Request):
    m = db.metrics()
    transport = getattr(request.app.state, "sandbox_transport", None)
    agencies = []
    async with httpx.AsyncClient(transport=transport, timeout=3) as http:
        for name, adapter in (("KWIRS", KwirsAdapter), ("VIO", VioAdapter), ("FRSC", FrscAdapter)):
            r = await adapter(client=http, timeout_s=2).health()
            agencies.append({"agency": name, "status": "UP" if r.outcome == Outcome.OK else "UNAVAILABLE"})
    by_mode = m["investigations_by_mode"]
    return {
        "investigations": m["investigations_total"],
        "ai_investigations": by_mode.get("LLM", 0),
        "deterministic_investigations": by_mode.get("DETERMINISTIC_FALLBACK", 0),
        "autonomous_resolutions": m["autonomous_resolutions"],
        "cases_resolved": m["cases_resolved"],
        "cases_escalated": m["cases_escalated"],
        "policy_allow": m["policy_allow"],
        "policy_deny": m["policy_deny"],
        "retry_attempts": m["retry_attempts"],
        "security_rejections": m["security_rejections"],
        "agencies": agencies,
        "simulated": True,
        "source": "counted from Bridger's database; sandbox data only",
    }
