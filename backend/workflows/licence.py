"""Bridger's tracked view of the licence workflow. Never issues or marks a licence issued.

Bridger tracks the next administrative step; FRSC's own stage field is never changed by Bridger.
The tracked stage may advance to BIOMETRIC_CAPTURE only after a fresh reverification shows payment
CONFIRMED at both KW-IRS and FRSC and VIO competency CONFIRMED.
"""

from __future__ import annotations

from backend.database import db

AWAITING_PAYMENT = "PAYMENT_VERIFICATION"
AWAITING_VIO = "COMPETENCY_CHECK — awaiting VIO"
AWAITING_BIOMETRICS = "BIOMETRIC_CAPTURE — awaiting FRSC"
TRACKED_STAGES = (AWAITING_PAYMENT, AWAITING_VIO, AWAITING_BIOMETRICS)
FORBIDDEN_WORDS = ("ISSUED", "READY", "PRODUCTION")  # statutory outcomes stay with FRSC


def advance_after_reverification(application_id: str, payment_status: str, inspection_status: str,
                                 investigation_id: str, actor: str) -> str | None:
    """Return the new tracked stage (and persist + audit it), or None if nothing may advance."""
    if payment_status != "CONFIRMED":
        return None
    stage = AWAITING_BIOMETRICS if inspection_status == "CONFIRMED" else AWAITING_VIO
    assert stage in TRACKED_STAGES and not any(w in stage for w in FORBIDDEN_WORDS)
    previous = db.get_tracked_stage(application_id)
    if previous and previous["tracked_stage"] == stage:
        return stage
    db.set_tracked_stage(application_id, stage, investigation_id)
    db.audit(actor, "WORKFLOW_ADVANCED", f"application:{application_id}", "OK", investigation_id=investigation_id,
             detail=f"{previous['tracked_stage'] if previous else 'untracked'} -> {stage} (after reverification)")
    return stage


def citizen_stage(tracked: str | None, frsc_stage: str | None) -> str:
    if tracked:
        return tracked
    return {"PAYMENT_VERIFICATION": AWAITING_PAYMENT, "COMPETENCY_CHECK": AWAITING_VIO,
            "BIOMETRIC_CAPTURE": AWAITING_BIOMETRICS}.get(frsc_stage or "", frsc_stage or "UNKNOWN")
