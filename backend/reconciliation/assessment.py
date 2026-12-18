"""Deterministic overall assessment of one application from reconciliation results. Pure, no I/O.

Order of precedence: missing/unavailable evidence -> UNKNOWN; payment conflict -> CONFLICT;
payment awaiting sync -> PENDING_SYNC; competency not confirmed -> BLOCKED; else VERIFIED.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict

from .payments import DuplicateFlag, InspectionCheck, PaymentComparison

AssessmentStatus = Literal["VERIFIED", "PENDING_SYNC", "CONFLICT", "BLOCKED", "UNKNOWN"]
Agency = Literal["KWIRS", "VIO", "FRSC", "NONE"]

# Who must act on each conflict type. KW-IRS is authoritative for payment facts.
CONFLICT_OWNER: dict[str, Agency] = {
    "MISSING_RECORD": "FRSC",
    "REFERENCE_MISMATCH": "FRSC",
    "APPLICATION_MISMATCH": "KWIRS",
    "AMOUNT_MISMATCH": "FRSC",
    "STATUS_MISMATCH": "FRSC",
    "DUPLICATE_REFERENCE": "KWIRS",
}


class Assessment(BaseModel):
    model_config = ConfigDict(frozen=True)
    status: AssessmentStatus
    blocking_agency: Agency
    conflict_type: str | None = None
    recommended_action: str
    case_category: str | None = None  # None = no case needed


def assess_application(payment: PaymentComparison, inspection: InspectionCheck,
                       duplicates: list[DuplicateFlag] | None = None) -> Assessment:
    if duplicates and payment.status in ("CONFIRMED", "PENDING_SYNC"):
        payment = PaymentComparison(status="CONFLICT", conflict_type="DUPLICATE_REFERENCE",
                                    fields=("transaction_ref",),
                                    detail=f"Reference reused across {duplicates[0].application_ids}.")

    if payment.status == "UNKNOWN" and payment.unavailable_agency:
        agency = payment.unavailable_agency
        return Assessment(status="UNKNOWN", blocking_agency=agency,
                          recommended_action=f"Retry {agency} later; do not treat as invalid. "
                                             f"Open a technical case if it stays unavailable.",
                          case_category="TECHNICAL_EXCEPTION")
    if payment.status == "CONFLICT":
        owner = CONFLICT_OWNER.get(payment.conflict_type or "", "FRSC")
        return Assessment(status="CONFLICT", blocking_agency=owner, conflict_type=payment.conflict_type,
                          recommended_action=f"Escalate {payment.conflict_type} to {owner}; no automatic fix.",
                          case_category=payment.conflict_type)
    if payment.status == "UNKNOWN":
        return Assessment(status="UNKNOWN", blocking_agency="KWIRS",
                          recommended_action="Payment not confirmed at source; wait for KW-IRS confirmation.",
                          case_category=None)
    if inspection.status == "UNKNOWN":
        return Assessment(status="UNKNOWN", blocking_agency="VIO",
                          recommended_action="Retry VIO later; do not treat as invalid.",
                          case_category="TECHNICAL_EXCEPTION")
    if payment.status == "PENDING_SYNC":
        return Assessment(status="PENDING_SYNC", blocking_agency="FRSC",
                          recommended_action="Payment confirmed at KW-IRS with exact match; FRSC payment "
                                             "verification can be synced by the policy-checked sandbox action.",
                          case_category="PAYMENT_SYNC")
    if inspection.status in ("MISSING", "PENDING"):
        return Assessment(status="BLOCKED", blocking_agency="VIO",
                          recommended_action="Route to VIO: driving-competency endorsement "
                                             f"{inspection.status.lower()}; nothing can be fabricated.",
                          case_category="MISSING_ENDORSEMENT")
    return Assessment(status="VERIFIED", blocking_agency="NONE",
                      recommended_action="No action: records are consistent.", case_category=None)
