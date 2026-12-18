"""Persistent retry queue (SQLite table retry_jobs) and the background worker.

- One job per (investigation, agency, method, path) while PENDING/RUNNING (unique index).
- Backoff RETRY_BACKOFF_S (default 2/4/8 s): first attempt after 2 s, then 4 s, then 8 s; max 3 attempts.
- Success (agency answers OK or NOT_FOUND) -> events appended, investigation resumed by the labelled
  deterministic continuation (only when it has no other active jobs).
- Max attempts -> TECHNICAL_EXCEPTION case (ESCALATED to the agency); record state UNAVAILABLE, never invalid.
- Restart-safe: jobs live in the DB; RUNNING jobs are requeued on startup and due jobs are picked up.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx

from backend import config
from backend.agents.executor import Recorder
from backend.connectors import AgencyResult, FrscAdapter, KwirsAdapter, Outcome, VioAdapter
from backend.database import db

log = logging.getLogger("bridger.recovery")


async def _attempt(job: dict[str, Any], http: httpx.AsyncClient) -> AgencyResult:
    app_id = job["application_id"]
    if job["agency"] == "FRSC":
        return await FrscAdapter(client=http).get_application(app_id)
    if job["agency"] == "KWIRS":
        return await KwirsAdapter(client=http).get_payments_for_application(app_id)
    return await VioAdapter(client=http).get_inspections(app_id)


async def process_due_jobs(now: float | None = None,
                           transport: httpx.AsyncBaseTransport | None = None) -> list[str]:
    """Run every due job once. Returns the ids processed. Safe to call concurrently (jobs are claimed)."""
    jobs = db.claim_due_jobs(time.time() if now is None else now)
    if not jobs:
        return []
    async with httpx.AsyncClient(transport=transport, timeout=config.DEFAULT_CONNECTOR_TIMEOUT_S) as http:
        for job in jobs:
            try:
                await _process(job, http, transport)
            except Exception:  # never kill the worker; leave the job retryable
                log.exception("retry job %s failed unexpectedly", job["id"])
                db.finish_job(job["id"], succeeded=False, attempts=job["attempts"], error="internal error",
                              next_attempt_at=time.time() + config.retry_backoff()[-1])
    return [j["id"] for j in jobs]


async def _process(job: dict[str, Any], http: httpx.AsyncClient,
                   transport: httpx.AsyncBaseTransport | None) -> None:
    inv_id, agency = job["investigation_id"], job["agency"]
    attempt = job["attempts"] + 1
    result = await _attempt(job, http)
    answered = result.outcome in (Outcome.OK, Outcome.NOT_FOUND)
    rec = Recorder(inv_id)
    rec("TOOL_RESULT", tool="retry_sync_request", outcome="RETRY_OK" if answered else "RETRY_FAILED",
        latency_ms=result.latency_ms,
        summary=f"Automatic retry {attempt}/{job['max_attempts']} {agency} {job['method']} {job['path']}: "
                f"{result.outcome.value}" + (f" ({result.error})" if result.error and not answered else ""))
    db.audit("system", "RETRY_ATTEMPT", f"job:{job['id']}", result.outcome.value, investigation_id=inv_id,
             detail=f"attempt {attempt}/{job['max_attempts']} {agency} {job['method']} {job['path']}")

    if answered:
        db.finish_job(job["id"], succeeded=True, attempts=attempt)
        db.audit("system", "RETRY_SUCCEEDED", f"job:{job['id']}", "OK", investigation_id=inv_id)
        if not db.active_jobs(inv_id):
            from backend.agents.orchestrator import resume_investigation  # avoid import cycle
            await resume_investigation(inv_id, transport=transport)
        return

    backoff = config.retry_backoff()
    if attempt < job["max_attempts"]:
        delay = backoff[min(attempt, len(backoff) - 1)]
        db.finish_job(job["id"], succeeded=False, attempts=attempt, error=result.error or result.outcome.value,
                      next_attempt_at=time.time() + delay)
        rec("DECISION", outcome="RETRY_SCHEDULED", summary=f"Next {agency} retry in {delay:g} s")
        return

    db.finish_job(job["id"], succeeded=False, attempts=attempt, error=result.error or result.outcome.value)
    _escalate_technical(job, rec, result)


def _escalate_technical(job: dict[str, Any], rec: Recorder, result: AgencyResult) -> None:
    inv_id, agency, app_id = job["investigation_id"], job["agency"], job["application_id"]
    rec("ERROR", outcome="RETRY_EXHAUSTED",
        summary=f"{agency} still {result.outcome.value} after {job['max_attempts']} automatic retries")
    case, reused = db.create_or_reuse_case(
        app_id, "TECHNICAL_EXCEPTION", agency,
        f"{agency} unavailable after {job['max_attempts']} automatic retries ({result.error or result.outcome.value}). "
        f"Record state UNAVAILABLE: status unknown, not invalid.",
        [f"JOB:{job['id']}"], inv_id, actor="system", status="ESCALATED")
    db.audit("system", "RETRY_EXHAUSTED", f"job:{job['id']}", "FAILED", investigation_id=inv_id,
             detail=f"{agency} {job['method']} {job['path']}")
    db.audit("system", "CASE_REUSED" if reused else "CASE_CREATED", f"case:{case['id']}", case["status"],
             investigation_id=inv_id, detail=f"TECHNICAL_EXCEPTION -> {agency}")
    rec("DECISION", outcome="TECHNICAL_EXCEPTION",
        summary=f"Technical exception case {case['id']} escalated to {agency}; record state UNAVAILABLE "
                f"(unknown, never invalid)")

    inv = db.get_investigation(inv_id) or {}
    previous = inv.get("verdict") or {}
    verdict = {
        **previous,
        "status": "UNKNOWN", "blocking_agency": agency, "record_state": "UNAVAILABLE",
        "recommended_action": f"{agency} unavailable after automatic retries; technical exception case "
                              f"{case['id']} escalated to {agency}. Re-run once the agency recovers.",
        "case_id": case["id"],
        "summary": f"{agency} stayed unavailable after {job['max_attempts']} automatic retries; technical "
                   f"exception case {case['id']} escalated to {agency}. Status UNKNOWN, not invalid.",
        "initial_verdict": previous.get("initial_verdict") or {k: previous.get(k) for k in ("status", "summary")},
        "technical_exception": {"job_id": job["id"], "attempts": job["max_attempts"], "agency": agency,
                                "last_error": result.error or result.outcome.value},
    }
    if not db.active_jobs(inv_id):
        db.update_investigation(inv_id, verdict=verdict, status="COMPLETED", finished_at=db.now_iso())
    else:
        db.update_investigation(inv_id, verdict=verdict)


def recover_on_startup() -> int:
    """Jobs left RUNNING by a dead process go back to PENDING; the worker picks up anything due."""
    return db.requeue_running_jobs()


class RetryWorker:
    """Polls the queue every RETRY_POLL_S (default 1 s) inside the FastAPI lifespan."""

    def __init__(self, transport_getter=lambda: None):
        self._transport_getter = transport_getter
        self._task: asyncio.Task | None = None

    async def _loop(self) -> None:
        while True:
            try:
                await process_due_jobs(transport=self._transport_getter())
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("retry worker iteration failed")
            await asyncio.sleep(config.retry_poll_s())

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="bridger-retry-worker")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
