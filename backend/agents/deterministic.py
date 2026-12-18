"""DETERMINISTIC FALLBACK — not AI inference.

Same tools, fixed order, same events. The verdict comes straight from the deterministic assessment.
"""

from __future__ import annotations

from .executor import Recorder, call_tool
from .tools import ToolContext

LABEL = "DETERMINISTIC FALLBACK — not AI inference"


async def run_deterministic(ctx: ToolContext, rec: Recorder, deadline: float) -> None:
    app_id = ctx.application_id
    a = {"application_id": app_id}
    rec("DECISION", outcome="DETERMINISTIC_FALLBACK", summary=f"{LABEL}: fixed tool order")

    licence = await call_tool(ctx, rec, "get_licence_application", a, deadline)
    await call_tool(ctx, rec, "get_regulatory_record", a, deadline)
    await call_tool(ctx, rec, "get_revenue_record", a, deadline)
    if ref := licence.get("payment_ref"):
        await call_tool(ctx, rec, "verify_payment_reference", {"transaction_ref": ref}, deadline)
    await call_tool(ctx, rec, "get_inspection_status", a, deadline)
    await call_tool(ctx, rec, "compare_identifiers", a, deadline)
    await call_tool(ctx, rec, "get_workflow_status", a, deadline)

    assessment = ctx.assessment
    if assessment is None:  # the workflow tool itself failed
        rec("ERROR", outcome="NO_ASSESSMENT", summary="Deterministic assessment unavailable")
        return
    if assessment.case_category:
        owner = assessment.blocking_agency if assessment.blocking_agency != "NONE" else "BRIDGER_OPS"
        await call_tool(ctx, rec, "create_resolution_case", {
            "application_id": app_id, "category": assessment.case_category, "assigned_agency": owner,
            "summary": assessment.recommended_action[:300], "evidence_refs": ctx.evidence[:10],
        }, deadline)
    await call_tool(ctx, rec, "generate_report", {
        "status": assessment.status, "blocking_agency": assessment.blocking_agency,
        "recommended_action": assessment.recommended_action[:300], "evidence_refs": ctx.evidence[:12],
        "summary": f"{LABEL}. {app_id}: {assessment.status}"
                   + (f" ({assessment.conflict_type})" if assessment.conflict_type else "") + ".",
    }, deadline)
