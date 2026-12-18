"""Shared fixtures. Every test gets its own temp data dir and freshly seeded sandbox.

Requests go through httpx.ASGITransport into backend.app (no real ports), and adapters use the
same /sim URL shape as production.
"""

from __future__ import annotations

import httpx
import pytest

from backend.app import app
from backend.connectors import FrscAdapter, KwirsAdapter, VioAdapter
from simulations import common
from simulations.app import seed_all

BASE = "http://bridger.test"
SIM = f"{BASE}/sim"
TOKEN = "test-service-token"


@pytest.fixture(autouse=True)
def sandbox(tmp_path, monkeypatch):
    monkeypatch.setenv("BRIDGER_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("SANDBOX_URL", SIM)
    monkeypatch.setenv("SANDBOX_SERVICE_TOKEN", TOKEN)
    monkeypatch.setenv("SIM_TIMEOUT_S", "2")
    monkeypatch.setenv("SIM_SLOW_S", "0.05")
    common.clear_faults()
    seed_all()
    yield tmp_path
    common.clear_faults()


@pytest.fixture
async def http():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as client:
        yield client


@pytest.fixture
def adapters(http):
    kw = dict(base_url=SIM, client=http, timeout_s=0.3)
    return KwirsAdapter(**kw), VioAdapter(**kw), FrscAdapter(**kw)
