"""Pure reconciliation functions over AgencyResult values.

compare_payment(kwirs, frsc)        -> CONFIRMED | PENDING_SYNC | CONFLICT(type, fields) | UNKNOWN
detect_duplicate_payment_ref(rows)  -> flags for references linked to more than one application
check_inspection(vio, application)  -> CONFIRMED | MISSING | PENDING | UNKNOWN

Matching is exact after canonicalisation (trim + upper-case) of references and application ids.
Amounts are compared as exact Decimals. Missing or unavailable evidence never yields CONFIRMED or
PENDING_SYNC. Identities are never merged: a mismatch is reported, not resolved.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from typing import Literal

from pydantic import BaseModel, ConfigDict

from backend.connectors.models import AgencyResult, FrscApplication, KwirsPayment, Outcome, VioInspection

PaymentStatus = Literal["CONFIRMED", "PENDING_SYNC", "CONFLICT", "UNKNOWN"]
ConflictType = Literal[
    "MISSING_RECORD", "REFERENCE_MISMATCH", "APPLICATION_MISMATCH",
    "AMOUNT_MISMATCH", "STATUS_MISMATCH", "DUPLICATE_REFERENCE",
]
InspectionStatus = Literal["CONFIRMED", "MISSING", "PENDING", "UNKNOWN"]

_FROZEN = ConfigDict(frozen=True)


def canonical(value: str | None) -> str:
    return (value or "").strip().upper()


class PaymentComparison(BaseModel):
    model_config = _FROZEN
    status: PaymentStatus
    conflict_type: ConflictType | None = None
    fields: tuple[str, ...] = ()
    detail: str
    unavailable_agency: Literal["KWIRS", "FRSC"] | None = None  # set when UNKNOWN because a source failed


class DuplicateFlag(BaseModel):
    model_config = _FROZEN
    transaction_ref: str
    application_ids: tuple[str, ...]
    record_count: int


class InspectionCheck(BaseModel):
    model_config = _FROZEN
    status: InspectionStatus
    detail: str
    certificate_ref: str | None = None


def _unknown(detail: str, agency: str | None = None) -> PaymentComparison:
    return PaymentComparison(status="UNKNOWN", detail=detail, unavailable_agency=agency)


def _conflict(kind: ConflictType, fields: Iterable[str], detail: str) -> PaymentComparison:
    return PaymentComparison(status="CONFLICT", conflict_type=kind, fields=tuple(fields), detail=detail)


def compare_payment(kwirs: AgencyResult, frsc: AgencyResult) -> PaymentComparison:
    """Compare KW-IRS (authoritative for payment) against FRSC's view of one application."""
    for result in (kwirs, frsc):
        if result.outcome in (Outcome.UNAVAILABLE, Outcome.MALFORMED):
            return _unknown(f"{result.agency} {result.outcome.value}: {result.error or 'no detail'}", result.agency)

    if frsc.outcome == Outcome.NOT_FOUND or not isinstance(frsc.data, FrscApplication):
        return _conflict("MISSING_RECORD", ["frsc.application"], "FRSC has no record of this application.")
    app: FrscApplication = frsc.data
    app_id = canonical(app.application_id)
    ref = canonical(app.payment_ref)
    if not ref:
        return _conflict("MISSING_RECORD", ["frsc.payment_ref"], "FRSC application has no payment reference.")

    payments: list[KwirsPayment] = list(kwirs.data or []) if kwirs.outcome == Outcome.OK else []
    if not payments:
        return _conflict("MISSING_RECORD", ["kwirs.payment"], f"KW-IRS has no payment for {ref} / {app_id}.")

    same_ref = [p for p in payments if canonical(p.transaction_ref) == ref]
    if not same_ref:
        if any(canonical(p.application_id) == app_id for p in payments):
            return _conflict("REFERENCE_MISMATCH", ["transaction_ref"],
                             f"KW-IRS payments for {app_id} do not include FRSC's reference {ref}.")
        return _conflict("MISSING_RECORD", ["kwirs.payment"], f"KW-IRS has no payment with reference {ref}.")

    linked_apps = {canonical(p.application_id) for p in same_ref}
    if len(same_ref) > 1:
        return _conflict("DUPLICATE_REFERENCE", ["transaction_ref", "application_id"],
                         f"Reference {ref} has {len(same_ref)} KW-IRS records for applications "
                         f"{', '.join(sorted(linked_apps))}.")
    payment = same_ref[0]
    if canonical(payment.application_id) != app_id:
        return _conflict("APPLICATION_MISMATCH", ["application_id"],
                         f"KW-IRS links {ref} to {canonical(payment.application_id)}, FRSC to {app_id}.")
    if app.payment_amount_ngn is None or payment.amount_ngn != app.payment_amount_ngn:
        return _conflict("AMOUNT_MISMATCH", ["amount_ngn"],
                         f"KW-IRS amount {payment.amount_ngn} != FRSC amount {app.payment_amount_ngn}.")

    pay, ver = payment.status, app.payment_verification
    if pay == "CONFIRMED" and ver == "VERIFIED":
        return PaymentComparison(status="CONFIRMED", detail=f"{ref} confirmed at KW-IRS and verified at FRSC.")
    if pay == "CONFIRMED" and ver == "PENDING":
        return PaymentComparison(status="PENDING_SYNC",
                                 detail=f"{ref} confirmed at KW-IRS; FRSC still PENDING. Exact ref, amount "
                                        f"and application match.")
    if pay == "CONFIRMED" and ver == "REJECTED":
        return _conflict("STATUS_MISMATCH", ["status"], f"KW-IRS CONFIRMED but FRSC REJECTED {ref}.")
    if ver == "VERIFIED":  # FRSC verified a payment the revenue source does not confirm
        return _conflict("STATUS_MISMATCH", ["status"], f"FRSC VERIFIED but KW-IRS status is {pay}.")
    return _unknown(f"Payment {ref} not confirmed at source (KW-IRS {pay}, FRSC {ver}).")


