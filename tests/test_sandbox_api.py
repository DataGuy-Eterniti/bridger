"""M2: sandbox agency HTTP API, mounted at /sim inside backend.app."""

from __future__ import annotations

import sqlite3

from backend.app import app, lifespan
from tests.conftest import TOKEN

ENVELOPE_KEYS = {"source", "record_ref", "retrieved_at"}


async def test_health(http):
    r = await http.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


async def test_each_agency_has_its_own_sqlite_file(sandbox):
    for agency, table in (("kwirs", "payments"), ("vio", "inspections"), ("frsc", "applications")):
        path = sandbox / f"sim_{agency}.db"
        assert path.exists()
        conn = sqlite3.connect(path)
        try:
            tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        finally:
            conn.close()
        assert table in tables
        others = {"payments", "inspections", "applications"} - {table}
        assert not (tables & others), f"{agency} DB must not hold other agencies' tables"


async def test_kwirs_by_ref_and_by_application(http):
    r = await http.get("/sim/kwirs/payments/KWIRS-PAY-0001")
    body = r.json()
    assert r.status_code == 200 and ENVELOPE_KEYS <= body.keys()
    assert body["source"] == "KWIRS-SANDBOX" and body["record_ref"] == "KWIRS-PAY-0001"
    (row,) = body["data"]
    assert row == {
        "transaction_ref": "KWIRS-PAY-0001", "application_id": "DRV-DEMO-001", "payer_name": "Tolu Sample",
        "amount_ngn": 13500, "purpose": "DRIVERS_LICENCE_FEE", "status": "CONFIRMED",
        "paid_at": "2026-12-10T09:14:00+01:00",
    }
    r = await http.get("/sim/kwirs/payments", params={"application_id": "DRV-DEMO-002"})
    assert [p["transaction_ref"] for p in r.json()["data"]] == ["KWIRS-PAY-0002"]


async def test_vio_and_frsc_fields(http):
    vio = (await http.get("/sim/vio/inspections", params={"application_id": "DRV-DEMO-001"})).json()
    assert ENVELOPE_KEYS <= vio.keys()
    assert vio["data"][0]["type"] == "DRIVING_COMPETENCY" and vio["data"][0]["status"] == "PASSED"
    frsc = (await http.get("/sim/frsc/applications/DRV-DEMO-001")).json()
    assert ENVELOPE_KEYS <= frsc.keys()
    assert set(frsc["data"]) == {"application_id", "applicant_name", "licence_class", "stage",
                                 "payment_verification", "payment_ref", "payment_amount_ngn", "updated_at", "notes",
                                 "application_type", "licence_number", "licence_status", "licence_expiry"}


async def test_not_found_responses_carry_envelope(http):
    for url in ("/sim/kwirs/payments/KWIRS-PAY-9999", "/sim/frsc/applications/DRV-NOPE"):
        r = await http.get(url)
        assert r.status_code == 404
        assert ENVELOPE_KEYS <= r.json().keys() and r.json()["error"] == "NOT_FOUND"


PATCH_URL = "/sim/frsc/applications/DRV-DEMO-001/payment-verification"
PATCH_BODY = {"status": "VERIFIED", "reason": "KW-IRS confirmed KWIRS-PAY-0001", "actor": "bridger-test"}


async def test_patch_without_token_is_403(http):
    r = await http.patch(PATCH_URL, json=PATCH_BODY)
    assert r.status_code == 403
    r = await http.patch(PATCH_URL, json=PATCH_BODY, headers={"X-Bridger-Service-Token": "wrong"})
    assert r.status_code == 403
    frsc = (await http.get("/sim/frsc/applications/DRV-DEMO-001")).json()["data"]
    assert frsc["payment_verification"] == "PENDING"


async def test_patch_pending_to_verified_then_409_on_repeat(http):
    before = (await http.get("/sim/frsc/applications/DRV-DEMO-001")).json()["data"]
    r = await http.patch(PATCH_URL, json=PATCH_BODY, headers={"X-Bridger-Service-Token": TOKEN})
    assert r.status_code == 200
    after = r.json()["data"]
    assert after["payment_verification"] == "VERIFIED"
    # Only payment_verification and updated_at may change.
    for field in ("stage", "payment_ref", "payment_amount_ngn", "applicant_name", "notes", "licence_class"):
        assert after[field] == before[field]
    r = await http.patch(PATCH_URL, json=PATCH_BODY, headers={"X-Bridger-Service-Token": TOKEN})
    assert r.status_code == 409 and r.json()["error"] == "INVALID_TRANSITION"


