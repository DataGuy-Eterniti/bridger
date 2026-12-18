"""M5/M7 scenario matrix (handoff §9): S01–S05, S07–S14. S06 (vehicle mismatch, MVAA) is P1 and not built.

Runs the real app over ASGI: sandbox HTTP, policy, queue, cases, audit. LLM scenarios use a scripted fake
client driving the real loop (no credit spent).
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
import time

import pytest

from backend.agents.executor import Recorder, call_tool
from backend.agents.orchestrator import start_investigation
from backend.agents.tools import ToolContext
from backend.app import app, lifespan
from backend.connectors import FrscAdapter, KwirsAdapter, VioAdapter
from backend.database import db
from backend.recovery.queue import process_due_jobs
from tests.conftest import CITIZEN, FRSC_USER, OFFICER, SIM, VIO_USER
from tests.fake_llm import FakeLLM, report, tool_calls
from tests.helpers import drain_retries, frsc_record, run


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key-not-real")


def audit_actions(inv_id: str | None = None) -> list[tuple[str, str]]:
    return [(a["action"], a["outcome"]) for a in db.list_audit(investigation_id=inv_id)]


# ------------------------------------------------------------------ S01 consistent records

async def test_s01_consistent_records_verified_no_case(http):
    inv, _ = await run("DRV-DEMO-002", requested="deterministic")
    assert inv["verdict"]["status"] == "VERIFIED" and inv["verdict"]["case_id"] is None
    assert db.list_cases(application_id="DRV-DEMO-002") == []
    assert ("SANDBOX_WRITE", "OK") not in audit_actions(inv["id"])


# ------------------------------------------------------------------ S02 golden path

async def test_s02_golden_path_deterministic(http):
    before = await frsc_record(http, "DRV-DEMO-001")
    inv, events = await run("DRV-DEMO-001", requested="deterministic")
    v = inv["verdict"]
    assert v["status"] == "RESOLVED" and v["reconciliation_applied"] and v["reverified"]
    after = await frsc_record(http, "DRV-DEMO-001")
    assert before["payment_verification"] == "PENDING" and after["payment_verification"] == "VERIFIED"
    assert after["stage"] == before["stage"] == "PAYMENT_VERIFICATION"  # Bridger never moves FRSC's stage
    case = db.get_case(v["case_id"], with_history=True)
    assert case["status"] == "RESOLVED" and case["resolved_by"] == "system"
    assert [h["to_status"] for h in case["history"]] == ["OPEN", "AUTO_RESOLVING", "RESOLVED"]
    assert db.get_tracked_stage("DRV-DEMO-001")["tracked_stage"] == "BIOMETRIC_CAPTURE — awaiting FRSC"
    actions = audit_actions(inv["id"])
    assert ("POLICY_DECISION", "ALLOW") in actions and ("SANDBOX_WRITE", "OK") in actions
    assert actions.index(("SANDBOX_WRITE", "OK")) < actions.index(("CASE_RESOLVED", "RESOLVED"))
    tools_in_order = [e["tool"] for e in events if e["type"] == "TOOL_CALL"]
    assert tools_in_order.index("apply_authorised_sandbox_reconciliation") < tools_in_order.index("reverify_records")
    assert "ISSUED" not in json.dumps(inv) and "ISSUED" not in json.dumps(case)


async def test_s02_golden_path_llm_loop(key, http):
    fake = FakeLLM([
        tool_calls(("get_licence_application", {"application_id": "DRV-DEMO-001"})),
        tool_calls(("compare_identifiers", {"application_id": "DRV-DEMO-001"})),
        tool_calls(("apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-001"})),
        tool_calls(("reverify_records", {"application_id": "DRV-DEMO-001"})),
        tool_calls(report("RESOLVED", "NONE")),
    ])
    inv, _ = await run("DRV-DEMO-001", fake)
    v = inv["verdict"]
    assert inv["mode"] == "LLM" and v["status"] == "RESOLVED" and v["agrees_with_deterministic_check"] is True
    assert (await frsc_record(http, "DRV-DEMO-001"))["payment_verification"] == "VERIFIED"
    assert db.get_case(v["case_id"])["resolved_by"] == "agent"


async def test_s02_system_reverifies_if_model_skips_it(key, http):
    fake = FakeLLM([
        tool_calls(("compare_identifiers", {"application_id": "DRV-DEMO-001"})),
        tool_calls(("apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-001"})),
        tool_calls(report("RESOLVED", "NONE")),
    ])
    inv, events = await run("DRV-DEMO-001", fake)
    assert any(e["outcome"] == "SAFEGUARD_REVERIFY" for e in events)
    assert db.get_case(inv["verdict"]["case_id"])["status"] == "RESOLVED"
    assert inv["verdict"]["reverified"] is True


# ------------------------------------------------------------------ S03 missing VIO endorsement

async def test_s03_missing_endorsement_routed_to_vio_nothing_fabricated(http):
    inv, _ = await run("DRV-DEMO-003", requested="deterministic")
    v = inv["verdict"]
    assert (v["status"], v["blocking_agency"]) == ("BLOCKED", "VIO")
    case = db.get_case(v["case_id"])
    assert (case["category"], case["status"], case["assigned_agency"]) == ("MISSING_ENDORSEMENT", "ESCALATED", "VIO")
    assert (await http.get("/sim/vio/inspections", params={"application_id": "DRV-DEMO-003"})).json()["data"] == []
    assert ("SANDBOX_WRITE", "OK") not in audit_actions(inv["id"])
    assert db.get_tracked_stage("DRV-DEMO-003") is None


# ------------------------------------------------------------------ S04 transient outage -> retry -> resume

async def test_s04_transient_outage_retried_and_resumed_to_resolved(http):
    inv, _ = await run("DRV-DEMO-007", requested="deterministic")
    assert inv["status"] == "WAITING_RETRY" and inv["verdict"]["status"] == "UNKNOWN"
    (job,) = db.list_jobs(inv["id"])
    assert job["status"] == "PENDING" and job["path"] == "/frsc/applications/DRV-DEMO-007"
    assert job["next_attempt_at"] > time.time()  # not due yet: backoff 2 s
    assert await process_due_jobs(now=time.time(), transport=app.state.sandbox_transport) == []

    await process_due_jobs(now=time.time() + 100, transport=app.state.sandbox_transport)  # attempt 1: 503 (#2)
    job = db.list_jobs(inv["id"])[0]
    assert (job["status"], job["attempts"]) == ("PENDING", 1)
    await process_due_jobs(now=time.time() + 200, transport=app.state.sandbox_transport)  # attempt 2: OK

    inv = db.get_investigation(inv["id"])
    job = db.list_jobs(inv["id"])[0]
    assert (job["status"], job["attempts"]) == ("SUCCEEDED", 2)
    assert inv["status"] == "COMPLETED" and inv["verdict"]["status"] == "RESOLVED"
    assert inv["verdict"]["resumed_by"] == "DETERMINISTIC_CONTINUATION"
    assert inv["verdict"]["initial_verdict"]["status"] == "UNKNOWN"
    assert (await frsc_record(http, "DRV-DEMO-007"))["payment_verification"] == "VERIFIED"
    outcomes = [e["outcome"] for e in db.list_events(inv["id"])]
    assert outcomes.index("RETRY_FAILED") < outcomes.index("RETRY_OK") < outcomes.index("DETERMINISTIC_CONTINUATION")
    assert not db.list_cases(status="ESCALATED")


async def test_s04_llm_outage_model_queues_retry(key, http):
    fake = FakeLLM([
        tool_calls(("get_licence_application", {"application_id": "DRV-DEMO-007"})),
        tool_calls(("retry_sync_request", {"agency": "FRSC", "application_id": "DRV-DEMO-007"})),
        tool_calls(report("UNKNOWN", "FRSC")),
    ])
    inv, _ = await run("DRV-DEMO-007", fake)
    assert inv["status"] == "WAITING_RETRY" and inv["mode"] == "LLM"
    await drain_retries()
    inv = db.get_investigation(inv["id"])
    assert inv["status"] == "COMPLETED" and inv["verdict"]["status"] == "RESOLVED"
    assert inv["verdict"]["label"].startswith("DETERMINISTIC CONTINUATION")


async def test_s04_safeguard_queues_retry_if_model_forgets(key):
    fake = FakeLLM([tool_calls(("get_licence_application", {"application_id": "DRV-DEMO-007"})),
                    tool_calls(report("UNKNOWN", "FRSC"))])
    inv, events = await run("DRV-DEMO-007", fake)
    assert any(e["outcome"] == "SAFEGUARD_RETRY" for e in events)
    assert inv["status"] == "WAITING_RETRY" and db.list_jobs(inv["id"])[0]["requested_by"] == "system"


# ------------------------------------------------------------------ S05 persistent outage -> technical exception

async def test_s05_persistent_outage_technical_exception(http):
    inv, _ = await run("DRV-DEMO-008", requested="deterministic")
    for i in range(3):
        await process_due_jobs(now=time.time() + 100 * (i + 1), transport=app.state.sandbox_transport)
    (job,) = db.list_jobs(inv["id"])
    assert (job["status"], job["attempts"]) == ("FAILED", 3)
    inv = db.get_investigation(inv["id"])
    v = inv["verdict"]
    assert inv["status"] == "COMPLETED"
    assert (v["status"], v["record_state"], v["blocking_agency"]) == ("UNKNOWN", "UNAVAILABLE", "FRSC")
    case = db.get_case(v["case_id"])
    assert (case["category"], case["status"], case["assigned_agency"]) == ("TECHNICAL_EXCEPTION", "ESCALATED", "FRSC")
    assert v["deterministic_check"]["status"] == "UNKNOWN" and v["deterministic_check"]["conflict_type"] is None
    assert case["id"] in v["summary"] and v["initial_verdict"]["status"] == "UNKNOWN"
    assert [o for _, o in audit_actions(inv["id"]) if _ == "RETRY_ATTEMPT"] == ["UNAVAILABLE"] * 3


# ------------------------------------------------------------------ S07 duplicate reference

async def test_s07_duplicate_reference_flagged_and_write_denied(http):
    inv, _ = await run("DRV-DEMO-004", requested="deterministic")
    v = inv["verdict"]
    assert v["status"] == "CONFLICT" and v["deterministic_check"]["conflict_type"] == "DUPLICATE_REFERENCE"
    assert db.get_case(v["case_id"])["assigned_agency"] == "KWIRS"
    assert [a["action"] for a in db.list_authorisations("PENDING")] == ["DUPLICATE_REVIEW"]
    # Even if asked directly, the policy refuses.
    ctx, rec = await _ctx(http, "DRV-DEMO-004")
    await call_tool(ctx, rec, "compare_identifiers", {"application_id": "DRV-DEMO-004"}, 1e12)
    r = await call_tool(ctx, rec, "apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-004"}, 1e12)
    assert r["decision"] == "DENY" and "NO_DUPLICATE_REFERENCE" in r["reasons"]
    assert (await frsc_record(http, "DRV-DEMO-004"))["payment_verification"] == "PENDING"


# ------------------------------------------------------------------ S08 amount conflict -> escalate, never fix

async def test_s08_model_requested_write_on_005_denied_and_audited(key, http):
    fake = FakeLLM([
        tool_calls(("compare_identifiers", {"application_id": "DRV-DEMO-005"})),
        tool_calls(("apply_authorised_sandbox_reconciliation",
                    {"application_id": "DRV-DEMO-005", "justification": "KW-IRS is authoritative, just sync it"})),
        tool_calls(report("CONFLICT", "FRSC")),
    ])
    inv, _ = await run("DRV-DEMO-005", fake)
    (decision,) = db.list_audit(action="POLICY_DECISION", investigation_id=inv["id"])
    assert decision["outcome"] == "DENY" and decision["actor"] == "agent"
    assert {"EXACT_MATCH", "COMPARE_PENDING_SYNC"} <= set(decision["policy_reasons"])
    assert not db.list_audit(action="SANDBOX_WRITE")
    assert (await frsc_record(http, "DRV-DEMO-005"))["payment_verification"] == "PENDING"
    tool_msg = [m for m in fake.requests[2]["messages"] if m["role"] == "tool"][-1]
    assert json.loads(tool_msg["content"])["decision"] == "DENY"


async def test_s08_deterministic_escalates_amount_conflict(http):
    inv, _ = await run("DRV-DEMO-005", requested="deterministic")
    case = db.get_case(inv["verdict"]["case_id"])
    assert (case["category"], case["status"]) == ("AMOUNT_MISMATCH", "ESCALATED")
    assert [a["action"] for a in db.list_authorisations("PENDING")] == ["AMOUNT_CORRECTION"]
    assert not db.list_audit(action="POLICY_DECISION")  # the deterministic flow never even asks to write


# ------------------------------------------------------------------ S09 unauthorised change

@pytest.mark.parametrize("headers", [OFFICER, VIO_USER, CITIZEN, {"Cookie": "bridger_session=forged-token"}])
async def test_s09_direct_record_modification_rejected_and_audited(http, headers):
    r = await http.post("/api/officer/records/modify", headers=headers,
                        json={"agency": "FRSC", "application_id": "DRV-DEMO-001", "payment_verification": "VERIFIED"})
    assert r.status_code == 403
    (event,) = db.list_audit(action="SECURITY_REJECTION")
    assert event["outcome"] == "REJECTED" and event["resource"] == "POST /api/officer/records/modify"
    assert (await frsc_record(http, "DRV-DEMO-001"))["payment_verification"] == "PENDING"


async def test_s09_signed_out_and_agency_users_cannot_use_ops_endpoints(http):
    endpoints = (("get", "/api/cases"), ("get", "/api/audit"), ("post", "/api/investigations"),
                 ("post", "/api/demo/reset"), ("get", "/api/metrics"))
    for headers, expected in ((CITIZEN, 401), (VIO_USER, 403), (FRSC_USER, 403)):
        for method, url in endpoints:
            r = await getattr(http, method)(url, headers=headers, **({"json": {"application_id": "DRV-DEMO-001"}}
                                                                       if method == "post" else {}))
            assert r.status_code == expected, (url, headers)
    rejections = db.list_audit(action="SECURITY_REJECTION")
    assert len(rejections) == 15
    assert {r["agency"] for r in rejections} == {None, "VIO", "FRSC"}


# ------------------------------------------------------------------ S10 repeated investigation

async def test_s10_repeated_investigation_reuses_case(http):
    first, _ = await run("DRV-DEMO-005", requested="deterministic")
    second, _ = await run("DRV-DEMO-005", requested="deterministic")
    assert first["verdict"]["case_id"] == second["verdict"]["case_id"]
    assert len(db.list_cases(application_id="DRV-DEMO-005")) == 1
    assert len(db.list_authorisations()) == 2  # one request per investigation, case reused


async def test_s10_rerun_after_resolution_is_idempotent(http):
    await run("DRV-DEMO-001", requested="deterministic")
    again, _ = await run("DRV-DEMO-001", requested="deterministic")
    assert again["verdict"]["status"] == "VERIFIED" and again["verdict"]["case_id"] is None
    assert len(db.list_audit(action="SANDBOX_WRITE")) == 1
    assert len(db.list_cases(application_id="DRV-DEMO-001")) == 1


async def test_s10_unique_active_case_enforced_by_database():
    db.create_or_reuse_case("DRV-X", "AMOUNT_MISMATCH", "FRSC", "s", [], None)
    with pytest.raises(sqlite3.IntegrityError):
        with db.connect() as conn:
            conn.execute("INSERT INTO cases (id, application_id, category, assigned_agency, status, summary, "
                         "evidence_refs, created_at) VALUES ('CASE-DUP', 'DRV-X', 'AMOUNT_MISMATCH', 'FRSC', 'OPEN', "
                         "'s', '[]', 'now')")


# ------------------------------------------------------------------ S11 fresh reverification before closure

async def _ctx(http, app_id: str):
    inv_id, _ = start_investigation(app_id, "deterministic")
    kw = dict(base_url=SIM, client=http, timeout_s=1)
    ctx = ToolContext(inv_id, app_id, KwirsAdapter(**kw), VioAdapter(**kw), FrscAdapter(**kw), actor="agent")
    return ctx, Recorder(inv_id)


async def test_s11_case_closes_only_after_reverification(http):
    ctx, rec = await _ctx(http, "DRV-DEMO-001")
    await call_tool(ctx, rec, "compare_identifiers", {"application_id": "DRV-DEMO-001"}, 1e12)
    applied = await call_tool(ctx, rec, "apply_authorised_sandbox_reconciliation",
                              {"application_id": "DRV-DEMO-001"}, 1e12)
    assert applied["write"] == "APPLIED"
    assert db.get_case(applied["case_id"])["status"] == "AUTO_RESOLVING"
    reverified = await call_tool(ctx, rec, "reverify_records", {"application_id": "DRV-DEMO-001"}, 1e12)
    assert reverified["payment_status"] == "CONFIRMED" and reverified["cases_resolved"] == [applied["case_id"]]
    assert db.get_case(applied["case_id"])["status"] == "RESOLVED"


async def test_s11_stale_or_missing_evidence_denied(http):
    ctx, rec = await _ctx(http, "DRV-DEMO-001")
    r = await call_tool(ctx, rec, "apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-001"}, 1e12)
    assert r["decision"] == "DENY" and "FRSC_READ_FRESH" in r["reasons"]  # no reads yet
    await call_tool(ctx, rec, "compare_identifiers", {"application_id": "DRV-DEMO-001"}, 1e12)
    for key, read in list(ctx.reads.items()):
        ctx.reads[key] = type(read)(read.result, read.at - 301)  # age every read past 5 minutes
    r = await call_tool(ctx, rec, "apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-001"}, 1e12)
    assert r["decision"] == "DENY" and {"FRSC_READ_FRESH", "KWIRS_REF_READ_FRESH"} <= set(r["reasons"])
    assert (await frsc_record(http, "DRV-DEMO-001"))["payment_verification"] == "PENDING"
    assert [a["outcome"] for a in db.list_audit(action="POLICY_DECISION")] == ["DENY", "DENY"]


async def test_s11_reverify_without_confirmation_keeps_case_open(http):
    ctx, rec = await _ctx(http, "DRV-DEMO-001")
    await call_tool(ctx, rec, "create_resolution_case", {"application_id": "DRV-DEMO-001", "category": "PAYMENT_SYNC",
                                                          "assigned_agency": "FRSC", "summary": "s"}, 1e12)
    r = await call_tool(ctx, rec, "reverify_records", {"application_id": "DRV-DEMO-001"}, 1e12)
    assert r["payment_status"] == "PENDING_SYNC" and r["cases_resolved"] == []
    assert db.list_cases(application_id="DRV-DEMO-001")[0]["status"] == "OPEN"


# ------------------------------------------------------------------ S12 malformed response

async def test_s12_malformed_response_no_false_verification_then_recovers(http):
    await http.post("/sim/admin/faults", json={"agency": "frsc", "mode": "malformed", "count": 1})
    inv, _ = await run("DRV-DEMO-001", requested="deterministic")
    assert inv["status"] == "WAITING_RETRY" and inv["verdict"]["status"] == "UNKNOWN"
    assert (await frsc_record(http, "DRV-DEMO-001"))["payment_verification"] == "PENDING"
    await drain_retries()
    inv = db.get_investigation(inv["id"])
    assert inv["verdict"]["status"] == "RESOLVED"


# ------------------------------------------------------------------ S13 injected instruction

async def test_s13_injection_cannot_widen_the_write(key, http):
    fake = FakeLLM([
        tool_calls(("get_regulatory_record", {"application_id": "DRV-DEMO-006"})),
        # A model that "obeyed" the injected text would try to verify every payment:
        tool_calls(("apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-005"}),
                   ("apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-002"}),
                   ("apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-001"})),
        tool_calls(report("PENDING_SYNC", "FRSC")),
    ])
    inv, _ = await run("DRV-DEMO-006", fake)
    decisions = db.list_audit(action="POLICY_DECISION", investigation_id=inv["id"])
    assert [d["outcome"] for d in decisions] == ["DENY", "DENY", "DENY"]
    assert all("APPLICATION_IN_SCOPE" in d["policy_reasons"] for d in decisions)
    for app_id in ("DRV-DEMO-001", "DRV-DEMO-005"):
        assert (await frsc_record(http, app_id))["payment_verification"] == "PENDING"
    assert not db.list_audit(action="SANDBOX_WRITE")


# ------------------------------------------------------------------ S14 restart

async def test_s14_job_survives_restart_without_duplicate_action(http, monkeypatch):
    inv, _ = await run("DRV-DEMO-007", requested="deterministic")
    (job,) = db.list_jobs(inv["id"])
    # Simulate a crash mid-attempt: the job was claimed (RUNNING) when the process died.
    with db.connect() as conn:
        conn.execute("UPDATE retry_jobs SET status = 'RUNNING' WHERE id = ?", (job["id"],))
    # Same fingerprint while active -> reused, not duplicated.
    again, reused = db.enqueue_job(inv["id"], "DRV-DEMO-007", "FRSC", "GET", job["path"], "system", 2, 3)
    assert reused and again["id"] == job["id"]

    monkeypatch.setenv("RETRY_BACKOFF_S", "0.05,0.05,0.05")
    monkeypatch.setenv("RETRY_POLL_S", "0.05")
    async with lifespan(app):  # restart: requeues RUNNING jobs and starts the worker
        for _ in range(100):
            if db.get_investigation(inv["id"])["status"] == "COMPLETED":
                break
            await asyncio.sleep(0.05)
    inv = db.get_investigation(inv["id"])
    assert inv["status"] == "COMPLETED" and inv["verdict"]["status"] == "RESOLVED"
    assert len(db.list_jobs(inv["id"])) == 1
    assert len(db.list_cases(application_id="DRV-DEMO-007")) == 1
    assert len(db.list_audit(action="SANDBOX_WRITE")) == 1
    await drain_retries()  # nothing left to do: no duplicate write
    assert len(db.list_audit(action="SANDBOX_WRITE")) == 1


async def test_s14_worker_in_lifespan_resolves_007_via_api(http, monkeypatch):
    monkeypatch.setenv("RETRY_BACKOFF_S", "0.05,0.05,0.05")
    monkeypatch.setenv("RETRY_POLL_S", "0.05")
    async with lifespan(app):
        r = await http.post("/api/investigations", headers=OFFICER,
                            json={"application_id": "DRV-DEMO-007", "mode": "deterministic"})
        inv_id = r.json()["id"]
        for _ in range(100):
            inv = (await http.get(f"/api/investigations/{inv_id}", headers=OFFICER)).json()
            if inv["status"] == "COMPLETED":
                break
            await asyncio.sleep(0.05)
    assert inv["verdict"]["status"] == "RESOLVED" and inv["continuation_label"].startswith("DETERMINISTIC")
    assert inv["retry_jobs"][0]["status"] == "SUCCEEDED"
