"""M6: FastAPI serves frontend/dist at / with SPA fallback; /api and /sim are never shadowed."""

from __future__ import annotations

import pytest

from tests.conftest import OFFICER, VIO_USER


@pytest.fixture
def dist(tmp_path, monkeypatch):
    d = tmp_path / "dist"
    (d / "assets").mkdir(parents=True)
    (d / "brand").mkdir()
    (d / "index.html").write_text("<!doctype html><title>Bridger</title><div id=root></div>", encoding="utf-8")
    (d / "assets" / "app.js").write_text("console.log('bridger')", encoding="utf-8")
    (d / "brand" / "favicon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'/>", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("outside dist", encoding="utf-8")
    monkeypatch.setenv("BRIDGER_FRONTEND_DIST", str(d))
    return d


async def test_root_serves_index_html_when_dist_exists(http, dist):
    r = await http.get("/")
    assert r.status_code == 200 and "text/html" in r.headers["content-type"] and "<title>Bridger</title>" in r.text


async def test_spa_fallback_and_static_files(http, dist):
    for path in ("/investigate/INV-123", "/cases/CASE-1", "/track"):
        r = await http.get(path)
        assert r.status_code == 200 and "<div id=root>" in r.text, path
    js = await http.get("/assets/app.js")
    assert js.status_code == 200 and "javascript" in js.headers["content-type"]
    assert (await http.get("/brand/favicon.svg")).headers["content-type"].startswith("image/svg")


async def test_api_and_sim_are_not_shadowed(http, dist):
    assert (await http.get("/api/health")).json()["status"] == "ok"
    assert (await http.get("/api/does-not-exist")).status_code == 404
    assert "<div" not in (await http.get("/api/does-not-exist")).text
    assert (await http.get("/sim/frsc/applications/DRV-DEMO-001")).status_code == 200
    assert (await http.get("/api/metrics", headers=OFFICER)).status_code == 200


async def test_no_path_traversal_out_of_dist(http, dist):
    r = await http.get("/..%2Fsecret.txt")
    assert "outside dist" not in r.text


async def test_missing_dist_gives_build_hint(http, tmp_path, monkeypatch):
    monkeypatch.setenv("BRIDGER_FRONTEND_DIST", str(tmp_path / "nope"))
    r = await http.get("/")
    assert r.status_code == 404 and "npm run build" in r.text


async def test_case_evidence_and_audit_endpoints(http):
    from tests.helpers import run
    inv, _ = await run("DRV-DEMO-005", requested="deterministic")
    case_id = inv["verdict"]["case_id"]
    ev = (await http.get(f"/api/cases/{case_id}/evidence", headers=OFFICER)).json()
    assert ev["comparison"]["conflict_type"] == "AMOUNT_MISMATCH"
    assert ev["kwirs"]["fields"][0]["amount_ngn"] == "13500" and ev["frsc"]["fields"][0]["payment_amount_ngn"] == "15000"
    assert ev["vio"]["outcome"] == "OK" and ev["inspection"]["status"] == "CONFIRMED"
    au = (await http.get(f"/api/cases/{case_id}/audit", headers=OFFICER)).json()["audit_events"]
    assert {"CASE_CREATED", "CASE_ROUTED"} <= {a["action"] for a in au}
    assert (await http.get(f"/api/cases/{case_id}/evidence")).status_code == 401           # signed out
    assert (await http.get(f"/api/cases/{case_id}/evidence", headers=VIO_USER)).status_code == 403  # agency user


async def test_public_stats_are_aggregate_only_and_need_no_sign_in(http):
    from tests.helpers import run
    await run("DRV-DEMO-001", requested="deterministic")
    r = await http.get("/api/public/stats")
    assert r.status_code == 200
    body = r.json()
    assert body["investigations"] == 1 and body["policy_allow"] == 1 and body["simulated"] is True
    assert [a["status"] for a in body["agencies"]] == ["UP", "UP", "UP"]
    text = r.text
    for leak in ("DRV-DEMO", "CASE-", "INV-", "KWIRS-PAY", "token", "cost", "@"):
        assert leak not in text
