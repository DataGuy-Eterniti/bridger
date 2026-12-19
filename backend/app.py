"""Bridger main app: ONE process on $PORT.

  /api   Bridger core: investigations (agent), cases, audit, authorisations, citizen view, metrics
  /sim   sandbox agencies (simulations.sim_app), each with its own SQLite file
  /      built React frontend (frontend/dist), SPA fallback to index.html

Run:  python -m uvicorn backend.app:app --port 8000     or     python -m backend.app
"""

from __future__ import annotations

import logging
import os
import secrets
from contextlib import asynccontextmanager

from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.responses import FileResponse

from backend import config
from backend.api.auth import router as auth_router
from backend.api.citizen import router as citizen_router
from backend.api.investigations import router as investigations_router
from backend.api.officer import router as officer_router
from backend.api.portal import router as portal_router
from backend.api.public import router as public_router
from backend.api.triggers import MonitorWorker
from backend.api.triggers import router as triggers_router
from backend.database import db
from backend.recovery.queue import RetryWorker, recover_on_startup
from backend.security.auth import seed_demo_accounts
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
    if seed_demo_accounts(sync_passwords=True):  # DEMO_ACCOUNT_PASSWORD optional (random if unset)
        log.info("Seeded sandbox demo accounts (synthetic data)")
    requeued = recover_on_startup()  # persistent retry jobs survive restarts
    if requeued:
        log.warning("Requeued %d retry job(s) left RUNNING", requeued)
    worker = RetryWorker(lambda: getattr(app_.state, "sandbox_transport", None))
    worker.start()
    monitor = MonitorWorker(app_.state)  # runs only while the Ops "Auto-monitor" toggle is on
    monitor.start()
    try:
        yield
    finally:
        await monitor.stop()
        await worker.stop()


api = APIRouter(prefix="/api", tags=["Bridger"])


@api.get("/health")
async def health():
    return {"status": "ok", "service": "bridger", "sandbox_url": config.sandbox_url()}


app = FastAPI(title="Bridger", version="0.5.0", lifespan=lifespan)
app.include_router(api)
app.include_router(investigations_router)
app.include_router(officer_router)
app.include_router(triggers_router)  # before citizen_router: /api/citizen/reports/... must not be shadowed
app.include_router(citizen_router)
app.include_router(auth_router)
app.include_router(portal_router)
app.include_router(public_router)
app.mount("/sim", sim_app)


# ------------------------------------------------------------------ built React frontend at /

def frontend_dist() -> Path:
    return Path(os.getenv("BRIDGER_FRONTEND_DIST") or config.REPO_ROOT / "frontend" / "dist").resolve()


@app.get("/{full_path:path}", include_in_schema=False)
async def spa(full_path: str):
    """Serve frontend/dist: real files as-is, any other non-/api, non-/sim path -> index.html (SPA routing)."""
    if full_path == "api" or full_path.startswith(("api/", "sim/")) or full_path == "sim":
        raise HTTPException(404, "not found")
    dist = frontend_dist()
    index = dist / "index.html"
    if not index.is_file():
        raise HTTPException(404, "Frontend not built. Run: cd frontend; npm install; npm run build")
    candidate = (dist / full_path).resolve()
    if full_path and candidate.is_file() and candidate.is_relative_to(dist):
        return FileResponse(candidate)
    return FileResponse(index, headers={"Cache-Control": "no-cache"})


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port())
