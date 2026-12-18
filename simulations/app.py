"""Sandbox agencies sub-app, mounted by backend.app at /sim.

Routes (relative to the mount):
  /kwirs/payments/{transaction_ref}   /kwirs/payments?application_id=
  /vio/inspections?application_id=
  /frsc/applications/{application_id}  PATCH /frsc/applications/{id}/payment-verification
  /admin/faults (GET, POST)            /admin/reset (POST)
"""

from __future__ import annotations

import os
import time
from typing import Literal

from fastapi import APIRouter, FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import common, frsc, kwirs, vio

AGENCY_MODULES = {"kwirs": kwirs, "vio": vio, "frsc": frsc}


def _seed(name: str) -> int:
    count = AGENCY_MODULES[name].seed()
    common.store_fingerprint(name)
    return count


def seed_all() -> dict[str, int]:
    """Reseed every agency DB and re-arm the per-application fault profiles."""
    seeded = {name: _seed(name) for name in AGENCY_MODULES}
    common.arm_profiles()
    return seeded


def ensure_seeded() -> dict[str, int]:
    """Startup: seed agency DBs that are empty OR whose seed file changed since they were seeded (so new synthetic
    scenarios appear without a manual reset); always (re)arm fault profiles (they live in memory)."""
    seeded = {}
    for name, module in AGENCY_MODULES.items():
        if module.is_empty() or common.stored_fingerprint(name) != common.seed_fingerprint(name):
            seeded[name] = _seed(name)
    common.arm_profiles()
    return seeded


def public_demo() -> bool:
    return os.getenv("BRIDGER_PUBLIC_DEMO", "").strip().lower() in ("1", "true", "yes")


RESET_MIN_INTERVAL_S = 10.0
_last_reset: float | None = None


def reset_rate_limit() -> None:
    global _last_reset
    _last_reset = None


def _forbidden_in_public_demo() -> JSONResponse:
    return JSONResponse({"error": "FORBIDDEN", "detail": "Fault injection is disabled on the public demo.",
                         "retrieved_at": common.now_iso()}, status_code=403)


admin = APIRouter(prefix="/admin", tags=["Sandbox admin"])


class FaultRequest(BaseModel):
    agency: Literal["kwirs", "vio", "frsc"]
    mode: Literal["none", "timeout", "http_503", "malformed", "slow"]
    count: int | None = Field(default=None, ge=1, description="Next N requests fail; null = persistent")


def _fault_body() -> dict:
    return {"faults": common.fault_state(), "profiles": common.profile_state(), "retrieved_at": common.now_iso()}


@admin.get("/faults")
async def get_faults():
    if public_demo():
        return _forbidden_in_public_demo()
    return _fault_body()


@admin.post("/faults")
async def post_fault(req: FaultRequest):
    if public_demo():
        return _forbidden_in_public_demo()
    common.set_fault(req.agency, req.mode, req.count)
    return _fault_body()


@admin.post("/reset")
async def reset():
    """Reseed all agencies, clear faults, re-arm profiles. At most once per RESET_MIN_INTERVAL_S."""
    global _last_reset
    now = time.monotonic()
    if _last_reset is not None and now - _last_reset < RESET_MIN_INTERVAL_S:
        wait = RESET_MIN_INTERVAL_S - (now - _last_reset)
        return JSONResponse({"error": "RATE_LIMITED", "detail": f"Reset allowed once per "
                             f"{RESET_MIN_INTERVAL_S:g} s; retry in {wait:.0f} s.", "retrieved_at": common.now_iso()},
                            status_code=429, headers={"Retry-After": str(max(1, round(wait)))})
    _last_reset = now
    common.clear_faults()
    seeded = seed_all()
    return {"reset": True, "seeded": seeded, **_fault_body()}


sim_app = FastAPI(
    title="Bridger sandbox agencies (SIMULATED)",
    description="Simulated KW-IRS, VIO and FRSC APIs with synthetic data. Not real agency systems.",
)
sim_app.include_router(kwirs.router)
sim_app.include_router(vio.router)
sim_app.include_router(frsc.router)
sim_app.include_router(admin)
