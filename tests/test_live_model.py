"""LIVE: one real OpenRouter investigation. Spends credit.

Deselected by default (pytest.ini addopts -m "not live"). Run explicitly:
    python -m pytest -m live -q
Skipped if OPENROUTER_API_KEY is not set.
"""

from __future__ import annotations

import pytest

from backend import config
from backend.agents.orchestrator import LLM, run_investigation, start_investigation
from backend.database import db

pytestmark = pytest.mark.live


@pytest.mark.skipif(not config.api_key(), reason="OPENROUTER_API_KEY not set")
async def test_live_llm_investigation_golden_path():
    from backend.app import app
    inv_id, plan = start_investigation("DRV-DEMO-001", "llm")
    assert plan.mode == LLM, plan
    await run_investigation(inv_id, "DRV-DEMO-001", plan, transport=app.state.sandbox_transport)
    inv = db.get_investigation(inv_id)
    events = db.list_events(inv_id)
    assert inv["mode"] == LLM, (inv["fallback_reason"], [e["summary"] for e in events if e["type"] == "ERROR"])
    assert inv["model_turns"] >= 1 and inv["tool_calls"] >= 2
    assert inv["status"] == "COMPLETED" and inv["verdict"]["status"] == "PENDING_SYNC"
