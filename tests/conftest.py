"""Shared fixtures. Every test gets its own temp data dir and freshly seeded sandbox.

Requests go through httpx.ASGITransport into backend.app (no real ports), and adapters use the
same /sim URL shape as production. Non-live tests can never reach OpenRouter: the key is blanked.
"""

from __future__ import annotations

import httpx
import pytest

from backend.api import officer as officer_api
from backend.app import app
from backend.connectors import FrscAdapter, KwirsAdapter, VioAdapter
from simulations import app as sim_module
from simulations import common
from simulations.app import seed_all

BASE = "http://bridger.test"
SIM = f"{BASE}/sim"
TOKEN = "test-service-token"


@pytest.fixture(autouse=True)
def sandbox(tmp_path, monkeypatch, request):
    monkeypatch.setenv("BRIDGER_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("SANDBOX_URL", SIM)
    monkeypatch.setenv("SANDBOX_SERVICE_TOKEN", TOKEN)
    monkeypatch.setenv("SIM_TIMEOUT_S", "2")
    monkeypatch.setenv("SIM_SLOW_S", "0.05")
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "false")
    monkeypatch.setenv("BRIDGER_AGENT_MODE", "llm")
    monkeypatch.setenv("OPENROUTER_MODEL", "anthropic/claude-haiku-5.5")
    monkeypatch.setenv("OPENROUTER_FALLBACK_MODEL", "qwen/qwen3-coder")
    monkeypatch.setenv("OPENROUTER_TOKEN_BUDGET", "2000000")
    monkeypatch.setenv("DEMO_MAX_LLM_INVESTIGATIONS", "40")
    monkeypatch.setenv("RETRY_BACKOFF_S", "2,4,8")
    monkeypatch.setenv("RETRY_POLL_S", "1")
    monkeypatch.setenv("DEMO_RESET_MIN_INTERVAL_S", "10")
    if request.node.get_closest_marker("live") is None:
        monkeypatch.setenv("OPENROUTER_API_KEY", "")  # default test runs must spend no credit
    common.clear_faults()
    sim_module.reset_rate_limit()
    officer_api.reset_demo_rate_limit()
    seed_all()
    app.state.sandbox_transport = httpx.ASGITransport(app=app)
    app.state.model_backoff = (0, 0, 0)
    app.state.llm_client = None
    yield tmp_path
    common.clear_faults()
    for attr in ("sandbox_transport", "model_backoff", "llm_client"):
        if hasattr(app.state, attr):
            delattr(app.state, attr)


@pytest.fixture
async def http():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as client:
        yield client


@pytest.fixture
def adapters(http):
    kw = dict(base_url=SIM, client=http, timeout_s=0.3)
    return KwirsAdapter(**kw), VioAdapter(**kw), FrscAdapter(**kw)


OFFICER = {"X-Bridger-Role": "officer"}
ADMIN = {"X-Bridger-Role": "admin"}
CITIZEN = {"X-Bridger-Role": "citizen"}
