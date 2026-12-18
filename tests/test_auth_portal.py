"""M6b: accounts, sessions, rate limiting, agency-scoped portals, VIO endorsement -> re-verification."""

from __future__ import annotations

import pytest

from backend.database import db
from backend.security import auth
from tests.conftest import DEMO_PASSWORD, FRSC_USER, KWIRS_USER, OFFICER, VIO_USER
from tests.helpers import frsc_record, run

PW = "correct-horse-battery"


async def signup(http, email="new.officer@example.test", agency="FRSC", password=PW, name="New Officer"):
    return await http.post("/api/auth/signup", json={"name": name, "email": email, "password": password,
                                                     "agency": agency})


# ------------------------------------------------------------------ accounts and sessions

async def test_signup_login_me_logout(http):
    r = await signup(http, email="  New.Officer@Example.TEST ")
    assert r.status_code == 201 and r.json()["user"]["email"] == "new.officer@example.test"
    assert auth.COOKIE in r.cookies
    assert (await http.get("/api/auth/me")).json()["user"]["agency"] == "FRSC"  # signed in by signup
    assert (await http.post("/api/auth/logout")).status_code == 200
    assert (await http.get("/api/auth/me")).status_code == 401
    r = await http.post("/api/auth/login", json={"email": "NEW.officer@example.test", "password": PW})
    assert r.status_code == 200 and r.json()["user"]["name"] == "New Officer"
    me = (await http.get("/api/auth/me")).json()["user"]
    assert me["agency_name"] == "FRSC" and "password_hash" not in me
    actions = [a["action"] for a in db.list_audit()]
    assert actions == ["ACCOUNT_CREATED", "LOGOUT", "LOGIN"]


async def test_password_stored_as_salted_scrypt():
    user = auth.signup("A", "a@example.test", PW, "VIO")
    stored = db.get_user(user.id)["password_hash"]
    assert stored.startswith("scrypt$") and PW not in stored
    other = auth.hash_password(PW)
    assert other != stored  # per-user salt
    assert auth.verify_password(PW, stored) and not auth.verify_password(PW + "x", stored)


@pytest.mark.parametrize("payload,message", [
    ({"password": "short"}, "at least 10"),
    ({"email": "not-an-email"}, "valid email"),
    ({"agency": "MVAA"}, "workspace"),
    ({"email": "vio@bridger.demo"}, "Try signing in"),  # existing account: no "email taken" oracle beyond this
])
async def test_signup_validation(http, payload, message):
    body = {"name": "X", "email": "x@example.test", "password": PW, "agency": "VIO", **payload}
    r = await http.post("/api/auth/signup", json=body)
    assert r.status_code == 400 and message in r.json()["detail"]["message"]


