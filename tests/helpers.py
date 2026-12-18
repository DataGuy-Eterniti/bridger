"""Shared helpers for M5/M7 tests."""

from __future__ import annotations

import time

from backend.agents.orchestrator import Limits, run_investigation, start_investigation
from backend.database import db
from backend.recovery.queue import process_due_jobs


async def run(app_id: str, fake=None, requested: str | None = None, limits: Limits = Limits()):
    from backend.app import app
    inv_id, plan = start_investigation(app_id, requested)
    await run_investigation(inv_id, app_id, plan, transport=app.state.sandbox_transport, llm_client=fake,
                            backoff=(0, 0, 0), limits=limits)
    return db.get_investigation(inv_id), db.list_events(inv_id)


async def drain_retries(rounds: int = 5) -> None:
    """Run the recovery worker's job processing as if time had passed (no sleeping)."""
    from backend.app import app
    for i in range(rounds):
        await process_due_jobs(now=time.time() + 100 * (i + 1), transport=app.state.sandbox_transport)


async def frsc_record(http, app_id: str) -> dict:
    r = await http.get(f"/sim/frsc/applications/{app_id}")
    return r.json().get("data") or {}
