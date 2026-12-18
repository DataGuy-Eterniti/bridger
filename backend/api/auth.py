"""Sign up, sign in, sign out, current user. Sandbox demo accounts are listed for the login page."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend import config
from backend.database import db
from backend.security import auth

router = APIRouter(prefix="/api/auth", tags=["Auth"])
GENERIC_LOGIN_ERROR = "Email or password is incorrect."
OPS_INVITE_ONLY = "Operations accounts are invite-only on the public demo"


def signup_agencies() -> tuple[str, ...]:
    """Workspaces open for self sign-up. On the public demo, Bridger Operations is invite-only."""
    return tuple(a for a in auth.AGENCIES if not (config.public_demo() and a == "BRIDGER_OPS"))


class SignupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)
    agency: str


class LoginRequest(BaseModel):
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=200)


@router.post("/signup", status_code=201)
async def signup(body: SignupRequest, request: Request, response: Response):
    if body.agency not in signup_agencies() and body.agency in auth.AGENCIES:
        db.audit("anonymous", "SIGNUP_REJECTED", f"signup:{auth.normalise_email(body.email)}", "REJECTED",
                 policy_reasons=["OPS_INVITE_ONLY"], agency=body.agency)
        raise HTTPException(403, detail={"error": "INVITE_ONLY", "message": OPS_INVITE_ONLY})
    try:
        user = auth.signup(body.name, body.email, body.password, body.agency)
    except ValueError as exc:
        raise HTTPException(400, detail={"error": "SIGNUP_FAILED", "message": str(exc)}) from None
    auth.start_session(request, response, user)
    db.audit(user.actor, "ACCOUNT_CREATED", f"user:{user.id}", "OK", user_id=user.id, agency=user.agency)
    return {"user": user.public()}


@router.post("/login")
async def login(body: LoginRequest, request: Request, response: Response):
    ip = auth.client_ip(request)
    try:
        user = auth.authenticate(body.email, body.password, ip)
    except auth.RateLimited as exc:
        db.audit("anonymous", "LOGIN_RATE_LIMITED", f"login:{auth.normalise_email(body.email)}", "REJECTED",
                 detail=f"ip {ip}")
        return JSONResponse({"error": "RATE_LIMITED", "message": "Too many attempts. Try again in a few minutes."},
                            status_code=429, headers={"Retry-After": str(exc.retry_after)})
    if user is None:
        db.audit("anonymous", "LOGIN_FAILED", f"login:{auth.normalise_email(body.email)}", "REJECTED", detail=f"ip {ip}")
        raise HTTPException(401, detail={"error": "LOGIN_FAILED", "message": GENERIC_LOGIN_ERROR})
    auth.start_session(request, response, user)
    db.audit(user.actor, "LOGIN", f"user:{user.id}", "OK", user_id=user.id, agency=user.agency)
    return {"user": user.public()}


@router.post("/logout")
async def logout(request: Request, response: Response):
    user = auth.current_user(request)
    auth.end_session(request, response)
    if user:
        db.audit(user.actor, "LOGOUT", f"user:{user.id}", "OK", user_id=user.id, agency=user.agency)
    return {"signed_out": True}


@router.get("/me")
async def me(request: Request):
    user = auth.current_user(request)
    if user is None:
        raise HTTPException(401, detail={"error": "UNAUTHENTICATED", "message": "Not signed in."})
    return {"user": user.public()}


@router.get("/demo-accounts")
async def demo_accounts():
    """Sandbox demo accounts for the login page. Synthetic workspaces only; the password is a demo credential."""
    return {"label": auth.DEMO_LABEL, "password": auth.demo_password(),
            "accounts": [{"email": e, "name": n, "agency": a, "agency_name": auth.AGENCY_NAMES[a]}
                         for e, n, a in auth.DEMO_ACCOUNTS]}


@router.get("/agencies")
async def agencies():
    """Workspaces offered on the sign-up page (Operations is left out on the public demo)."""
    return {"agencies": [{"id": a, "name": auth.AGENCY_NAMES[a]} for a in signup_agencies()],
            "ops_invite_only": "BRIDGER_OPS" not in signup_agencies()}
