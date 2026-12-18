"""M7: roles, citizen view, cases, authorisations, append-only audit, agency health, demo reset, metrics."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path

import pytest

from backend.database import db, usage
from backend.security import auth
from tests.conftest import CITIZEN, FRSC_USER, OFFICER, VIO_USER, new_session
from tests.helpers import drain_retries, run


# ------------------------------------------------------------------ citizen

async def test_citizen_view_after_resolution_is_minimal(http):
    await run("DRV-DEMO-001", requested="deterministic")
    r = await http.get("/api/citizen/applications/drv-demo-001", headers=CITIZEN)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"application_id", "stage", "blocking_step", "case", "message", "simulated"}
    assert body["stage"] == "BIOMETRIC_CAPTURE — awaiting FRSC" and body["blocking_step"] is None
    assert body["case"]["status"] == "RESOLVED" and "biometric capture" in body["message"]
    text = json.dumps(body)
    for leak in ("KWIRS-PAY", "13500", "Tolu", "evidence", "notes", "VIO-CERT", "INV-"):
        assert leak not in text


async def test_citizen_view_for_conflict_and_outage(http):
    await run("DRV-DEMO-005", requested="deterministic")
    body = (await http.get("/api/citizen/applications/DRV-DEMO-005", headers=CITIZEN)).json()
    assert body["blocking_step"] == "Federal Road Safety Corps (FRSC)" and "do not pay again" in body["message"]
    await run("DRV-DEMO-008", requested="deterministic")
    body = (await http.get("/api/citizen/applications/DRV-DEMO-008", headers=CITIZEN)).json()
    assert "temporarily unavailable" in body["message"] and "not mean anything is wrong" in body["message"]


async def test_citizen_view_without_investigation_and_unknown_app(http):
    body = (await http.get("/api/citizen/applications/DRV-DEMO-003", headers=CITIZEN)).json()
    assert body["stage"] == "COMPETENCY_CHECK — awaiting VIO" and body["case"] is None
    assert (await http.get("/api/citizen/applications/DRV-NOPE-1", headers=CITIZEN)).status_code == 404
    assert (await http.get("/api/citizen/applications/DRV-DEMO-001")).status_code == 200  # public, no sign-in


# ------------------------------------------------------------------ cases, authorisations

async def test_cases_endpoints(http):
    inv, _ = await run("DRV-DEMO-001", requested="deterministic")
    cases = (await http.get("/api/cases", headers=OFFICER)).json()["cases"]
    assert [c["status"] for c in cases] == ["RESOLVED"]
    detail = (await http.get(f"/api/cases/{cases[0]['id']}", headers=OFFICER)).json()
    assert [h["to_status"] for h in detail["history"]] == ["OPEN", "AUTO_RESOLVING", "RESOLVED"]
    assert (await http.get("/api/cases/CASE-NOPE", headers=OFFICER)).status_code == 404
    assert len((await http.get("/api/cases", headers=OFFICER, params={"status": "OPEN"})).json()["cases"]) == 0


async def test_officer_approves_or_denies_authorisation_once(http):
    await run("DRV-DEMO-005", requested="deterministic")
    (auth,) = (await http.get("/api/authorisations", headers=OFFICER, params={"status": "PENDING"})).json()[
        "authorisations"]
    assert (await http.post(f"/api/authorisations/{auth['id']}/approve", headers=CITIZEN, json={})).status_code == 401
    assert (await http.post(f"/api/authorisations/{auth['id']}/approve", headers=FRSC_USER, json={})).status_code == 403
    r = await http.post(f"/api/authorisations/{auth['id']}/approve", headers=OFFICER, json={"note": "checked"})
    assert r.status_code == 200 and r.json()["status"] == "APPROVED"
    assert r.json()["decided_by"].startswith("Demo Operations Officer <ops@bridger.demo>")
    (approved,) = db.list_audit(action="AUTHORISATION_APPROVED")
    assert approved["user_id"] and approved["agency"] == "BRIDGER_OPS"
    assert (await http.post(f"/api/authorisations/{auth['id']}/deny", headers=OFFICER, json={})).status_code == 409
    assert [a["outcome"] for a in db.list_audit(action="AUTHORISATION_APPROVED")] == ["APPROVED"]
    # Approval records a decision only; the FRSC record is untouched.
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-005")).json()["data"]["payment_verification"] == "PENDING"


# ------------------------------------------------------------------ audit is append-only

async def test_audit_is_append_only_in_database_and_code(http):
    await run("DRV-DEMO-001", requested="deterministic")
    with sqlite3.connect(db.db_path()) as conn:
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute("UPDATE audit_events SET outcome = 'X'")
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute("DELETE FROM audit_events")
    code = "\n".join(p.read_text(encoding="utf-8") for p in Path("backend").rglob("*.py"))
    assert not re.search(r"(UPDATE|DELETE\s+FROM)\s+audit_events", code, re.IGNORECASE)
    events = (await http.get("/api/audit", headers=OFFICER)).json()
    assert events["append_only"] is True
    assert {"actor", "action", "resource", "outcome", "policy_reasons", "created_at"} <= set(events["audit_events"][0])


# ------------------------------------------------------------------ agency health

async def test_agencies_health(http):
    body = (await http.get("/api/agencies/health", headers=OFFICER)).json()
    assert [(a["agency"], a["status"]) for a in body["agencies"]] == [("KWIRS", "UP"), ("VIO", "UP"), ("FRSC", "UP")]
    await http.post("/sim/admin/faults", json={"agency": "vio", "mode": "http_503", "count": None})
    body = (await http.get("/api/agencies/health", headers=OFFICER)).json()
    assert {a["agency"]: a["status"] for a in body["agencies"]}["VIO"] == "UNAVAILABLE"
    # Health probes do not consume counted faults.
    await http.post("/sim/admin/faults", json={"agency": "kwirs", "mode": "http_503", "count": 1})
    await http.get("/api/agencies/health", headers=OFFICER)
    assert (await http.get("/sim/kwirs/payments/KWIRS-PAY-0001")).status_code == 503


# ------------------------------------------------------------------ demo reset

async def test_demo_reset_clears_bridger_db_but_keeps_llm_ledger(http):
    await run("DRV-DEMO-001", requested="deterministic")
    usage.record_llm_investigation("INV-LEDGER-TEST", "anthropic/claude-haiku-5.5")
    assert (await http.post("/api/demo/reset", headers=CITIZEN)).status_code == 401
    assert (await http.post("/api/demo/reset", headers=VIO_USER)).status_code == 403
    r = await http.post("/api/demo/reset", headers=OFFICER)
    assert r.status_code == 200 and r.json()["llm_usage_ledger"] == "kept" and r.json()["signed_out"] is False
    assert auth.COOKIE in r.cookies  # the demo officer gets a fresh session (sessions were cleared with the DB)
    assert db.list_investigations() == [] and db.list_cases() == []
    assert [a["action"] for a in db.list_audit()] == ["DEMO_RESET"]
    assert db.get_user_by_email("vio@bridger.demo") is not None  # demo accounts re-seeded
    assert (await http.get("/api/metrics", headers=OFFICER)).status_code == 401  # old session cleared with the DB
    OFFICER["Cookie"] = f"{auth.COOKIE}={new_session('ops@bridger.demo')}"
    assert usage.llm_investigations() == 1  # demo cap cannot be reset by resetting the demo
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-001")).json()["data"]["payment_verification"] == "PENDING"
    assert (await http.post("/api/demo/reset", headers=OFFICER)).status_code == 429


# ------------------------------------------------------------------ metrics

async def test_metrics_extended(http):
    await run("DRV-DEMO-001", requested="deterministic")
    await run("DRV-DEMO-005", requested="deterministic")
    await run("DRV-DEMO-008", requested="deterministic")
    await drain_retries()
    m = (await http.get("/api/metrics", headers=OFFICER)).json()
    assert m["cases_resolved"] == 1 and m["autonomous_resolutions"] == 1
    assert m["cases_escalated"] == 2  # amount conflict + technical exception
    assert m["policy_allow"] == 1 and m["policy_deny"] == 0
    assert m["retry_jobs_by_status"] == {"FAILED": 1} and m["retry_attempts"] == 3
    assert m["pending_authorisations"] == 1


def test_ledger_backfilled_from_pre_ledger_investigations():
    with db.connect() as conn:
        conn.execute("INSERT INTO investigations (id, application_id, status, requested_mode, mode, llm_attempted, "
                     "model, started_at, prompt_tokens, completion_tokens) VALUES ('INV-OLD', 'DRV-DEMO-001', "
                     "'COMPLETED', 'llm', 'LLM', 1, 'anthropic/claude-haiku-5.5', 'then', 1000, 100)")
    db._initialised.clear()  # next connection re-runs init (as a fresh process would)
    with db.connect():
        pass
    assert usage.llm_investigations() == 1 and usage.totals()["total_tokens"] == 1100
