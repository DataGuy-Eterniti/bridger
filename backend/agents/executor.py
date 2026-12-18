"""Shared by the LLM loop and the deterministic runner: event recording and tool execution."""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from backend.database import db

from .tools import REGISTRY, ToolContext, run_tool


class Recorder:
    """Appends investigation_events with a monotonically increasing seq."""

    def __init__(self, investigation_id: str, start_seq: int | None = None):
        self.investigation_id = investigation_id
        # Resuming (after a retry) continues numbering after the events already stored.
        self.seq = db.max_seq(investigation_id) if start_seq is None else start_seq

    def __call__(self, type_: str, **fields: Any) -> int:
        self.seq += 1
        db.add_event(self.investigation_id, self.seq, type_, **fields)
        return self.seq


def _short_args(args: Any) -> str:
    text = json.dumps(args, separators=(",", ":")) if not isinstance(args, str) else args
    return text if len(text) <= 120 else text[:117] + "..."


async def call_tool(ctx: ToolContext, rec: Recorder, name: str, raw_args: Any, deadline: float) -> dict[str, Any]:
    """Validate, run, record. Never raises for tool problems: errors become tool results for the model."""
    ctx.tool_calls += 1
    db.increment_tool_calls(ctx.investigation_id)

    if isinstance(raw_args, str):
        try:
            args = json.loads(raw_args) if raw_args.strip() else {}
        except json.JSONDecodeError:
            args = None
    else:
        args = raw_args
    rec("TOOL_CALL", tool=name, args=args if isinstance(args, dict) else {"_raw": str(raw_args)[:200]},
        summary=f"{name}({_short_args(args if args is not None else raw_args)})")

    if name not in REGISTRY:
        rec("ERROR", tool=name, outcome="UNKNOWN_TOOL", summary=f"Rejected unknown tool '{name[:60]}'")
        db.audit(ctx.actor, "TOOL_REJECTED", f"tool:{name[:60]}", "REJECTED", policy_reasons=["UNKNOWN_TOOL"],
                 investigation_id=ctx.investigation_id)
        return {"error": "UNKNOWN_TOOL", "detail": f"'{name[:60]}' is not an available tool.",
                "available_tools": sorted(REGISTRY)}
    if not isinstance(args, dict):
        rec("ERROR", tool=name, outcome="INVALID_ARGS", summary=f"{name}: arguments were not a JSON object")
        return {"error": "INVALID_ARGS", "detail": "arguments must be a JSON object"}

    t0 = time.monotonic()
    try:
        remaining = max(0.5, deadline - time.monotonic())
        out = await asyncio.wait_for(run_tool(ctx, name, args), timeout=remaining)
    except asyncio.TimeoutError:
        rec("ERROR", tool=name, outcome="TIME_LIMIT", summary=f"{name} stopped: investigation time limit",
            latency_ms=round((time.monotonic() - t0) * 1000))
        return {"error": "TIME_LIMIT"}
    except Exception as exc:  # a bug in a handler must not crash the investigation
        rec("ERROR", tool=name, outcome="TOOL_ERROR", summary=f"{name} failed: {type(exc).__name__}",
            latency_ms=round((time.monotonic() - t0) * 1000))
        return {"error": "TOOL_ERROR", "detail": type(exc).__name__}
    rec("TOOL_RESULT", tool=name, outcome=out.outcome, summary=out.summary,
        latency_ms=round((time.monotonic() - t0) * 1000))
    return out.result
