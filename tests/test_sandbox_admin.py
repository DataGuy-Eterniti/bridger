"""Public-demo safety: fault injection locked, reset rate-limited, profiles armed on seed."""

from __future__ import annotations


async def test_faults_endpoint_is_403_in_public_demo(http, monkeypatch):
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "true")
    r = await http.post("/sim/admin/faults", json={"agency": "frsc", "mode": "http_503", "count": None})
    assert r.status_code == 403 and r.json()["error"] == "FORBIDDEN"
    assert (await http.get("/sim/admin/faults")).status_code == 403
    # Nothing was injected: FRSC still answers.
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-001")).status_code == 200


async def test_faults_endpoint_works_locally(http):
    r = await http.post("/sim/admin/faults", json={"agency": "vio", "mode": "http_503", "count": 1})
    assert r.status_code == 200
    assert {p["record_ref"] for p in r.json()["profiles"]} == {"DRV-DEMO-007", "DRV-DEMO-008"}


async def test_reset_rate_limited_to_once_per_10s(http):
    assert (await http.post("/sim/admin/reset")).status_code == 200
    r = await http.post("/sim/admin/reset")
    assert r.status_code == 429 and r.json()["error"] == "RATE_LIMITED"
    assert int(r.headers["Retry-After"]) >= 1


async def test_reset_allowed_again_after_interval(http, monkeypatch):
    from simulations import app as sim_module
    clock = [1000.0]
    monkeypatch.setattr(sim_module.time, "monotonic", lambda: clock[0])
    assert (await http.post("/sim/admin/reset")).status_code == 200
    clock[0] += 9.9
    assert (await http.post("/sim/admin/reset")).status_code == 429
    clock[0] += 0.2
    assert (await http.post("/sim/admin/reset")).status_code == 200


async def test_reset_still_available_in_public_demo(http, monkeypatch):
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "true")
    assert (await http.post("/sim/admin/reset")).status_code == 200


async def test_profiles_armed_on_startup_even_when_db_not_empty(http):
    from backend.app import app, lifespan
    from simulations import common
    common.clear_faults()  # simulate a fresh process: profiles live in memory only
    async with lifespan(app):
        pass
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-008")).status_code == 503


async def test_missing_service_token_gets_ephemeral_one_and_sync_works(http, monkeypatch):
    from backend.app import app, lifespan
    from tests.helpers import run
    monkeypatch.delenv("SANDBOX_SERVICE_TOKEN", raising=False)
    async with lifespan(app):
        import os
        assert len(os.environ["SANDBOX_SERVICE_TOKEN"]) >= 32
        inv, _ = await run("DRV-DEMO-001", requested="deterministic")
    assert inv["verdict"]["status"] == "RESOLVED"


async def test_configured_service_token_is_kept(monkeypatch):
    from backend.app import ensure_service_token
    monkeypatch.setenv("SANDBOX_SERVICE_TOKEN", "configured")
    assert ensure_service_token() is False
    import os
    assert os.environ["SANDBOX_SERVICE_TOKEN"] == "configured"