async def test_wrong_password_and_unknown_email_get_the_same_generic_error(http):
    a = await http.post("/api/auth/login", json={"email": "vio@bridger.demo", "password": "wrong-password!"})
    b = await http.post("/api/auth/login", json={"email": "nobody@example.test", "password": "wrong-password!"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json() == {"detail": {"error": "LOGIN_FAILED", "message": "Email or password is incorrect."}}
    assert auth.COOKIE not in a.cookies


async def test_demo_accounts_can_sign_in(http):
    listing = (await http.get("/api/auth/demo-accounts")).json()
    assert listing["label"] == "Sandbox accounts · synthetic data" and listing["password"] == DEMO_PASSWORD
    for acc in listing["accounts"]:
        r = await http.post("/api/auth/login", json={"email": acc["email"], "password": DEMO_PASSWORD})
        assert r.status_code == 200 and r.json()["user"]["agency"] == acc["agency"]


async def test_login_rate_limit_5_failures_per_5_minutes(http):
    for _ in range(5):
        r = await http.post("/api/auth/login", json={"email": "vio@bridger.demo", "password": "wrong-password!"})
        assert r.status_code == 401
    r = await http.post("/api/auth/login", json={"email": "vio@bridger.demo", "password": DEMO_PASSWORD})
    assert r.status_code == 429 and int(r.headers["Retry-After"]) > 0  # even the right password is blocked
    # Another account from the same client is unaffected.
    assert (await http.post("/api/auth/login", json={"email": "frsc@bridger.demo",
                                                     "password": DEMO_PASSWORD})).status_code == 200
    assert db.list_audit(action="LOGIN_RATE_LIMITED")


def test_rate_limit_window_expires():
    for i in range(5):
        assert auth.authenticate("vio@bridger.demo", "bad-password!", "1.2.3.4", now=1000.0 + i) is None
    with pytest.raises(auth.RateLimited):
        auth.authenticate("vio@bridger.demo", DEMO_PASSWORD, "1.2.3.4", now=1010.0)
    assert auth.authenticate("vio@bridger.demo", DEMO_PASSWORD, "1.2.3.4", now=1000.0 + 301) is not None


async def test_session_expiry(http):
    assert (await http.get("/api/auth/me", headers=VIO_USER)).status_code == 200
    with db.connect() as conn:
        conn.execute("UPDATE sessions SET expires_at = 0")
    assert (await http.get("/api/auth/me", headers=VIO_USER)).status_code == 401
    assert (await http.get("/api/portal/cases", headers=VIO_USER)).status_code == 401


async def test_cookie_flags(http):
    r = await http.post("/api/auth/login", json={"email": "ops@bridger.demo", "password": DEMO_PASSWORD})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "max-age=28800" in cookie
    assert "secure" not in cookie  # local/test host; Secure is set for any non-local host


def test_secure_cookie_for_public_host():
    from starlette.requests import Request
    def req(host, scheme="http", proto=None):
        headers = [(b"host", host.encode())] + ([(b"x-forwarded-proto", proto.encode())] if proto else [])
        return Request({"type": "http", "scheme": scheme, "server": (host, 80), "path": "/", "headers": headers})
    assert auth._secure(req("bridger.hf.space")) is True
    assert auth._secure(req("localhost")) is False
    assert auth._secure(req("localhost", proto="https")) is True


async def test_raw_session_token_is_never_stored(http):
    r = await http.post("/api/auth/login", json={"email": "ops@bridger.demo", "password": DEMO_PASSWORD})
    token = r.cookies[auth.COOKIE]
    with db.connect() as conn:
        stored = [row[0] for row in conn.execute("SELECT token_hash FROM sessions").fetchall()]
    assert token not in stored and auth._token_hash(token) in stored


# ------------------------------------------------------------------ workspace separation

async def test_ops_workspace_and_portals_are_separate(http):
    assert (await http.get("/api/cases", headers=OFFICER)).status_code == 200
    assert (await http.get("/api/cases", headers=VIO_USER)).status_code == 403
    assert (await http.get("/api/portal/summary", headers=OFFICER)).status_code == 403  # ops has its own workspace
    assert (await http.get("/api/portal/summary")).status_code == 401
    assert (await http.post("/api/portal/vio/endorsements", headers=FRSC_USER,
                            json={"application_id": "DRV-DEMO-003", "certificate_ref": "VIO-CERT-0003"})).status_code == 403


async def test_vio_user_cannot_read_frsc_cases_or_decide_their_approvals(http):
    inv, _ = await run("DRV-DEMO-005", requested="deterministic")  # AMOUNT_MISMATCH case -> FRSC, approval requested
    case_id = inv["verdict"]["case_id"]
    assert db.get_case(case_id)["assigned_agency"] == "FRSC"
    assert (await http.get(f"/api/portal/cases/{case_id}", headers=VIO_USER)).status_code == 403
    assert (await http.get("/api/portal/cases", headers=VIO_USER)).json()["cases"] == []
    (auth_row,) = db.list_authorisations("PENDING")
    r = await http.post(f"/api/portal/approvals/{auth_row['id']}", headers=VIO_USER, json={"decision": "approve"})
    assert r.status_code == 403
    assert (await http.post(f"/api/portal/cases/{case_id}/acknowledge", headers=KWIRS_USER, json={})).status_code == 403
    rejections = db.list_audit(action="SECURITY_REJECTION")
    assert {r["agency"] for r in rejections} == {"VIO", "KWIRS"} and all(r["user_id"] for r in rejections)
    # The owning agency can.
    detail = (await http.get(f"/api/portal/cases/{case_id}", headers=FRSC_USER)).json()
    assert detail["your_system_record"]["agency"] == "FRSC"
    assert detail["your_system_record"]["fields"][0]["payment_amount_ngn"] == "15000"
    r = await http.post(f"/api/portal/approvals/{auth_row['id']}", headers=FRSC_USER,
                        json={"decision": "deny", "note": "Amount to be corrected at source"})
    assert r.status_code == 200 and r.json()["status"] == "DENIED"
    (decision,) = db.list_audit(action="AUTHORISATION_DENIED")
    assert decision["agency"] == "FRSC" and decision["user_id"] == db.get_user_by_email("frsc@bridger.demo")["id"]
    assert (await frsc_record(http, "DRV-DEMO-005"))["payment_amount_ngn"] == 15000  # nothing changed in FRSC


async def test_acknowledge_records_history_and_audit(http):
    inv, _ = await run("DRV-DEMO-004", requested="deterministic")  # DUPLICATE_REFERENCE -> KWIRS
    case_id = inv["verdict"]["case_id"]
    r = await http.post(f"/api/portal/cases/{case_id}/acknowledge", headers=KWIRS_USER, json={"note": "Looking into it"})
    assert r.status_code == 200
    history = db.get_case(case_id, with_history=True)["history"]
    assert "Acknowledged by Demo KW-IRS Officer (KWIRS): Looking into it" in history[-1]["note"]
    (ack,) = db.list_audit(action="CASE_ACKNOWLEDGED")
    assert ack["agency"] == "KWIRS" and ack["user_id"]


async def test_portal_summary_and_activity_are_scoped(http):
    await run("DRV-DEMO-001", requested="deterministic")  # touches all three agencies; FRSC write
    await run("DRV-DEMO-003", requested="deterministic")  # case routed to VIO
    frsc = (await http.get("/api/portal/summary", headers=FRSC_USER)).json()
    vio = (await http.get("/api/portal/summary", headers=VIO_USER)).json()
    assert frsc["automation_today"]["policy_guarded_writes"] == 1 and vio["automation_today"]["policy_guarded_writes"] == 0
    assert frsc["cases"]["resolved"] == 1 and vio["cases"]["escalated"] == 1
    assert frsc["sandbox_health"]["status"] == "UP"
    vio_feed = (await http.get("/api/portal/activity", headers=VIO_USER)).json()["events"]
    assert vio_feed and all(e["tool"] in ("get_inspection_status", "get_workflow_status", "reverify_records",
                                          "route_case_to_agency", "create_resolution_case") for e in vio_feed)
    assert not any(e["tool"] == "apply_authorised_sandbox_reconciliation" for e in vio_feed)
    frsc_feed = (await http.get("/api/portal/activity", headers=FRSC_USER)).json()["events"]
    assert any(e["tool"] == "apply_authorised_sandbox_reconciliation" and e["outcome"] == "APPLIED" for e in frsc_feed)
    later = (await http.get("/api/portal/activity", headers=FRSC_USER, params={"after": frsc_feed[-1]["id"]})).json()
    assert later["events"] == []


# ------------------------------------------------------------------ VIO endorsement -> re-verification (DRV-DEMO-003)

async def test_vio_endorsement_resolves_missing_endorsement_case(http):
    inv, _ = await run("DRV-DEMO-003", requested="deterministic")
    case_id = inv["verdict"]["case_id"]
    assert db.get_case(case_id)["status"] == "ESCALATED"
    r = await http.post("/api/portal/vio/endorsements", headers=VIO_USER,
                        json={"application_id": "drv-demo-003", "certificate_ref": "VIO-CERT-0003",
                              "note": "Road test passed"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["inspection"]["status"] == "PASSED" and body["inspection"]["certificate_ref"] == "VIO-CERT-0003"
    assert body["reverification"]["cases_resolved"] == [case_id]
    assert body["reverification"]["verdict"]["status"] == "RESOLVED"
    assert body["reverification"]["verdict"]["agrees_with_deterministic_check"] is True
    case = db.get_case(case_id, with_history=True)
    assert case["status"] == "RESOLVED" and case["resolved_by"] == "officer"  # not counted as autonomous
    assert db.get_tracked_stage("DRV-DEMO-003")["tracked_stage"] == "BIOMETRIC_CAPTURE — awaiting FRSC"
    (rec,) = db.list_audit(action="VIO_ENDORSEMENT_RECORDED")
    assert rec["outcome"] == "OK" and rec["agency"] == "VIO" and rec["user_id"]
    vio = (await http.get("/sim/vio/inspections", params={"application_id": "DRV-DEMO-003"})).json()["data"]
    assert [i["status"] for i in vio] == ["PASSED"]
    citizen = (await http.get("/api/citizen/applications/DRV-DEMO-003")).json()  # public
    assert citizen["case"]["status"] == "RESOLVED" and citizen["blocking_step"] is None
    # Recording it twice is refused by the VIO system (idempotent, audited).
    again = await http.post("/api/portal/vio/endorsements", headers=VIO_USER,
                            json={"application_id": "DRV-DEMO-003", "certificate_ref": "VIO-CERT-0003"})
    assert again.status_code == 409
    assert [a["outcome"] for a in db.list_audit(action="VIO_ENDORSEMENT_RECORDED")] == ["OK", "REJECTED"]
    m = (await http.get("/api/metrics", headers=OFFICER)).json()
    assert m["autonomous_resolutions"] == 0 and m["cases_resolved"] == 1


async def test_vio_sandbox_write_requires_service_token(http):
    r = await http.post("/sim/vio/inspections", json={"application_id": "DRV-DEMO-003",
                                                     "certificate_ref": "VIO-CERT-9", "officer": "x"})
    assert r.status_code == 403
    assert (await http.get("/sim/vio/inspections", params={"application_id": "DRV-DEMO-003"})).json()["data"] == []


async def test_endorsement_input_validation(http):
    r = await http.post("/api/portal/vio/endorsements", headers=VIO_USER,
                        json={"application_id": "DRV-DEMO-003", "certificate_ref": "FAKE-1"})
    assert r.status_code == 422


async def test_citizen_tracker_is_public(http):
    assert (await http.get("/api/citizen/applications/DRV-DEMO-001")).status_code == 200


# ------------------------------------------------------------------ public demo: Ops sign-up is invite-only

async def test_public_demo_rejects_ops_signup(http, monkeypatch):
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "true")
    r = await signup(http, email="would-be-ops@example.test", agency="BRIDGER_OPS")
    assert r.status_code == 403
    assert r.json()["detail"] == {"error": "INVITE_ONLY", "message": "Operations accounts are invite-only on the public demo"}
    assert db.get_user_by_email("would-be-ops@example.test") is None and auth.COOKIE not in r.cookies
    (rejected,) = db.list_audit(action="SIGNUP_REJECTED")
    assert rejected["policy_reasons"] == ["OPS_INVITE_ONLY"]
    # Agency workspaces stay open.
    for agency in ("KWIRS", "VIO", "FRSC"):
        assert (await signup(http, email=f"{agency.lower()}.officer@example.test", agency=agency)).status_code == 201
    listing = (await http.get("/api/auth/agencies")).json()
    assert [a["id"] for a in listing["agencies"]] == ["KWIRS", "VIO", "FRSC"] and listing["ops_invite_only"] is True


async def test_public_demo_keeps_seeded_ops_account_working(http, monkeypatch):
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "true")
    r = await http.post("/api/auth/login", json={"email": "ops@bridger.demo", "password": DEMO_PASSWORD})
    assert r.status_code == 200 and r.json()["user"]["agency"] == "BRIDGER_OPS"
    assert (await http.get("/api/metrics")).status_code == 200


async def test_ops_signup_allowed_when_not_public_demo(http, monkeypatch):
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "false")
    r = await signup(http, email="local-ops@example.test", agency="BRIDGER_OPS")
    assert r.status_code == 201 and r.json()["user"]["agency"] == "BRIDGER_OPS"
    listing = (await http.get("/api/auth/agencies")).json()
    assert [a["id"] for a in listing["agencies"]] == ["BRIDGER_OPS", "KWIRS", "VIO", "FRSC"]
    assert listing["ops_invite_only"] is False
