"""One-click demo access (public demo only) and the optional DEMO_ACCOUNT_PASSWORD.

- POST /api/auth/demo-login {role} starts a normal session for the seeded demo account (same cookie, same
  permissions, audited with the workspace); 404 when BRIDGER_PUBLIC_DEMO is off; 30 per IP per minute.
- No password is returned by any endpoint, and the old built-in default appears in no tracked page or doc.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import httpx
import pytest

from backend.app import app
from backend.database import db
from backend.security import auth
from tests.conftest import BASE, DEMO_PASSWORD

ROOT = Path(__file__).resolve().parents[1]
OLD_DEFAULT = "bridger-demo-" + "2026"  # split so this file does not match its own check
# Append-only history (hard rule: earlier rows are never edited). They record that the old default existed.
HISTORY = {"BUILD_LOG.md", "AI_USAGE.md"}
TEXT_SUFFIXES = {".md", ".txt", ".py", ".ts", ".tsx", ".js", ".mjs", ".json", ".html", ".css", ".ps1", ".yml",
                 ".yaml", ".toml", ".ini", ".example", ".svg", ".cfg", ""}

ROLES = [("BRIDGER_OPS", "BRIDGER_OPS", "ops@bridger.demo"), ("ops", "BRIDGER_OPS", "ops@bridger.demo"),
         ("KWIRS", "KWIRS", "kwirs@bridger.demo"), ("kw-irs", "KWIRS", "kwirs@bridger.demo"),
         ("VIO", "VIO", "vio@bridger.demo"), ("frsc", "FRSC", "frsc@bridger.demo")]


def client() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE)


@pytest.fixture
def demo_on(monkeypatch):
    monkeypatch.setenv("BRIDGER_PUBLIC_DEMO", "true")


@pytest.mark.parametrize("role,agency,email", ROLES)
async def test_demo_login_starts_a_normal_session_per_role(demo_on, role, agency, email):
    async with client() as c:
        r = await c.post("/api/auth/demo-login", json={"role": role})
        assert r.status_code == 200, r.text
        assert r.json()["user"]["agency"] == agency and r.json()["user"]["email"] == email
        cookie = r.headers["set-cookie"].lower()
        assert cookie.startswith(f"{auth.COOKIE}=") and "httponly" in cookie and "samesite=lax" in cookie
        assert "max-age=28800" in cookie
        assert DEMO_PASSWORD not in r.text and "password" not in r.text.lower()
        me = await c.get("/api/auth/me")
        assert me.status_code == 200 and me.json()["user"]["agency"] == agency
        # Same permissions as a password sign-in: Ops sees metrics, agencies only their own portal.
        metrics = await c.get("/api/metrics")
        portal = await c.get("/api/portal/summary")
        if agency == "BRIDGER_OPS":
            assert metrics.status_code == 200 and portal.status_code == 403
        else:
            assert metrics.status_code == 403 and portal.status_code == 200
            assert portal.json()["agency"] == agency
    rows = db.list_audit(action="DEMO_LOGIN")
    assert rows and rows[0]["agency"] == agency and rows[0]["outcome"] == "OK"
    assert rows[0]["user_id"] == db.get_user_by_email(email)["id"] and "no password" in rows[0]["detail"]


async def test_demo_login_switching_workspace_drops_the_previous_session(demo_on):
    async with client() as c:
        await c.post("/api/auth/demo-login", json={"role": "VIO"})
        first = c.cookies[auth.COOKIE]
        await c.post("/api/auth/demo-login", json={"role": "FRSC"})
        assert c.cookies[auth.COOKIE] != first
        assert (await c.get("/api/auth/me")).json()["user"]["agency"] == "FRSC"
    async with client() as old:
        old.cookies.set(auth.COOKIE, first)
        assert (await old.get("/api/auth/me")).status_code == 401


@pytest.mark.parametrize("body", [{"role": "VIO"}, {"role": "BRIDGER_OPS"}, {}, None])
async def test_demo_login_is_404_when_public_demo_is_off(http, body):
    r = await http.post("/api/auth/demo-login", json=body)
    assert r.status_code == 404 and auth.COOKIE not in r.cookies
    assert not db.list_audit(action="DEMO_LOGIN")
    assert (await http.get("/api/auth/demo-accounts")).json()["demo_login"] is False


@pytest.mark.parametrize("body", [{"role": "ADMIN"}, {"role": ""}, {"role": 3}, {}, ["VIO"]])
async def test_demo_login_rejects_unknown_roles(demo_on, body):
    async with client() as c:
        r = await c.post("/api/auth/demo-login", json=body)
        assert r.status_code == 400 and r.json()["detail"]["error"] == "UNKNOWN_ROLE"
        assert auth.COOKIE not in r.cookies


async def test_demo_login_rate_limit_30_per_minute_per_ip(demo_on):
    async with client() as c:
        for _ in range(auth.DEMO_LOGIN_MAX):
            assert (await c.post("/api/auth/demo-login", json={"role": "VIO"})).status_code == 200
        r = await c.post("/api/auth/demo-login", json={"role": "VIO"})
        assert r.status_code == 429 and 0 < int(r.headers["Retry-After"]) <= 60
    assert db.list_audit(action="DEMO_LOGIN_RATE_LIMITED")


def test_demo_login_rate_limit_window():
    for i in range(auth.DEMO_LOGIN_MAX):
        assert auth.demo_login_retry_after("9.9.9.9", now=500.0 + i) is None
    assert auth.demo_login_retry_after("9.9.9.9", now=540.0) is not None
    assert auth.demo_login_retry_after("8.8.8.8", now=540.0) is None  # per IP
    assert auth.demo_login_retry_after("9.9.9.9", now=500.0 + 61) is None  # oldest request left the window


async def test_no_endpoint_returns_the_demo_password(http, demo_on):
    listing = await http.get("/api/auth/demo-accounts")
    body = listing.json()
    assert "password" not in body and DEMO_PASSWORD not in listing.text
    assert body["demo_login"] is True
    assert [a["button"] for a in body["accounts"]] == [
        "Enter as Ops (demo)", "Enter as KW-IRS officer (demo)", "Enter as VIO officer (demo)",
        "Enter as FRSC officer (demo)"]


async def test_password_is_optional_random_when_unset(http, monkeypatch):
    monkeypatch.delenv("DEMO_ACCOUNT_PASSWORD", raising=False)
    generated = auth.demo_password()
    assert generated == auth.demo_password() and len(generated) >= 20
    assert generated not in (OLD_DEFAULT, DEMO_PASSWORD)
    # Startup re-hashes existing demo accounts, so an earlier password stops working.
    auth.seed_demo_accounts(sync_passwords=True)
    old = await http.post("/api/auth/login", json={"email": "vio@bridger.demo", "password": DEMO_PASSWORD})
    new = await http.post("/api/auth/login", json={"email": "vio@bridger.demo", "password": generated})
    assert old.status_code == 401 and new.status_code == 200


def _tracked_text_files() -> list[Path]:
    try:
        out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
        files = [ROOT / f for f in out.decode("utf-8").split("\0") if f]
    except (OSError, subprocess.CalledProcessError):
        skip = {".git", ".venv", "node_modules", "data", "__pycache__"}
        files = [p for p in ROOT.rglob("*") if p.is_file() and not skip & set(p.relative_to(ROOT).parts)]
    dist = ROOT / "frontend" / "dist"  # the built pages, if present (git-ignored)
    if dist.is_dir():
        files += [p for p in dist.rglob("*") if p.is_file()]
    return [p for p in files if p.suffix.lower() in TEXT_SUFFIXES and p.name not in HISTORY and p.is_file()]


def test_old_default_password_appears_in_no_page_or_doc():
    files = _tracked_text_files()
    assert len(files) > 50
    hits = [str(p.relative_to(ROOT)) for p in files if OLD_DEFAULT in p.read_text(encoding="utf-8", errors="ignore")]
    assert hits == []