async def test_patch_bad_transitions_are_409(http):
    h = {"X-Bridger-Service-Token": TOKEN}
    r = await http.patch(PATCH_URL, json={**PATCH_BODY, "status": "REJECTED"}, headers=h)
    assert r.status_code == 409
    r = await http.patch("/sim/frsc/applications/DRV-DEMO-002/payment-verification", json=PATCH_BODY, headers=h)
    assert r.status_code == 409  # already VERIFIED


async def test_patch_validation_and_unknown_application(http):
    h = {"X-Bridger-Service-Token": TOKEN}
    r = await http.patch(PATCH_URL, json={"status": "VERIFIED"}, headers=h)
    assert r.status_code == 422
    r = await http.patch("/sim/frsc/applications/DRV-NOPE/payment-verification", json=PATCH_BODY, headers=h)
    assert r.status_code == 404


async def test_faults_get_post_and_count(http):
    r = await http.post("/sim/admin/faults", json={"agency": "kwirs", "mode": "http_503", "count": 2})
    assert r.json()["faults"]["kwirs"] == {"mode": "http_503", "remaining": 2}
    codes = [(await http.get("/sim/kwirs/payments/KWIRS-PAY-0001")).status_code for _ in range(3)]
    assert codes == [503, 503, 200]
    assert (await http.get("/sim/admin/faults")).json()["faults"]["kwirs"]["mode"] == "none"
    # Other agencies unaffected by a KW-IRS fault.
    await http.post("/sim/admin/faults", json={"agency": "kwirs", "mode": "http_503", "count": None})
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-001")).status_code == 200


async def test_fault_request_validation(http):
    assert (await http.post("/sim/admin/faults", json={"agency": "nope", "mode": "http_503"})).status_code == 422
    assert (await http.post("/sim/admin/faults", json={"agency": "vio", "mode": "explode"})).status_code == 422


async def test_reset_reseeds_and_clears_faults(http):
    await http.patch(PATCH_URL, json=PATCH_BODY, headers={"X-Bridger-Service-Token": TOKEN})
    await http.post("/sim/admin/faults", json={"agency": "frsc", "mode": "http_503", "count": None})
    r = await http.post("/sim/admin/reset")
    assert r.status_code == 200 and r.json()["seeded"] == {"kwirs": 10, "vio": 8, "frsc": 9}
    frsc = (await http.get("/sim/frsc/applications/DRV-DEMO-001")).json()["data"]
    assert frsc["payment_verification"] == "PENDING"


async def test_startup_auto_seeds_empty_sandbox(tmp_path, monkeypatch, http):
    empty = tmp_path / "fresh"
    monkeypatch.setenv("BRIDGER_DATA_DIR", str(empty))
    assert not (empty / "sim_frsc.db").exists()
    async with lifespan(app):
        pass
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-001")).status_code == 200


async def test_startup_does_not_reseed_non_empty_sandbox(http):
    await http.patch(PATCH_URL, json=PATCH_BODY, headers={"X-Bridger-Service-Token": TOKEN})
    async with lifespan(app):
        pass
    frsc = (await http.get("/sim/frsc/applications/DRV-DEMO-001")).json()["data"]
    assert frsc["payment_verification"] == "VERIFIED"  # state survived a restart


async def test_startup_reseeds_when_seed_file_changed(http, sandbox):
    """An existing sandbox DB seeded from an older seed file is refreshed on startup (new scenarios appear)."""
    from simulations import common
    from simulations.app import ensure_seeded
    with common.connect("kwirs") as conn:
        conn.execute("DELETE FROM payments WHERE application_id = 'DRV-DEMO-010'")
        conn.execute("UPDATE seed_meta SET value = 'old-seed-version'")
    assert (await http.get("/sim/kwirs/payments/KWIRS-PAY-0010")).status_code == 404
    seeded = ensure_seeded()
    assert seeded == {"kwirs": 10}  # only the changed agency is reseeded
    assert (await http.get("/sim/kwirs/payments/KWIRS-PAY-0010")).status_code == 200
    assert ensure_seeded() == {}  # unchanged seed files: nothing reseeded