def detect_duplicate_payment_ref(payments: Iterable[KwirsPayment]) -> list[DuplicateFlag]:
    """Flag every canonical reference recorded more than once or against more than one application."""
    groups: dict[str, list[KwirsPayment]] = defaultdict(list)
    for p in payments:
        groups[canonical(p.transaction_ref)].append(p)
    flags = []
    for ref, rows in sorted(groups.items()):
        if len(rows) > 1:
            flags.append(DuplicateFlag(
                transaction_ref=ref,
                application_ids=tuple(sorted({canonical(r.application_id) for r in rows})),
                record_count=len(rows),
            ))
    return flags


def check_inspection(vio: AgencyResult, application_id: str) -> InspectionCheck:
    """Driving-competency status for one application. FAILED counts as MISSING (no endorsement)."""
    if vio.outcome in (Outcome.UNAVAILABLE, Outcome.MALFORMED):
        return InspectionCheck(status="UNKNOWN", detail=f"VIO {vio.outcome.value}: {vio.error or 'no detail'}")
    app_id = canonical(application_id)
    rows: list[VioInspection] = [
        r for r in (vio.data or []) if vio.outcome == Outcome.OK and canonical(r.application_id) == app_id
    ]
    if not rows:
        return InspectionCheck(status="MISSING", detail=f"VIO has no competency record for {app_id}.")
    passed = [r for r in rows if r.status == "PASSED"]
    if passed:
        return InspectionCheck(status="CONFIRMED", detail=f"Competency PASSED for {app_id}.",
                               certificate_ref=passed[-1].certificate_ref)
    if any(r.status == "PENDING" for r in rows):
        return InspectionCheck(status="PENDING", detail=f"Competency check pending for {app_id}.")
    return InspectionCheck(status="MISSING", detail=f"No passing competency endorsement for {app_id} (FAILED).")
