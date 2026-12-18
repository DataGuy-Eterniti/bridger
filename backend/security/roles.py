"""Access control by signed-in workspace (session cookie). Replaces the M5 trusted X-Bridger-Role header.

- BRIDGER_OPS: coordinator workspace (investigations, cases, audit, metrics, demo reset).
- KWIRS / VIO / FRSC: agency portals, scoped server-side to their own agency (backend/api/portal.py).
- The citizen tracker is public.
Every refusal is written to the append-only audit log.
"""

from __future__ import annotations

from collections.abc import Callable

from fastapi import HTTPException, Request

from backend.database import db

from .auth import User, current_user

STAFF = ("BRIDGER_OPS",)
AGENCY_PORTALS = ("KWIRS", "VIO", "FRSC")


def reject(request: Request, user: User | None, reason: str, status: int = 403) -> HTTPException:
    db.audit(user.actor if user else "anonymous", "SECURITY_REJECTION", f"{request.method} {request.url.path}",
             "REJECTED", policy_reasons=[reason], user_id=user.id if user else None,
             agency=user.agency if user else None)
    return HTTPException(status, detail={"error": "UNAUTHENTICATED" if status == 401 else "FORBIDDEN",
                                         "reason": reason})


def require(*agencies: str) -> Callable[[Request], User]:
    """FastAPI dependency: the signed-in user if their workspace is allowed; else 401/403 (audited)."""
    def dependency(request: Request) -> User:
        user = current_user(request)
        if user is None:
            raise reject(request, None, "sign in required", status=401)
        if user.agency not in agencies:
            raise reject(request, user, f"workspace {user.agency} may not access this endpoint")
        return user
    return dependency
