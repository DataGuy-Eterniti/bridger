"""Accounts and sessions (stdlib only).

- Passwords: hashlib.scrypt with a random 16-byte salt per user; stored as scrypt$n$r$p$salt_hex$hash_hex.
- Sessions: 32-byte random token in an httpOnly, SameSite=Lax cookie (Secure unless the host is local);
  only sha256(token) is stored server-side; 8 h expiry; logout deletes the row.
- Login rate limit: 5 failures per (email, client IP) per 5 minutes -> 429. In-memory (per process).
- Generic errors: login never says whether the email exists.
- Demo access (public demo only): POST /api/auth/demo-login starts a normal session for a seeded demo account with
  no password; 30 requests per client IP per minute. DEMO_ACCOUNT_PASSWORD is optional: if unset, a random
  per-process password is generated (never logged or shown), so password sign-in still works locally when it is set.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass

from fastapi import Request, Response

from backend.database import db

AGENCIES = ("BRIDGER_OPS", "KWIRS", "VIO", "FRSC")
AGENCY_NAMES = {"BRIDGER_OPS": "Bridger Operations", "KWIRS": "KW-IRS", "VIO": "VIO", "FRSC": "FRSC"}
COOKIE = "bridger_session"
SESSION_TTL_S = 8 * 3600
MIN_PASSWORD = 10
LOGIN_MAX_FAILURES = 5
LOGIN_WINDOW_S = 300
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$")
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}

DEMO_ACCOUNTS = (
    ("ops@bridger.demo", "Demo Operations Officer", "BRIDGER_OPS"),
    ("kwirs@bridger.demo", "Demo KW-IRS Officer", "KWIRS"),
    ("vio@bridger.demo", "Demo VIO Officer", "VIO"),
    ("frsc@bridger.demo", "Demo FRSC Officer", "FRSC"),
)
DEMO_LABEL = "Sandbox accounts · synthetic data"
DEMO_EMAIL = {a: e for e, _, a in DEMO_ACCOUNTS}
DEMO_LOGIN_MAX = 30
DEMO_LOGIN_WINDOW_S = 60
_GENERATED_DEMO_PASSWORD = secrets.token_urlsafe(24)  # used only when DEMO_ACCOUNT_PASSWORD is unset; never logged


@dataclass(frozen=True)
class User:
    id: str
    email: str
    name: str
    agency: str

    @property
    def actor(self) -> str:
        return "officer"

    @property
    def label(self) -> str:
        return f"{self.name} <{self.email}> ({self.agency})"

    def public(self) -> dict:
        return {"id": self.id, "email": self.email, "name": self.name, "agency": self.agency,
                "agency_name": AGENCY_NAMES[self.agency]}


def _user(row: dict) -> User:
    return User(row["id"], row["email"], row["name"], row["agency"])


# ------------------------------------------------------------------ passwords

def hash_password(password: str) -> str:
    n = int(os.getenv("BRIDGER_SCRYPT_N", str(2 ** 14)))
    r, p = 8, 1
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=32, maxmem=64 * 1024 * 1024)
    return f"scrypt${n}${r}${p}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        candidate = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p),
                                   dklen=len(bytes.fromhex(digest)), maxmem=64 * 1024 * 1024)
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(candidate.hex(), digest)


_DUMMY_HASH: str | None = None


def burn_time(password: str) -> None:
    """Spend the same work as a real check so unknown emails are not distinguishable by timing."""
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password("not-a-real-password")
    verify_password(password, _DUMMY_HASH)


# ------------------------------------------------------------------ accounts

def normalise_email(email: str) -> str:
    return email.strip().lower()


def demo_password() -> str:
    """DEMO_ACCOUNT_PASSWORD if set, else a random per-process value. Nobody needs it on the public demo."""
    return os.getenv("DEMO_ACCOUNT_PASSWORD") or _GENERATED_DEMO_PASSWORD


def seed_demo_accounts(sync_passwords: bool = False) -> int:
    """Create the four sandbox demo accounts if absent. Returns how many were created.

    sync_passwords (startup): also re-hash existing demo accounts with the current demo_password(), so a password
    from an earlier process or an older default stops working."""
    emails = [e for e, _, _ in DEMO_ACCOUNTS]
    missing = set(db.demo_emails_missing(emails))
    if sync_passwords:
        db.set_demo_password_hashes({e: hash_password(demo_password()) for e in emails if e not in missing})
    if not missing:
        return 0
    return db.create_users_if_absent([(e, n, a, hash_password(demo_password()), True)
                                      for e, n, a in DEMO_ACCOUNTS if e in missing])


def demo_user(agency: str) -> User:
    """The seeded demo account for a workspace (re-created if it was removed)."""
    email = DEMO_EMAIL[agency]
    row = db.get_user_by_email(email)
    if row is None:
        seed_demo_accounts()
        row = db.get_user_by_email(email)
    return _user(row)


def signup(name: str, email: str, password: str, agency: str) -> User:
    """Raises ValueError with a user-safe message."""
    email = normalise_email(email)
    if not EMAIL_RE.match(email):
        raise ValueError("Enter a valid email address.")
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"Password must be at least {MIN_PASSWORD} characters.")
    if agency not in AGENCIES:
        raise ValueError("Choose a workspace.")
    if not name.strip():
        raise ValueError("Enter your name.")
    if db.get_user_by_email(email) is not None:
        raise ValueError("Could not create the account. Try signing in instead.")
    return _user(db.create_user(email, name.strip()[:80], agency, hash_password(password)))


# ------------------------------------------------------------------ login rate limit

_failures: dict[tuple[str, str], deque[float]] = defaultdict(deque)


_demo_logins: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    _failures.clear()
    _demo_logins.clear()


def demo_login_retry_after(ip: str, now: float | None = None) -> int | None:
    """Count one demo-login request for this IP. Returns seconds to wait if over 30 per minute, else None."""
    now = time.monotonic() if now is None else now
    q = _demo_logins[ip]
    while q and now - q[0] > DEMO_LOGIN_WINDOW_S:
        q.popleft()
    if len(q) >= DEMO_LOGIN_MAX:
        return max(1, int(DEMO_LOGIN_WINDOW_S - (now - q[0])))
    q.append(now)
    return None


def _recent_failures(key: tuple[str, str], now: float) -> deque[float]:
    q = _failures[key]
    while q and now - q[0] > LOGIN_WINDOW_S:
        q.popleft()
    return q


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


class RateLimited(Exception):
    def __init__(self, retry_after: int):
        self.retry_after = retry_after


def authenticate(email: str, password: str, ip: str, now: float | None = None) -> User | None:
    """Returns the user, None on bad credentials, or raises RateLimited."""
    now = time.monotonic() if now is None else now
    email = normalise_email(email)
    key = (email, ip)
    q = _recent_failures(key, now)
    if len(q) >= LOGIN_MAX_FAILURES:
        raise RateLimited(max(1, int(LOGIN_WINDOW_S - (now - q[0]))))
    row = db.get_user_by_email(email)
    if row is None:
        burn_time(password)
    elif verify_password(password, row["password_hash"]):
        q.clear()
        return _user(row)
    q.append(now)
    return None


# ------------------------------------------------------------------ sessions

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _secure(request: Request) -> bool:
    host = (request.url.hostname or "").lower()
    forwarded = request.headers.get("x-forwarded-proto", "")
    if request.url.scheme == "https" or forwarded == "https":
        return True
    return not (host in LOCAL_HOSTS or host.endswith(".test"))  # RFC 2606 reserved test domains count as local


def start_session(request: Request, response: Response, user: User) -> None:
    token = secrets.token_urlsafe(32)
    db.create_session(_token_hash(token), user.id, time.time() + SESSION_TTL_S)
    response.set_cookie(COOKIE, token, max_age=SESSION_TTL_S, httponly=True, samesite="lax",
                        secure=_secure(request), path="/")


def drop_current_session(request: Request) -> None:
    """Delete the server-side row of the caller's current session (the cookie is replaced by the caller)."""
    token = request.cookies.get(COOKIE)
    if token and len(token) <= 200:
        db.delete_session(_token_hash(token))


def end_session(request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        db.delete_session(_token_hash(token))
    response.delete_cookie(COOKIE, path="/", httponly=True, samesite="lax", secure=_secure(request))


def current_user(request: Request) -> User | None:
    token = request.cookies.get(COOKIE)
    if not token or len(token) > 200:
        return None
    row = db.session_user(_token_hash(token), time.time())
    return _user(row) if row else None

