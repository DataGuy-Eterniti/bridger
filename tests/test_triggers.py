"""M6e: event-triggered investigations (VIO roadside, citizen report, stalled-workflow monitor)."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from backend.api import triggers
from backend.app import app
from backend.database import db, usage
from tests.conftest import FRSC_USER, OFFICER, VIO_USER
from tests.fake_llm import FakeLLM, report, tool_calls
from tests.helpers import frsc_record

LEAKS = ("KWIRS-PAY", "Renewal-Sample", "10500", "10,500", "amount", "payer", "NGN")


# ------------------------------------------------------------------ DRV-DEMO-010 renewal, FRSC's own rule

async def test_frsc_renewal_rule_belongs_to_frsc_not_bridger(http):
    """The PATCH Bridger sends only asks for payment VERIFIED; FRSC itself then sets the licence VALID."""
    from tests.conftest import TOKEN
    before = await frsc_record(http, "DRV-DEMO-010")
    assert (before["application_type"], before["licence_status"]) == ("RENEWAL", "RENEWAL_PENDING")
    r = await http.patch("/sim/frsc/applications/DRV-DEMO-010/payment-verification",
                         headers={"X-Bridger-Service-Token": TOKEN},
                         json={"status": "VERIFIED", "reason": "test", "actor": "test"})
    after = r.json()["data"]
    assert after["payment_verification"] == "VERIFIED" and after["licence_status"] == "VALID"
    assert after["licence_expiry"] > "2029-01-01"
    # A NEW (non-renewal) application never gets a licence status change.
    await http.patch("/sim/frsc/applications/DRV-DEMO-001/payment-verification",
                     headers={"X-Bridger-Service-Token": TOKEN}, json={"status": "VERIFIED", "reason": "t", "actor": "t"})
    assert (await frsc_record(http, "DRV-DEMO-001"))["licence_status"] == "NOT_ISSUED"


async def test_frsc_licence_lookup_and_work_queue(http):
    r = await http.get("/sim/frsc/licences/KW-LIC-0010")
    assert r.status_code == 200 and r.json()["data"]["application_id"] == "DRV-DEMO-010"
    assert (await http.get("/sim/frsc/licences/KW-LIC-9999")).status_code == 404
    queue = (await http.get("/sim/frsc/applications", params={"stage": "PAYMENT_VERIFICATION",
                                                              "payment_verification": "PENDING"})).json()["data"]
    assert {a["application_id"] for a in queue} >= {"DRV-DEMO-001", "DRV-DEMO-010"}
    assert all(a["payment_verification"] == "PENDING" for a in queue)


# ------------------------------------------------------------------ Trigger A: VIO roadside

async def test_vio_roadside_on_010_end_to_end(http):
    r = await http.post("/api/portal/vio/verifications", headers=VIO_USER,
                        json={"query": "kw-lic-0010", "note": "Roadside check, Ilorin ring road"})
    assert r.status_code == 202, r.text
    started = r.json()
    assert started["application_id"] == "DRV-DEMO-010" and started["joined_existing_investigation"] is False

    res = await http.get(f"/api/portal/vio/verifications/{started['request_id']}", headers=VIO_USER)
    assert res.status_code == 200
    body = res.json()
    assert body["done"] is True and body["trigger"] == "VIO_ROADSIDE"
    result = body["result"]
    assert result["renewal_payment_confirmed"] is True and result["records_agree_across_agencies"] is True
    assert result["licence"]["licence_status"] == "VALID" and result["licence"]["licence_expiry"] > "2029-01-01"
    assert result["case"]["status"] == "RESOLVED" and result["time_taken_ms"] >= 0
    assert [s["label"] for s in body["progress"]][0] == "Checked the FRSC licence record"
    text = json.dumps(body)
    for leak in LEAKS:  # data minimisation: VIO never sees KW-IRS payer details, references or amounts
        assert leak not in text, leak
    for word in ("fine", "offence", "offense", "penalty", "arrest"):  # no enforcement wording
        assert word not in text.lower()

    inv = db.get_investigation(started["investigation_id"])
    assert (inv["trigger"], inv["trigger_actor"], inv["trigger_ref"]) == ("VIO_ROADSIDE", "vio@bridger.demo",
                                                                         started["request_id"])
    assert inv["verdict"]["status"] == "RESOLVED"
    actions = {(a["action"], a["trigger"]) for a in db.list_audit()}
    assert {("VERIFICATION_REQUESTED", "VIO_ROADSIDE"), ("INVESTIGATION_STARTED", "VIO_ROADSIDE"),
            ("POLICY_DECISION", "VIO_ROADSIDE"), ("SANDBOX_WRITE", "VIO_ROADSIDE")} <= actions
    (req_audit,) = db.list_audit(action="VERIFICATION_REQUESTED")
    assert req_audit["agency"] == "VIO" and req_audit["user_id"]
    # Bridger never set the licence status: FRSC's own history shows its rule did.
    assert (await frsc_record(http, "DRV-DEMO-010"))["licence_status"] == "VALID"
    # The VIO activity feed shows the triggered run with its trigger chip.
    feed = (await http.get("/api/portal/activity", headers=VIO_USER)).json()["events"]
    assert any(e["application_id"] == "DRV-DEMO-010" and e["trigger"] == "VIO_ROADSIDE" for e in feed)


async def test_vio_roadside_with_scripted_ai_model(http, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key-not-real")
    app.state.llm_client = FakeLLM([
        tool_calls(("get_licence_application", {"application_id": "DRV-DEMO-010"})),
        tool_calls(("compare_identifiers", {"application_id": "DRV-DEMO-010"})),
        tool_calls(("apply_authorised_sandbox_reconciliation", {"application_id": "DRV-DEMO-010"})),
        tool_calls(("reverify_records", {"application_id": "DRV-DEMO-010"})),
        tool_calls(report("RESOLVED", "NONE")),
    ])
    r = await http.post("/api/portal/vio/verifications", headers=VIO_USER, json={"query": "DRV-DEMO-010"})
    inv = db.get_investigation(r.json()["investigation_id"])
    assert inv["mode"] == "LLM" and inv["verdict"]["status"] == "RESOLVED" and inv["trigger"] == "VIO_ROADSIDE"


async def test_vio_roadside_access_and_validation(http):
    assert (await http.post("/api/portal/vio/verifications", headers=FRSC_USER, json={"query": "KW-LIC-0010"})).status_code == 403
    assert (await http.post("/api/portal/vio/verifications", json={"query": "KW-LIC-0010"})).status_code == 401
    assert (await http.post("/api/portal/vio/verifications", headers=VIO_USER, json={"query": "KW-LIC-0404"})).status_code == 404
    assert (await http.post("/api/portal/vio/verifications", headers=VIO_USER, json={"query": "../../admin"})).status_code == 422
    assert (await http.get("/api/portal/vio/verifications/REQ-NOPE", headers=VIO_USER)).status_code == 404


async def test_trigger_joins_investigation_already_in_progress(http):
    running = db.create_investigation("DRV-DEMO-010", "llm", "LLM", False, None, None, trigger="OPS_MANUAL",
                                      trigger_actor="ops@bridger.demo")
    r = await http.post("/api/portal/vio/verifications", headers=VIO_USER, json={"query": "KW-LIC-0010"})
    assert r.json()["investigation_id"] == running and r.json()["joined_existing_investigation"] is True
    assert len(db.list_investigations(application_id="DRV-DEMO-010")) == 1
    assert db.list_audit(action="INVESTIGATION_REUSED")


# ------------------------------------------------------------------ Trigger B: citizen report

async def test_citizen_report_plain_outcome(http):
    r = await http.post("/api/citizen/applications/drv-demo-001/reports", json={"reason": "PAID_SHOWS_PENDING"})
    assert r.status_code == 202 and r.json()["status"] == "CHECKING"
    out = (await http.get(f"/api/citizen/reports/{r.json()['report_id']}")).json()
    assert out["status"] == "DONE" and "biometric capture" in out["message"] and out["case"]["status"] == "RESOLVED"
    assert set(out) == {"report_id", "status", "message", "case"}
    for leak in ("KWIRS-PAY", "13500", "INV-", "Tolu", "evidence", "tool"):
        assert leak not in json.dumps(out)
    inv = db.latest_investigation("DRV-DEMO-001")
    assert (inv["trigger"], inv["trigger_actor"]) == ("CITIZEN_REPORT", "citizen")
    (rec,) = db.list_audit(action="CITIZEN_REPORT_RECEIVED")
    assert rec["trigger"] == "CITIZEN_REPORT" and "I paid but it shows pending" in rec["detail"]


async def test_citizen_report_rate_limit_3_per_10_minutes(http):
    for _ in range(3):
        assert (await http.post("/api/citizen/applications/DRV-DEMO-002/reports",
                                json={"reason": "PAID_SHOWS_PENDING"})).status_code == 202
    r = await http.post("/api/citizen/applications/DRV-DEMO-002/reports", json={"reason": "PAID_SHOWS_PENDING"})
    assert r.status_code == 429 and "try again" in r.json()["detail"]["message"]
    assert db.list_audit(action="CITIZEN_REPORT_RATE_LIMITED")
    with db.connect() as conn:  # the raw IP is never stored, only a salted hash
        stored = {row[0] for row in conn.execute("SELECT client_hash FROM trigger_requests").fetchall()}
    assert all(h and "." not in h and "127.0.0.1" not in h for h in stored)


async def test_citizen_report_counts_toward_llm_cap_then_falls_back(http, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key-not-real")
    monkeypatch.setenv("DEMO_MAX_LLM_INVESTIGATIONS", "1")
    app.state.llm_client = FakeLLM([tool_calls(report("VERIFIED", "NONE"))])
    r1 = await http.post("/api/citizen/applications/DRV-DEMO-002/reports", json={"reason": "PAID_SHOWS_PENDING"})
    first = db.get_investigation(db.get_trigger_request(r1.json()["report_id"])["investigation_id"])
    assert first["mode"] == "LLM" and usage.llm_investigations() == 1  # counted toward the cap
    r2 = await http.post("/api/citizen/applications/DRV-DEMO-002/reports", json={"reason": "PAID_SHOWS_PENDING"})
    second = db.get_investigation(db.get_trigger_request(r2.json()["report_id"])["investigation_id"])
    assert second["mode"] == "DETERMINISTIC_FALLBACK" and second["fallback_reason"] == "DEMO_LIMIT_REACHED"
    assert second["verdict"]["label"] == "DETERMINISTIC FALLBACK — not AI inference"


async def test_citizen_report_validation(http):
    assert (await http.post("/api/citizen/applications/DRV-NOPE-9/reports", json={"reason": "PAID_SHOWS_PENDING"})).status_code == 404
    assert (await http.post("/api/citizen/applications/DRV-DEMO-001/reports", json={"reason": "FREE_TEXT"})).status_code == 422
    assert (await http.get("/api/citizen/reports/REQ-NOPE")).status_code == 404


# ------------------------------------------------------------------ Trigger C: monitor

async def test_monitor_off_by_default_and_ops_only(http):
    assert triggers.monitor_enabled() is False
    assert (await http.get("/api/monitor", headers=OFFICER)).json()["enabled"] is False
    assert (await http.post("/api/monitor", headers=VIO_USER, json={"enabled": True})).status_code == 403
    r = await http.post("/api/monitor", headers=OFFICER, json={"enabled": True})
    assert r.json()["enabled"] is True and triggers.monitor_enabled() is True
    assert db.list_audit(action="MONITOR_ENABLED")[0]["trigger"] == "MONITOR"


async def test_monitor_scan_limits_and_dedup(http):
    when = datetime(2026, 12, 20, tzinfo=timezone.utc)
    first = await triggers.run_monitor_scan(app.state, now=when)
    started1 = {s["application_id"] for s in first["started"]}
    assert len(started1) == 3 and first["stalled"] >= 6
    for item in first["started"]:
        inv = db.get_investigation(item["investigation_id"])
        assert (inv["trigger"], inv["trigger_actor"]) == ("MONITOR", "monitor")
    second = await triggers.run_monitor_scan(app.state, now=when)
    started2 = {s["application_id"] for s in second["started"]}
    assert not (started1 & started2)  # nothing restarted
    for app_id, why in second["skipped"].items():
        assert why in ("open case", "investigation in progress", "checked recently", "scan limit (next scan)")
    # Applications with an open case are never re-investigated by the monitor (deduplicated by open case).
    with_open_case = [a for a in second["skipped"] if db.active_cases(a)]
    assert with_open_case, "expected at least one stalled application with an open case"
    assert all(second["skipped"][a] == "open case" for a in with_open_case)
    assert not (set(with_open_case) & started2)
    assert len(db.list_audit(action="MONITOR_TRIGGERED")) == len(started1) + len(started2)
    m = (await http.get("/api/metrics", headers=OFFICER)).json()
    assert m["investigations_by_trigger"]["MONITOR"] == len(started1) + len(started2)


async def test_monitor_scan_endpoint(http):
    r = await http.post("/api/monitor/scan", headers=OFFICER)
    assert r.status_code == 200 and len(r.json()["started"]) <= 3
    assert (await http.get("/api/monitor", headers=OFFICER)).json()["last_scan"]["started"] == r.json()["started"]


async def test_ops_manual_trigger_recorded(http):
    r = await http.post("/api/investigations", headers=OFFICER, json={"application_id": "DRV-DEMO-002", "mode": "deterministic"})
    inv = (await http.get(f"/api/investigations/{r.json()['id']}", headers=OFFICER)).json()
    assert (inv["trigger"], inv["trigger_actor"]) == ("OPS_MANUAL", "ops@bridger.demo")
    started = [a for a in db.list_audit(action="INVESTIGATION_STARTED") if a["investigation_id"] == r.json()["id"]]
    assert started[0]["trigger"] == "OPS_MANUAL"


@pytest.mark.parametrize("trigger", ["BOGUS"])
def test_unknown_trigger_rejected(trigger):
    with pytest.raises(ValueError):
        db.create_investigation("DRV-DEMO-001", "llm", "LLM", False, None, None, trigger=trigger)
