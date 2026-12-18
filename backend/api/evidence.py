"""Compact, normalised agency records for officer views (fresh reads through Bridger's connectors)."""

from __future__ import annotations

from typing import Any

import httpx

from backend.agents.tools import untrusted
from backend.connectors import AgencyResult, FrscAdapter, KwirsAdapter, Outcome, VioAdapter


def describe(result: AgencyResult, fields: list[dict[str, Any]]) -> dict[str, Any]:
    return {"agency": result.agency, "outcome": result.outcome.value, "record_ref": result.record_ref,
            "error": result.error, "fields": fields}


def frsc_fields(result: AgencyResult) -> list[dict[str, Any]]:
    if result.outcome != Outcome.OK:
        return []
    a = result.data
    return [{"application_id": a.application_id, "stage": a.stage, "payment_verification": a.payment_verification,
             "payment_ref": a.payment_ref,
             "payment_amount_ngn": str(a.payment_amount_ngn) if a.payment_amount_ngn is not None else None,
             "updated_at": a.updated_at.isoformat() if a.updated_at else None, "notes": untrusted(a.notes)}]


def kwirs_fields(result: AgencyResult) -> list[dict[str, Any]]:
    if result.outcome != Outcome.OK:
        return []
    return [{"transaction_ref": p.transaction_ref, "application_id": p.application_id, "amount_ngn": str(p.amount_ngn),
             "status": p.status, "paid_at": p.paid_at.isoformat() if p.paid_at else None} for p in result.data or []]


def vio_fields(result: AgencyResult) -> list[dict[str, Any]]:
    if result.outcome != Outcome.OK:
        return []
    return [{"inspection_id": i.inspection_id, "status": i.status, "certificate_ref": i.certificate_ref,
             "inspected_at": i.inspected_at.isoformat() if i.inspected_at else None} for i in result.data or []]


async def agency_record(agency: str, application_id: str, http: httpx.AsyncClient) -> dict[str, Any]:
    """One agency's own record for an application (used by that agency's portal)."""
    if agency == "FRSC":
        r = await FrscAdapter(client=http).get_application(application_id)
        return describe(r, frsc_fields(r))
    if agency == "KWIRS":
        r = await KwirsAdapter(client=http).get_payments_for_application(application_id)
        return describe(r, kwirs_fields(r))
    r = await VioAdapter(client=http).get_inspections(application_id)
    return describe(r, vio_fields(r))
