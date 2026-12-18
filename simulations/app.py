"""Sandbox agencies sub-app, mounted by backend.app at /sim.

Routes (relative to the mount):
  /kwirs/payments/{transaction_ref}   /kwirs/payments?application_id=
  /vio/inspections?application_id=
  /frsc/applications/{application_id}  PATCH /frsc/applications/{id}/payment-verification
  /admin/faults (GET, POST)            /admin/reset (POST)
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, FastAPI
from pydantic import BaseModel, Field

from . import common, frsc, kwirs, vio

AGENCY_MODULES = {"kwirs": kwirs, "vio": vio, "frsc": frsc}


def seed_all() -> dict[str, int]:
    return {name: module.seed() for name, module in AGENCY_MODULES.items()}


def ensure_seeded() -> dict[str, int]:
    """Seed only the agency databases that are empty. Returns rows seeded per agency."""
    return {name: module.seed() for name, module in AGENCY_MODULES.items() if module.is_empty()}


admin = APIRouter(prefix="/admin", tags=["Sandbox admin"])


class FaultRequest(BaseModel):
    agency: Literal["kwirs", "vio", "frsc"]
    mode: Literal["none", "timeout", "http_503", "malformed", "slow"]
    count: int | None = Field(default=None, ge=1, description="Next N requests fail; null = persistent")


@admin.get("/faults")
async def get_faults():
    return {"faults": common.fault_state(), "retrieved_at": common.now_iso()}


@admin.post("/faults")
async def post_fault(req: FaultRequest):
    common.set_fault(req.agency, req.mode, req.count)
    return {"faults": common.fault_state(), "retrieved_at": common.now_iso()}


@admin.post("/reset")
async def reset():
    common.clear_faults()
    return {"reset": True, "seeded": seed_all(), "faults": common.fault_state(), "retrieved_at": common.now_iso()}


sim_app = FastAPI(
    title="Bridger sandbox agencies (SIMULATED)",
    description="Simulated KW-IRS, VIO and FRSC APIs with synthetic data. Not real agency systems.",
)
sim_app.include_router(kwirs.router)
sim_app.include_router(vio.router)
sim_app.include_router(frsc.router)
sim_app.include_router(admin)
