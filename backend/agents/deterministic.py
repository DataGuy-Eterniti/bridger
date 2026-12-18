"""DETERMINISTIC FALLBACK — not AI inference.

Same tools, fixed order, same events. The verdict comes straight from the deterministic assessment.
Also used (relabelled) as the continuation after the recovery worker's retry succeeds.

Flow: read FRSC (outage -> queue retry, report UNKNOWN) -> read all agencies -> exact comparison ->
assessment -> PENDING_SYNC: case, policy-checked sync, mandatory reverification -> RESOLVED;
conflict / missing endorsement: case, route to the owning agency, request officer authorisation where a
human decision is needed. Never fabricates evidence, never issues a licence.
"""

from __future__ import annotations

from typing import Any

from .executor import Recorder, call_tool
from .tools import ToolContext

LABEL = "DETERMINISTIC FALLBACK — not AI inference"
CONTINUATION_LABEL = "DETERMINISTIC CONTINUATION after automatic retry — not AI inference"
_UNREACHABLE = ("UNAVAILABLE", "MALFORMED")
_AUTH_ACTION = {"AMOUNT_MISMATCH": "AMOUNT_CORRECTION", "DUPLICATE_REFERENCE": "DUPLICATE_REVIEW",
                "APPLICATION_MISMATCH": "IDENTITY_REVIEW", "IDENTITY_CONFLICT": "IDENTITY_REVIEW"}


async def _queue_retry_and_report(ctx: ToolContext, rec: Recorder, agency: str, deadline: float,
                                  label: str) -> None:
    app_id = ctx.application_id
    await call_tool(ctx, rec, "retry_sync_request", {"agency": agency, "application_id": app_id}, deadline)
    await call_tool(ctx, rec, "generate_report", {
        "status": "UNKNOWN", "blocking_agency": agency,
        "recommended_action": f"{agency} unavailable: automatic retry queued (backoff 2/4/8 s, max 3). "
                              f"Status is UNKNOWN, not invalid.",
        "evidence_refs": ctx.evidence[:12], "summary": f"{label}. {app_id}: {agency} unavailable, retry queued.",
    }, deadline)


async def run_deterministic(ctx: ToolContext, rec: Recorder, deadline: float, label: str = LABEL) -> None:
    app_id = ctx.application_id
    a = {"application_id": app_id}
    ctx.actor = "system"
    rec("DECISION", outcome="DETERMINISTIC_FALLBACK" if label == LABEL else "DETERMINISTIC_CONTINUATION",
        summary=f"{label}: fixed tool order")

    licence = await call_tool(ctx, rec, "get_licence_application", a, deadline)
    if licence.get("outcome") in _UNREACHABLE:
        await _queue_retry_and_report(ctx, rec, "FRSC", deadline, label)
        return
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
    if assessment.status == "UNKNOWN" and assessment.case_category == "TECHNICAL_EXCEPTION":
        await _queue_retry_and_report(ctx, rec, assessment.blocking_agency, deadline, label)
        return

    status = assessment.status
    if assessment.status == "PENDING_SYNC":
        await _open_case(ctx, rec, assessment.case_category, "FRSC", assessment.recommended_action, deadline)
        applied = await call_tool(ctx, rec, "apply_authorised_sandbox_reconciliation",
                                  {**a, "justification": "deterministic flow: assessment PENDING_SYNC"}, deadline)
        if applied.get("write") == "APPLIED":
            await call_tool(ctx, rec, "reverify_records", a, deadline)
            if ctx.assessment is not None and ctx.assessment.status == "VERIFIED":
                status = "RESOLVED"
    elif assessment.case_category:
        owner = assessment.blocking_agency if assessment.blocking_agency != "NONE" else "BRIDGER_OPS"
        case_id = await _open_case(ctx, rec, assessment.case_category, owner, assessment.recommended_action,
                                   deadline)
        if case_id:
            await call_tool(ctx, rec, "route_case_to_agency",
                            {"case_id": case_id, "agency": owner, "note": assessment.recommended_action[:300]},
                            deadline)
            if action := _AUTH_ACTION.get(assessment.case_category):
                await call_tool(ctx, rec, "request_authorisation",
                                {"case_id": case_id, "action": action,
                                 "reason": f"{assessment.case_category}: no automatic fix is permitted"}, deadline)

    final = ctx.assessment or assessment
    await call_tool(ctx, rec, "generate_report", {
        "status": status,
        "blocking_agency": "NONE" if status == "RESOLVED" else final.blocking_agency,
        "recommended_action": ("Resolved: FRSC payment verification synced under policy and reverified. Next step "
                               "is FRSC biometric capture." if status == "RESOLVED"
                               else final.recommended_action)[:300],
        "evidence_refs": ctx.evidence[:12],
        "summary": f"{label}. {app_id}: {status}"
                   + (f" ({assessment.conflict_type})" if assessment.conflict_type else "") + ".",
    }, deadline)


async def _open_case(ctx: ToolContext, rec: Recorder, category: str | None, agency: str, summary: str,
                     deadline: float) -> str | None:
    if not category:
        return None
    result: dict[str, Any] = await call_tool(ctx, rec, "create_resolution_case", {
        "application_id": ctx.application_id, "category": category, "assigned_agency": agency,
        "summary": summary[:300], "evidence_refs": ctx.evidence[:10],
    }, deadline)
    return result.get("case_id")
