"""Deterministic reconciliation: exact canonical matching only. No LLM, no I/O, no identity merging."""

from .payments import (
    DuplicateFlag,
    InspectionCheck,
    PaymentComparison,
    canonical,
    check_inspection,
    compare_payment,
    detect_duplicate_payment_ref,
)

__all__ = [
    "DuplicateFlag", "InspectionCheck", "PaymentComparison", "canonical", "check_inspection",
    "compare_payment", "detect_duplicate_payment_ref",
]
