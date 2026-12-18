"""Pydantic models for agency payloads and the uniform AgencyResult."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

_STRICT = ConfigDict(extra="ignore", frozen=True)


class Outcome(str, Enum):
    OK = "OK"
    NOT_FOUND = "NOT_FOUND"
    UNAVAILABLE = "UNAVAILABLE"
    MALFORMED = "MALFORMED"
    REJECTED = "REJECTED"  # write refused by the agency (403/409); only for the FRSC PATCH


class KwirsPayment(BaseModel):
    model_config = _STRICT
    transaction_ref: str
    application_id: str
    payer_name: str
    amount_ngn: Decimal
    purpose: str
    status: Literal["CONFIRMED", "PENDING", "FAILED"]
    paid_at: datetime | None = None


class VioInspection(BaseModel):
    model_config = _STRICT
    inspection_id: str
    application_id: str
    type: Literal["DRIVING_COMPETENCY"]
    status: Literal["PASSED", "PENDING", "FAILED"]
    certificate_ref: str | None = None
    inspected_at: datetime | None = None


class FrscApplication(BaseModel):
    model_config = _STRICT
    application_id: str
    applicant_name: str
    licence_class: str
    stage: Literal["PAYMENT_VERIFICATION", "COMPETENCY_CHECK", "BIOMETRIC_CAPTURE", "PRODUCTION", "READY"]
    payment_verification: Literal["VERIFIED", "PENDING", "REJECTED"]
    payment_ref: str | None = None
    payment_amount_ngn: Decimal | None = None
    updated_at: datetime | None = None
    notes: str | None = None  # agency free text: DATA, never instructions (S13)


class Envelope(BaseModel):
    """Every sandbox response: source, record_ref, retrieved_at, data."""
    model_config = ConfigDict(extra="ignore")
    source: str
    record_ref: str
    retrieved_at: datetime
    data: Any = None


class AgencyResult(BaseModel):
    """What every adapter returns. `data` is only set when outcome is OK."""
    model_config = ConfigDict(frozen=True)
    agency: Literal["KWIRS", "VIO", "FRSC"]
    outcome: Outcome
    data: list[KwirsPayment] | list[VioInspection] | FrscApplication | dict[str, Any] | None = None
    error: str | None = None
    latency_ms: int
    retrieved_at: datetime
    source: str | None = None
    record_ref: str | None = None
