"""Bridger main app: ONE process on $PORT.

  /api   Bridger core: investigations (agent), cases, audit, authorisations, citizen view, metrics
  /sim   sandbox agencies (simulations.sim_app), each with its own SQLite file
  /      built React frontend (added in M6)

Run:  python -m uvicorn backend.app:app --port 8000     or     python -m backend.app
"""

from __future__ import annotations

import logging
import os
import secrets
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI

from backend import config
from backend.api.citizen import router as citizen_router
from backend.api.investigations import router as investigations_router
from backend.api.officer import router as officer_router
from backend.database import db
from backend.recovery.queue import RetryWorker, recover_on_startup
from simulations.app import ensure_seeded, sim_app

log = logging.getLogger("bridger")


def ensure_service_token() -> bool:
    """If SANDBOX_SERVICE_TOKEN is not configured, generate a random per-process token.

    Bridger and the sandbox run in one process, so both sides read the same value. It is never logged or
    written to disk. Returns True if a token was generated.
    """
    if (os.getenv("SANDBOX_SERVICE_TOKEN") or "").strip():
        return False
    os.environ["SANDBOX_SERVICE_TOKEN"] = secrets.token_urlsafe(32)
    return True


@asynccontextmanager
async def lifespan(app_: FastAPI):
    if ensure_service_token():
        log.warning("SANDBOX_SERVICE_TOKEN not set: generated an ephemeral per-process token")
    # The sandbox seeds itself; Bridger code never opens the sandbox DB files.
    seeded = ensure_seeded()
    if seeded:
        log.info("Sandbox auto-seeded: %s", seeded)
    interrupted = db.mark_interrupted()  # runs from a previous process can never finish
    if interrupted:
        log.warning("Marked %d unfinished investigation(s) INTERRUPTED", interrupted)
    requeued = recover_on_startup()  # persistent retry jobs survive restarts
    if requeued:
        log.warning("Requeued %d retry job(s) left RUNNING", requeued)
    worker = RetryWorker(lambda: getattr(app_.state, "sandbox_transport", None))
    worker.start()
    try:
        yield
    finally:
        await worker.stop()


api = APIRouter(prefix="/api", tags=["Bridger"])


@api.get("/health")
async def health():
    return {"status": "ok", "service": "bridger", "sandbox_url": config.sandbox_url()}


app = FastAPI(title="Bridger", version="0.5.0", lifespan=lifespan)
app.include_router(api)
app.include_router(investigations_router)
app.include_router(officer_router)
app.include_router(citizen_router)
app.mount("/sim", sim_app)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port())
