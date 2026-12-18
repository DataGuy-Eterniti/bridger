"""Deterministic policy for apply_authorised_sandbox_reconciliation (CLAUDE.md, Policy section).

ALLOW only if every check passes, using reads made in THIS investigation that are < 5 minutes old:
  FRSC_READ_FRESH        FRSC application read OK, < 5 min
  KWIRS_REF_READ_FRESH   KW-IRS lookup BY FRSC's payment reference read OK, < 5 min
  APPLICATION_IN_SCOPE   the request targets the application under investigation
  KWIRS_CONFIRMED        the KW-IRS record for that reference is CONFIRMED
  EXACT_MATCH            reference, amount and application id match exactly (compare_payment)
  FRSC_PENDING           FRSC payment_verification is PENDING
  COMPARE_PENDING_SYNC   compare_payment(...) == PENDING_SYNC
  NO_DUPLICATE_REFERENCE no reference reused across applications
  NO_OPEN_CONFLICT_CASE  no active identity/value conflict case on the application
Otherwise DENY with the failed check names as reasons. Model text never reaches this function:
the only model-controlled input is which application id it asked for.
"""

from __future__ import annotations

from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict

from backend import config
from backend.connectors.models import AgencyResult, FrscApplication, Outcome
from backend.reconciliation import canonical, compare_payment, detect_duplicate_payment_ref

CONFLICT_CASE_CATEGORIES = frozenset({
    "AMOUNT_MISMATCH", "DUPLICATE_REFERENCE", "APPLICATION_MISMATCH", "REFERENCE_MISMATCH",
    "STATUS_MISMATCH", "MISSING_RECORD", "IDENTITY_CONFLICT",
})

CHECKS = ("FRSC_READ_FRESH", "KWIRS_REF_READ_FRESH", "APPLICATION_IN_SCOPE", "KWIRS_CONFIRMED", "EXACT_MATCH",
          "FRSC_PENDING", "COMPARE_PENDING_SYNC", "NO_DUPLICATE_REFERENCE", "NO_OPEN_CONFLICT_CASE")


@dataclass(frozen=True)
class Read:
    """One agency read made inside an investigation, with when it was made (unix seconds)."""
    result: AgencyResult
    at: float


class PolicyDecision(BaseModel):
    model_config = ConfigDict(frozen=True)
    allowed: bool
    decision: str            # ALLOW | DENY
    reasons: tuple[str, ...]  # failed checks (empty when allowed)
    checks: dict[str, bool]
    detail: str


def evaluate_reconciliation(*, requested_application_id: str, investigation_application_id: str,
                            frsc_read: Read | None, kwirs_ref_read: Read | None,
                            active_case_categories: list[str], now: float,
                            max_age_s: float = config.EVIDENCE_MAX_AGE_S) -> PolicyDecision:
    checks = {name: False for name in CHECKS}
    notes: list[str] = []

    checks["APPLICATION_IN_SCOPE"] = canonical(requested_application_id) == canonical(investigation_application_id)

    frsc_ok = (frsc_read is not None and frsc_read.result.outcome == Outcome.OK
               and isinstance(frsc_read.result.data, FrscApplication))
    checks["FRSC_READ_FRESH"] = frsc_ok and (now - frsc_read.at) < max_age_s
    if frsc_read is not None and frsc_ok and not checks["FRSC_READ_FRESH"]:
        notes.append(f"FRSC read is {now - frsc_read.at:.0f}s old (max {max_age_s:.0f}s)")
    app: FrscApplication | None = frsc_read.result.data if frsc_ok else None

    kwirs_ok = (kwirs_ref_read is not None and kwirs_ref_read.result.outcome == Outcome.OK
                and app is not None
                and canonical(kwirs_ref_read.result.record_ref) == canonical(app.payment_ref))
    checks["KWIRS_REF_READ_FRESH"] = kwirs_ok and (now - kwirs_ref_read.at) < max_age_s
    if kwirs_ok and not checks["KWIRS_REF_READ_FRESH"]:
        notes.append(f"KW-IRS read is {now - kwirs_ref_read.at:.0f}s old (max {max_age_s:.0f}s)")

    if app is not None:
        checks["FRSC_PENDING"] = app.payment_verification == "PENDING"
    if app is not None and kwirs_ok:
        payments = list(kwirs_ref_read.result.data or [])
        matching = [p for p in payments if canonical(p.transaction_ref) == canonical(app.payment_ref)
                    and canonical(p.application_id) == canonical(app.application_id)]
        checks["KWIRS_CONFIRMED"] = len(matching) == 1 and matching[0].status == "CONFIRMED"
        comparison = compare_payment(kwirs_ref_read.result, frsc_read.result)
        checks["COMPARE_PENDING_SYNC"] = comparison.status == "PENDING_SYNC"
        # Both reads are OK here, so compare_payment only returns CONFLICT when ref/amount/application differ.
        checks["EXACT_MATCH"] = comparison.status != "CONFLICT"
        if comparison.status == "CONFLICT":
            notes.append(f"{comparison.conflict_type}: {comparison.detail}")
        checks["NO_DUPLICATE_REFERENCE"] = not detect_duplicate_payment_ref(payments)

    conflicts = sorted(set(active_case_categories) & CONFLICT_CASE_CATEGORIES)
    checks["NO_OPEN_CONFLICT_CASE"] = not conflicts
    if conflicts:
        notes.append(f"open conflict case(s): {', '.join(conflicts)}")

    reasons = tuple(name for name in CHECKS if not checks[name])
    allowed = not reasons
    if not allowed and ("FRSC_READ_FRESH" in reasons or "KWIRS_REF_READ_FRESH" in reasons) and not notes:
        notes.append("fresh FRSC and KW-IRS-by-reference reads are required in this investigation "
                     "(call compare_identifiers or reverify_records first)")
    return PolicyDecision(allowed=allowed, decision="ALLOW" if allowed else "DENY", reasons=reasons, checks=checks,
                          detail="; ".join(notes) or ("all checks passed" if allowed else "checks failed"))
