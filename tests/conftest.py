"""Shared fixtures. Every test gets its own temp data dir and freshly seeded sandbox.

Requests go through httpx.ASGITransport into backend.app (no real ports), and adapters use the
same /sim URL shape as production. Non-live tests can never reach OpenRouter: the key is blanked.
"""

from __future__ import annotations

import httpx
import pytest

from backend.api import officer as officer_api
from backend.app import app
from backend.database import db
from backend.security import auth
from backend.connectors import FrscAdapter, KwirsAdapter, VioAdapter
from simulations import app as sim_module
from simulations import common
from simulations.app import seed_all

BASE = "http://bridger.test"
DEMO_PASSWORD = "test-demo-password-123"

# Per-test session cookies for the seeded demo accounts (filled by the autouse fixture).
OFFICER: dict[str, str] = {}   # ops@bridger.demo  (BRIDGER_OPS)
ADMIN = OFFICER                # M5 "admin" role is now the same Bridger Operations workspace
KWIRS_USER: dict[str, str] = {}
VIO_USER: dict[str, str] = {}
FRSC_USER: dict[str, str] = {}
CITIZEN: dict[str, str] = {}   # signed out: the citizen tracker is public
SESSIONS = ((OFFICER, "ops@bridger.demo"), (KWIRS_USER, "kwirs@bridger.demo"), (VIO_USER, "vio@bridger.demo"),
            (FRSC_USER, "frsc@bridger.demo"))


def _start_test_sessions() -> None:
    """One connection for all four demo sessions (SQLite commits are slow on Windows)."""
    import secrets
    import time
    with db.connect() as conn:
        ids = dict(conn.execute("SELECT email, id FROM users").fetchall())
        for headers, email in SESSIONS:
            token = secrets.token_urlsafe(32)
            conn.execute("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                         (auth._token_hash(token), ids[email], db.now_iso(), time.time() + auth.SESSION_TTL_S))
            headers.clear()
            headers["Cookie"] = f"{auth.COOKIE}={token}"


def new_session(email: str) -> str:
    import secrets
    import time
    token = secrets.token_urlsafe(32)
    db.create_session(auth._token_hash(token), db.get_user_by_email(email)["id"], time.time() + auth.SESSION_TTL_S)
    return token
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
    monkeypatch.setenv("BRIDGER_SCRYPT_N", "1024")
    monkeypatch.setenv("BRIDGER_SQLITE_FAST", "1")  # no fsync in tests (Windows commits are slow)  # fast hashing in tests only; production default is 2**14
    monkeypatch.setenv("DEMO_ACCOUNT_PASSWORD", DEMO_PASSWORD)
    if request.node.get_closest_marker("live") is None:
        monkeypatch.setenv("OPENROUTER_API_KEY", "")  # default test runs must spend no credit
    common.clear_faults()
    sim_module.reset_rate_limit()
    officer_api.reset_demo_rate_limit()
    auth.reset_rate_limits()
    seed_all()
    auth.seed_demo_accounts()
    _start_test_sessions()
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


