"""Sandbox role checks via the X-Bridger-Role header (citizen | officer | admin).

SANDBOX AUTH ONLY: the header is trusted as sent. Production would need real authentication
(identity provider, signed sessions). Every refusal is written to the append-only audit log.
"""

from __future__ import annotations

from collections.abc import Callable

from fastapi import HTTPException, Request

from backend.database import db

ROLES = ("citizen", "officer", "admin")
ROLE_HEADER = "X-Bridger-Role"


def role_of(request: Request) -> str | None:
    role = (request.headers.get(ROLE_HEADER) or "").strip().lower()
    return role if role in ROLES else None


def reject(request: Request, role: str | None, reason: str, status: int = 403) -> HTTPException:
    db.audit(role or "anonymous", "SECURITY_REJECTION", f"{request.method} {request.url.path}", "REJECTED",
             policy_reasons=[reason])
    return HTTPException(status, detail={"error": "FORBIDDEN", "reason": reason})


def require(*allowed: str) -> Callable[[Request], str]:
    """FastAPI dependency: returns the caller's role or raises 403 (audited)."""
    def dependency(request: Request) -> str:
        role = role_of(request)
        if role is None:
            raise reject(request, None, f"{ROLE_HEADER} header required ({'|'.join(ROLES)})")
        if role not in allowed:
            raise reject(request, role, f"role '{role}' may not access this endpoint")
        return role
    return dependency


STAFF = ("officer", "admin")
