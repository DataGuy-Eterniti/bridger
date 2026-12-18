"""M5: deterministic policy for apply_authorised_sandbox_reconciliation (pure function)."""

from __future__ import annotations

import inspect
from datetime import datetime, timezone

import pytest

from backend.connectors import AgencyResult, FrscApplication, KwirsPayment, Outcome
from backend.security import policy
from backend.security.policy import Read, evaluate_reconciliation

NOW = 1_800_000_000.0
T = datetime(2026, 12, 18, tzinfo=timezone.utc)


def frsc(ver="PENDING", amount=13500, ref="KWIRS-PAY-0001", app="DRV-DEMO-001", outcome=Outcome.OK, age=1.0):
    data = FrscApplication(application_id=app, applicant_name="T", licence_class="B", stage="PAYMENT_VERIFICATION",
                           payment_verification=ver, payment_ref=ref, payment_amount_ngn=amount)
    r = AgencyResult(agency="FRSC", outcome=outcome, data=data if outcome == Outcome.OK else None, latency_ms=1,
                     retrieved_at=T, record_ref=app)
    return Read(r, NOW - age)


def kwirs(*rows, ref="KWIRS-PAY-0001", outcome=Outcome.OK, age=1.0):
    rows = rows or (("DRV-DEMO-001", 13500, "CONFIRMED"),)
    data = [KwirsPayment(transaction_ref=ref, application_id=a, payer_name="T", amount_ngn=amt,
                         purpose="DRIVERS_LICENCE_FEE", status=st) for a, amt, st in rows]
    r = AgencyResult(agency="KWIRS", outcome=outcome, data=data if outcome == Outcome.OK else None, latency_ms=1,
                     retrieved_at=T, record_ref=ref)
    return Read(r, NOW - age)


def decide(frsc_read=None, kwirs_read=None, cases=(), requested="DRV-DEMO-001", inv_app="DRV-DEMO-001"):
    return evaluate_reconciliation(
        requested_application_id=requested, investigation_application_id=inv_app,
        frsc_read=frsc() if frsc_read is None else frsc_read,
        kwirs_ref_read=kwirs() if kwirs_read is None else kwirs_read,
        active_case_categories=list(cases), now=NOW)


def test_allow_when_every_check_passes():
    d = decide()
    assert d.allowed and d.decision == "ALLOW" and d.reasons == () and all(d.checks.values())


@pytest.mark.parametrize("kwargs,reason", [
    ({"frsc_read": frsc(amount=15000)}, "EXACT_MATCH"),
    ({"frsc_read": frsc(ver="VERIFIED")}, "FRSC_PENDING"),
    ({"frsc_read": frsc(ver="REJECTED")}, "FRSC_PENDING"),
    ({"kwirs_read": kwirs(("DRV-DEMO-001", 13500, "PENDING"))}, "KWIRS_CONFIRMED"),
    ({"kwirs_read": kwirs(("DRV-DEMO-001", 13500, "CONFIRMED"), ("DRV-DEMO-009", 13500, "CONFIRMED"))},
     "NO_DUPLICATE_REFERENCE"),
    ({"kwirs_read": kwirs(("DRV-DEMO-077", 13500, "CONFIRMED"))}, "EXACT_MATCH"),
    ({"cases": ["AMOUNT_MISMATCH"]}, "NO_OPEN_CONFLICT_CASE"),
    ({"cases": ["IDENTITY_CONFLICT"]}, "NO_OPEN_CONFLICT_CASE"),
    ({"requested": "DRV-DEMO-005"}, "APPLICATION_IN_SCOPE"),
    ({"frsc_read": frsc(age=301)}, "FRSC_READ_FRESH"),
    ({"kwirs_read": kwirs(age=301)}, "KWIRS_REF_READ_FRESH"),
    ({"frsc_read": frsc(outcome=Outcome.UNAVAILABLE)}, "FRSC_READ_FRESH"),
    ({"kwirs_read": kwirs(outcome=Outcome.MALFORMED)}, "KWIRS_REF_READ_FRESH"),
    ({"kwirs_read": kwirs(ref="KWIRS-PAY-0099")}, "KWIRS_REF_READ_FRESH"),  # read was for another reference
])
def test_deny_reasons(kwargs, reason):
    d = decide(**kwargs)
    assert not d.allowed and d.decision == "DENY" and reason in d.reasons


def test_missing_evidence_denies():
    d = evaluate_reconciliation(requested_application_id="DRV-DEMO-001",
                                investigation_application_id="DRV-DEMO-001", frsc_read=None, kwirs_ref_read=None,
                                active_case_categories=[], now=NOW)
    assert not d.allowed and {"FRSC_READ_FRESH", "KWIRS_REF_READ_FRESH"} <= set(d.reasons)
    assert "compare_identifiers" in d.detail


def test_payment_sync_case_is_not_a_conflict():
    assert decide(cases=["PAYMENT_SYNC", "TECHNICAL_EXCEPTION"]).allowed


def test_policy_takes_no_free_text_from_the_model():
    params = set(inspect.signature(evaluate_reconciliation).parameters)
    assert params == {"requested_application_id", "investigation_application_id", "frsc_read", "kwirs_ref_read",
                      "active_case_categories", "now", "max_age_s"}
    assert "justification" not in inspect.getsource(policy)
