"""Investigation orchestrator: OpenRouter tool-calling loop with a labelled deterministic fallback.

Mode is planned before the run (plan_mode). An LLM run switches to DETERMINISTIC FALLBACK mid-run on
401/402/403, or when every allowed model is unavailable. Limits: <=10 model turns, <=15 tool calls,
60 s wall clock, max_tokens 800 per turn. Only one-line summaries are stored, never model reasoning.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from typing import Any

import httpx

from backend import config
from backend.connectors import FrscAdapter, KwirsAdapter, VioAdapter
from backend.database import db

from .deterministic import CONTINUATION_LABEL, LABEL, run_deterministic
from .executor import Recorder, call_tool
from .llm import ModelAccessError, ModelCaller, ModelUnavailable, make_client
from .prompts import SYSTEM_PROMPT, user_task
from .tools import ToolContext, openai_tools

log = logging.getLogger("bridger.agent")

LLM = "LLM"
FALLBACK = "DETERMINISTIC_FALLBACK"


@dataclass(frozen=True)
class Limits:
    max_turns: int = 10
    max_tool_calls: int = 15
    wall_clock_s: float = 60.0
    max_tokens: int = 800


@dataclass(frozen=True)
class ModePlan:
    requested_mode: str
    mode: str
    llm_attempted: bool
    model: str | None
    fallback_reason: str | None
    reason_detail: str


def plan_mode(requested: str | None) -> ModePlan:
    """Decide LLM vs labelled deterministic fallback before the run starts."""
    req = (requested or config.agent_mode()).lower()

    def fallback(reason: str, detail: str) -> ModePlan:
        return ModePlan(req, FALLBACK, False, None, reason, detail)

    if req == "deterministic":
        if requested is None:
            return fallback("CONFIGURED_DETERMINISTIC", "BRIDGER_AGENT_MODE=deterministic")
        return fallback("REQUESTED_DETERMINISTIC", "deterministic mode requested")
    if not config.api_key():
        return fallback("MODEL_ACCESS_DENIED", "OPENROUTER_API_KEY missing")
    models = [m for m in (config.primary_model(), config.fallback_model()) if m in config.ALLOWED_MODELS]
    if not models:
        return fallback("MODEL_NOT_ALLOWED", "configured models are not in the allowed list")
    if db.total_tokens() >= config.token_budget():
        return fallback("MODEL_BUDGET_REACHED", f"token budget {config.token_budget()} reached")
    if db.count_llm_investigations() >= config.demo_max_llm_investigations():
        return fallback("DEMO_LIMIT_REACHED",
                        f"DEMO_MAX_LLM_INVESTIGATIONS={config.demo_max_llm_investigations()} reached")
    return ModePlan(req, LLM, True, models[0], None, "")


def start_investigation(application_id: str, requested: str | None, *, trigger: str = "OPS_MANUAL",
                        trigger_actor: str | None = None, trigger_ref: str | None = None) -> tuple[str, ModePlan]:
    plan = plan_mode(requested)
    inv_id = db.create_investigation(application_id, plan.requested_mode, plan.mode, plan.llm_attempted,
                                     plan.model, plan.fallback_reason, trigger=trigger, trigger_actor=trigger_actor,
                                     trigger_ref=trigger_ref)
    return inv_id, plan


def _context(inv_id: str, application_id: str, http: httpx.AsyncClient, actor: str) -> ToolContext:
    kw = dict(client=http)
    return ToolContext(inv_id, application_id, KwirsAdapter(**kw), VioAdapter(**kw), FrscAdapter(**kw), actor=actor)


def _final_status(inv_id: str, ctx: ToolContext | None) -> str:
    if db.active_jobs(inv_id):
        return "WAITING_RETRY"
    return "COMPLETED" if ctx is not None and ctx.verdict else "INCOMPLETE"


async def _llm_safeguards(ctx: ToolContext, rec: Recorder, deadline: float) -> None:
    """System safeguards after the model finishes. Deterministic, labelled, audited."""
    if ctx.reconciliation_applied and not ctx.reverified:
        ctx.actor = "system"
        rec("DECISION", outcome="SAFEGUARD_REVERIFY",
            summary="System safeguard: mandatory reverification after the sandbox write (model did not call it)")
        await call_tool(ctx, rec, "reverify_records", {"application_id": ctx.application_id}, deadline)
        if ctx.verdict is not None and ctx.assessment is not None:
            ctx.verdict.update(reverified=True, deterministic_check=ctx.assessment.model_dump(),
                               bridger_tracked_stage=ctx.tracked_stage)
    verdict_status = (ctx.verdict or {}).get("status")
    if ctx.unavailable and not ctx.retry_jobs and verdict_status in (None, "UNKNOWN"):
        ctx.actor = "system"
        for agency in sorted(ctx.unavailable):
            rec("DECISION", outcome="SAFEGUARD_RETRY",
                summary=f"System safeguard: {agency} was unavailable and no retry was queued; queuing one")
            await call_tool(ctx, rec, "retry_sync_request",
                            {"agency": agency, "application_id": ctx.application_id}, deadline)
        if ctx.verdict is not None:
            ctx.verdict["retry_jobs"] = list(ctx.retry_jobs)


async def run_investigation(inv_id: str, application_id: str, plan: ModePlan, *,
                            transport: httpx.AsyncBaseTransport | None = None, llm_client: Any = None,
                            backoff: tuple[float, ...] = (2, 4, 8), limits: Limits = Limits()) -> None:
    """Run to completion (or WAITING_RETRY) and persist the result. Never raises."""
    started = time.monotonic()
    deadline = started + limits.wall_clock_s
    rec = Recorder(inv_id, start_seq=0)
    mode = plan.mode
    ctx: ToolContext | None = None
    inv_row = db.get_investigation(inv_id) or {}
    db.audit("system", "INVESTIGATION_STARTED", f"application:{application_id}", plan.mode,
             investigation_id=inv_id, trigger=inv_row.get("trigger"),
             detail=f"trigger {inv_row.get('trigger')} by {inv_row.get('trigger_actor') or 'unknown'}; "
                    f"{plan.model or plan.fallback_reason}")
    try:
        async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
            ctx = _context(inv_id, application_id, http, "agent" if plan.mode == LLM else "system")
            if plan.mode == LLM:
                rec("DECISION", outcome="LLM", model=plan.model,
                    summary=f"LLM investigation with {plan.model} (fallback {config.fallback_model()})")
                switched = await _run_llm(ctx, rec, plan, llm_client, backoff, limits, deadline)
                if switched is not None:
                    mode = FALLBACK
                    db.update_investigation(inv_id, mode=FALLBACK, fallback_reason=switched)
                    db.audit("system", "MODE_SWITCHED", f"investigation:{inv_id}", FALLBACK, investigation_id=inv_id,
                             policy_reasons=[switched])
                    ctx.verdict = None
                    await run_deterministic(ctx, rec, deadline)
                else:
                    await _llm_safeguards(ctx, rec, deadline)
            else:
                rec("DECISION", outcome=plan.fallback_reason, summary=f"{LABEL} ({plan.reason_detail})")
                await run_deterministic(ctx, rec, deadline)
        status = _final_status(inv_id, ctx)
    except Exception as exc:  # recorded, never propagated into the server
        log.exception("investigation %s failed", inv_id)
        rec("ERROR", outcome="INTERNAL_ERROR", summary=f"Investigation failed: {type(exc).__name__}")
        status = "FAILED"
    verdict = ctx.verdict if ctx else None
    if verdict is not None:
        verdict = {**verdict, "mode": mode,
                   "label": LABEL if mode == FALLBACK else "AI investigation (LLM tool calling)"}
    db.update_investigation(inv_id, status=status, verdict=verdict, finished_at=db.now_iso(),
                            duration_ms=round((time.monotonic() - started) * 1000))
    db.audit("system", "INVESTIGATION_FINISHED", f"investigation:{inv_id}", status, investigation_id=inv_id,
             detail=(verdict or {}).get("status"))


async def resume_investigation(inv_id: str, *, transport: httpx.AsyncBaseTransport | None = None,
                               limits: Limits = Limits()) -> None:
    """Called by the recovery worker after a successful retry: labelled deterministic continuation."""
    inv = db.get_investigation(inv_id)
    if inv is None:
        return
    started = time.monotonic()
    rec = Recorder(inv_id)
    db.update_investigation(inv_id, status="RUNNING")
    ctx: ToolContext | None = None
    try:
        async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
            ctx = _context(inv_id, inv["application_id"], http, "system")
            ctx.retry_jobs = [j["id"] for j in db.list_jobs(inv_id)]
            await run_deterministic(ctx, rec, started + limits.wall_clock_s, label=CONTINUATION_LABEL)
        status = _final_status(inv_id, ctx)
    except Exception as exc:
        log.exception("resume of %s failed", inv_id)
        rec("ERROR", outcome="INTERNAL_ERROR", summary=f"Resume failed: {type(exc).__name__}")
        status = "FAILED"
    verdict = None
    if ctx is not None and ctx.verdict is not None:
        verdict = {**ctx.verdict, "mode": inv["mode"], "label": CONTINUATION_LABEL,
                   "resumed_by": "DETERMINISTIC_CONTINUATION", "initial_verdict": inv.get("verdict")}
    fields: dict[str, Any] = {"status": status, "finished_at": db.now_iso()}
    if verdict is not None:
        fields["verdict"] = verdict
    db.update_investigation(inv_id, **fields)
    db.audit("system", "INVESTIGATION_RESUMED", f"investigation:{inv_id}", status, investigation_id=inv_id,
             detail=(verdict or {}).get("status"))


async def _run_llm(ctx: ToolContext, rec: Recorder, plan: ModePlan, llm_client: Any,
                   backoff: tuple[float, ...], limits: Limits, deadline: float) -> str | None:
    """Run the tool-calling loop. Returns a fallback reason if the run must switch to deterministic."""
    def on_error(model: str, error: str, attempt: int) -> None:
        rec("ERROR", outcome="MODEL_ERROR", model=model, summary=f"{model} attempt {attempt}: {error}")

    try:
        client = llm_client if llm_client is not None else make_client()
        caller = ModelCaller(client, [config.primary_model(), config.fallback_model()], backoff=backoff,
                             on_error=on_error)
    except ModelUnavailable as exc:
        rec("DECISION", outcome=exc.code, summary=f"Switching to {LABEL}: {exc.detail}")
        return exc.code

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_task(ctx.application_id)},
    ]
    tools = openai_tools()
    nudged = False
    stop_reason = "TURN_LIMIT"

    for _turn in range(limits.max_turns):
        if time.monotonic() >= deadline:
            stop_reason = "TIME_LIMIT"
            break
        try:
            response, model, latency_ms = await caller.complete(
                deadline, messages=messages, tools=tools, tool_choice="auto", max_tokens=limits.max_tokens,
                extra_body={"usage": {"include": True}},
            )
        except (ModelAccessError, ModelUnavailable) as exc:
            if exc.code == "TIME_LIMIT":
                stop_reason = "TIME_LIMIT"
                break
            rec("DECISION", outcome=exc.code, summary=f"Switching this run to {LABEL}: {exc.detail}")
            return exc.code

        usage = response.usage
        pt = getattr(usage, "prompt_tokens", 0) or 0
        ct = getattr(usage, "completion_tokens", 0) or 0
        cost = (getattr(usage, "model_extra", None) or {}).get("cost") if usage else None
        db.add_usage(ctx.investigation_id, pt, ct, float(cost) if isinstance(cost, (int, float)) else None)
        if model != plan.model:
            db.update_investigation(ctx.investigation_id, model=model)

        message = response.choices[0].message
        calls = list(message.tool_calls or [])
        names = [c.function.name for c in calls]
        rec("MODEL_TURN", model=model, outcome="TOOL_CALLS" if calls else "TEXT", latency_ms=latency_ms,
            prompt_tokens=pt, completion_tokens=ct,
            summary=f"Requested {', '.join(n[:40] for n in names)}" if calls else "Replied without a tool call")

        if not calls:
            if nudged:
                stop_reason = "NO_VERDICT"
                break
            nudged = True
            messages.append({"role": "assistant", "content": message.content or ""})
            messages.append({"role": "user", "content": "Finish now by calling generate_report with your verdict."})
            continue

        messages.append({
            "role": "assistant", "content": message.content or None,
            "tool_calls": [{"id": c.id, "type": "function",
                            "function": {"name": c.function.name, "arguments": c.function.arguments or "{}"}}
                           for c in calls],
        })
        limit_hit = False
        for c in calls:
            if ctx.tool_calls >= limits.max_tool_calls:
                if not limit_hit:
                    rec("ERROR", outcome="TOOL_CALL_LIMIT", summary=f"Tool call limit {limits.max_tool_calls} reached")
                limit_hit = True
                result: dict[str, Any] = {"error": "TOOL_CALL_LIMIT"}
            else:
                result = await call_tool(ctx, rec, c.function.name, c.function.arguments, deadline)
            messages.append({"role": "tool", "tool_call_id": c.id, "name": c.function.name,
                             "content": json.dumps(result, default=str)})
        if ctx.verdict is not None:
            return None
        if limit_hit:
            stop_reason = "TOOL_CALL_LIMIT"
            break

    rec("ERROR", outcome=stop_reason, summary=f"LLM run stopped without a verdict: {stop_reason}")
    return None


REVERIFY_LABEL = "RE-VERIFICATION after agency officer action — deterministic, not AI inference"


async def reverify_after_agency_action(application_id: str, *, trigger: str, user_label: str,
                                       transport: httpx.AsyncBaseTransport | None = None) -> dict[str, Any]:
    """Fresh reads of all three agencies after an officer recorded something on their own system.

    Closes cases only through reverify_records (same rule as everywhere: fresh evidence first). Cases closed this
    way are attributed to the officer action (resolved_by="officer"), not counted as autonomous resolutions.
    """
    inv_id = db.create_investigation(application_id, "deterministic", FALLBACK, False, None,
                                     "REVERIFY_AFTER_AGENCY_ACTION", trigger="AGENCY_ACTION", trigger_actor=user_label)
    started = time.monotonic()
    rec = Recorder(inv_id, start_seq=0)
    rec("DECISION", outcome="REVERIFY_AFTER_AGENCY_ACTION", summary=f"{REVERIFY_LABEL}: {trigger} by {user_label}")
    ctx: ToolContext | None = None
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        ctx = _context(inv_id, application_id, http, "system")
        ctx.resolved_by = "officer"
        deadline = started + 60
        await call_tool(ctx, rec, "reverify_records", {"application_id": application_id}, deadline)
        a = ctx.assessment
        status = "RESOLVED" if ctx.cases_resolved and a is not None and a.status == "VERIFIED" else (
            a.status if a else "UNKNOWN")
        await call_tool(ctx, rec, "generate_report", {
            "status": status,
            "blocking_agency": "NONE" if status in ("RESOLVED", "VERIFIED") else (a.blocking_agency if a else "NONE"),
            "recommended_action": (f"Resolved after {trigger}; next step FRSC biometric capture." if status == "RESOLVED"
                                   else (a.recommended_action if a else "Re-run later."))[:300],
            "evidence_refs": ctx.evidence[:12],
            "summary": f"{REVERIFY_LABEL}. {application_id}: {status}.",
        }, deadline)
    verdict = {**(ctx.verdict or {}), "mode": FALLBACK, "label": REVERIFY_LABEL, "trigger": trigger}
    db.update_investigation(inv_id, status="COMPLETED", verdict=verdict, finished_at=db.now_iso(),
                            duration_ms=round((time.monotonic() - started) * 1000))
    return {"investigation_id": inv_id, "verdict": verdict, "cases_resolved": list(ctx.cases_resolved)}
