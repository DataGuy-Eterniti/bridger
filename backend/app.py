"""Bridger main app: ONE process on $PORT.

  /api   Bridger core (health now; agent, cases, audit in later milestones)
  /sim   sandbox agencies (simulations.sim_app), each with its own SQLite file
  /      built React frontend (added in M6)

Run:  python -m uvicorn backend.app:app --port 8000     or     python -m backend.app
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI

from backend import config
from simulations.app import ensure_seeded, sim_app

log = logging.getLogger("bridger")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # The sandbox seeds itself; Bridger code never opens the sandbox DB files.
    seeded = ensure_seeded()
    if seeded:
        log.info("Sandbox auto-seeded: %s", seeded)
    yield


api = APIRouter(prefix="/api", tags=["Bridger"])


@api.get("/health")
async def health():
    return {"status": "ok", "service": "bridger", "sandbox_url": config.sandbox_url()}


app = FastAPI(title="Bridger", version="0.2.0", lifespan=lifespan)
app.include_router(api)
app.mount("/sim", sim_app)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port())
