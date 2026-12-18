"""M4: /api/investigations, events polling, metrics, restart handling, CLI formatting."""

from __future__ import annotations

from backend.app import app, lifespan
from backend.database import db
from tests.fake_llm import FakeLLM, report, tool_calls

from tests.conftest import OFFICER  # session cookie for ops@bridger.demo


async def test_post_deterministic_and_poll(http):
    r = await http.post("/api/investigations", headers=OFFICER, json={"application_id": "drv-demo-001", "mode": "deterministic"})
    assert r.status_code == 202
    body = r.json()
    assert body["id"].startswith("INV-") and body["application_id"] == "DRV-DEMO-001"
    assert body["mode"] == "DETERMINISTIC_FALLBACK"
    assert body["mode_label"] == "DETERMINISTIC FALLBACK — not AI inference"

    inv = (await http.get(f"/api/investigations/{body['id']}", headers=OFFICER)).json()
    assert inv["status"] == "COMPLETED" and inv["verdict"]["status"] == "RESOLVED"
    events = (await http.get(f"/api/investigations/{body['id']}/events", headers=OFFICER)).json()["events"]
    assert events and events[0]["type"] == "DECISION"
    later = (await http.get(f"/api/investigations/{body['id']}/events", headers=OFFICER, params={"after": 5})).json()["events"]
    assert [e["seq"] for e in later] == [e["seq"] for e in events if e["seq"] > 5]


async def test_post_llm_without_key_falls_back_labelled(http):
    r = await http.post("/api/investigations", headers=OFFICER, json={"application_id": "DRV-DEMO-002"})
    assert r.json()["mode"] == "DETERMINISTIC_FALLBACK" and r.json()["fallback_reason"] == "MODEL_ACCESS_DENIED"
    inv = (await http.get(f"/api/investigations/{r.json()['id']}", headers=OFFICER)).json()
    assert inv["status"] == "COMPLETED" and inv["verdict"]["status"] == "VERIFIED"


async def test_post_llm_with_fake_model(http, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key-not-real")
    app.state.llm_client = FakeLLM([tool_calls(("compare_identifiers", {"application_id": "DRV-DEMO-005"})),
                                    tool_calls(report("CONFLICT", "FRSC"))])
    r = await http.post("/api/investigations", headers=OFFICER, json={"application_id": "DRV-DEMO-005", "mode": "llm"})
    assert r.json()["mode"] == "LLM" and r.json()["model"] == "anthropic/claude-haiku-5.5"
    inv = (await http.get(f"/api/investigations/{r.json()['id']}", headers=OFFICER)).json()
    assert inv["verdict"]["status"] == "CONFLICT" and inv["mode_label"] == "AI investigation (LLM tool calling)"

    m = (await http.get("/api/metrics", headers=OFFICER)).json()
    assert m["investigations_total"] == 1 and m["llm_investigations_used"] == 1
    assert m["model_turns"] == 2 and m["total_tokens"] == 240 and m["tool_calls"] == 2
    assert m["source"].startswith("counted from data/bridger.db")


async def test_validation_and_404(http):
    assert (await http.post("/api/investigations", headers=OFFICER, json={"application_id": "../../etc"})).status_code == 422
    assert (await http.post("/api/investigations", headers=OFFICER, json={"application_id": "DRV-DEMO-001",
                                                         "mode": "magic"})).status_code == 422
    assert (await http.get("/api/investigations/INV-NOPE", headers=OFFICER)).status_code == 404
    assert (await http.get("/api/investigations/INV-NOPE/events", headers=OFFICER)).status_code == 404


async def test_metrics_empty_db(http):
    m = (await http.get("/api/metrics", headers=OFFICER)).json()
    assert m["investigations_total"] == 0 and m["total_tokens"] == 0 and m["cases_open"] == 0


async def test_startup_marks_unfinished_runs_interrupted(http):
    inv_id = db.create_investigation("DRV-DEMO-001", "llm", "LLM", True, "anthropic/claude-haiku-5.5", None)
    async with lifespan(app):
        pass
    assert db.get_investigation(inv_id)["status"] == "INTERRUPTED"


def test_cli_formatting():
    from scripts.run_investigation import format_event, format_footer
    line = format_event({"seq": 3, "type": "MODEL_TURN", "model": "m", "outcome": "TOOL_CALLS", "latency_ms": 12,
                         "prompt_tokens": 1, "completion_tokens": 2, "summary": "Requested x"})
    assert line.startswith("#03 MODEL_TURN") and "tokens 1/2" in line
    footer = "\n".join(format_footer({
        "id": "INV-1", "application_id": "A", "mode": "LLM", "mode_label": "AI", "fallback_reason": None,
        "model": "m", "status": "COMPLETED", "duration_ms": 5, "model_turns": 1, "tool_calls": 1,
        "prompt_tokens": 1, "completion_tokens": 2, "cost_usd": None,
        "verdict": {"status": "VERIFIED", "blocking_agency": "NONE", "evidence_refs": ["FRSC:A"],
                    "deterministic_check": {"status": "VERIFIED", "blocking_agency": "NONE"},
                    "agrees_with_deterministic_check": True}}))
    assert "status             VERIFIED" in footer and "total 3" in footer
