"""One adapter per agency. All reach the sandbox over HTTP at SANDBOX_URL."""

from __future__ import annotations

from typing import Any

from .base import BaseAdapter, path_segment
from .models import AgencyResult, FrscApplication, KwirsPayment, VioInspection


def _list_of(model):
    def parse(data: Any):
        if not isinstance(data, list):
            raise TypeError("expected a list")
        return [model.model_validate(item) for item in data]
    return parse


def _one_of(model):
    def parse(data: Any):
        if not isinstance(data, dict):
            raise TypeError("expected an object")
        return model.model_validate(data)
    return parse


class KwirsAdapter(BaseAdapter):
    agency = "KWIRS"
    prefix = "kwirs"

    async def get_payment(self, transaction_ref: str) -> AgencyResult:
        """All KW-IRS rows for a reference (more than one means the reference is reused)."""
        return await self._fetch(f"/payments/{path_segment(transaction_ref)}", None, _list_of(KwirsPayment))

    async def get_payments_for_application(self, application_id: str) -> AgencyResult:
        return await self._fetch("/payments", {"application_id": application_id}, _list_of(KwirsPayment))


class VioAdapter(BaseAdapter):
    agency = "VIO"
    prefix = "vio"

    async def get_inspections(self, application_id: str) -> AgencyResult:
        return await self._fetch("/inspections", {"application_id": application_id}, _list_of(VioInspection))

    async def record_endorsement(self, application_id: str, certificate_ref: str, officer: str, note: str,
                                 token: str) -> AgencyResult:
        """VIO officer action via the VIO portal: record a PASSED competency endorsement in the VIO sandbox."""
        return await self._fetch(
            "/inspections", None, _list_of(VioInspection), method="POST",
            json={"application_id": application_id, "certificate_ref": certificate_ref, "officer": officer[:120],
                  "note": note[:300]},
            headers={"X-Bridger-Service-Token": token}, reject_statuses=(403, 409, 422),
        )


class FrscAdapter(BaseAdapter):
    agency = "FRSC"
    prefix = "frsc"

    async def get_application(self, application_id: str) -> AgencyResult:
        return await self._fetch(f"/applications/{path_segment(application_id)}", None, _one_of(FrscApplication))

    async def get_by_licence(self, licence_number: str) -> AgencyResult:
        return await self._fetch(f"/licences/{path_segment(licence_number)}", None, _one_of(FrscApplication))

    async def work_queue(self, stage: str | None = None, payment_verification: str | None = None) -> AgencyResult:
        params = {k: v for k, v in {"stage": stage, "payment_verification": payment_verification}.items() if v}
        return await self._fetch("/applications", params or None, _list_of(FrscApplication))

    async def update_payment_verification(self, application_id: str, reason: str, actor: str,
                                          token: str) -> AgencyResult:
        """The ONLY write Bridger can make: PENDING -> VERIFIED. Callers must have a policy ALLOW first."""
        return await self._fetch(
            f"/applications/{path_segment(application_id)}/payment-verification", None, _one_of(FrscApplication),
            method="PATCH", json={"status": "VERIFIED", "reason": reason[:500], "actor": actor[:100]},
            headers={"X-Bridger-Service-Token": token}, reject_statuses=(403, 409),
        )
