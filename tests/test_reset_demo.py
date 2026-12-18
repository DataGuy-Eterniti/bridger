"""scripts/reset_demo.py posts to {SANDBOX_URL}/admin/reset."""

from __future__ import annotations

import httpx

from scripts import reset_demo
from tests.conftest import SIM


def test_reset_demo_calls_admin_reset(capsys):
    seen = []

    def handler(request: httpx.Request):
        seen.append((request.method, str(request.url)))
        return httpx.Response(200, json={"reset": True, "seeded": {"kwirs": 10, "vio": 8, "frsc": 9}})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert reset_demo.main(client) == 0
    assert seen == [("POST", f"{SIM}/admin/reset")]
    assert "reset ok" in capsys.readouterr().out


def test_reset_demo_reports_unreachable(monkeypatch, capsys):
    monkeypatch.setenv("SANDBOX_URL", "http://127.0.0.1:9/sim")
    assert reset_demo.main() == 1
    assert "could not reach" in capsys.readouterr().out
