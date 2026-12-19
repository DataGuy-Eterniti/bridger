"""Start an investigation on the running app and print a readable timeline + verdict.

Usage (PowerShell, repo root, app running):
    python -m scripts.run_investigation DRV-DEMO-001
    python -m scripts.run_investigation DRV-DEMO-001 --mode deterministic
    python -m scripts.run_investigation DRV-DEMO-001 --save results\\m4_live_DRV-DEMO-001.txt
Never prints secrets (the API never returns them).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

import httpx

from backend import config


def format_event(e: dict) -> str:
    head = f"#{e['seq']:02d} {e['type']:<11}"
    if e["type"] == "MODEL_TURN":
        return (f"{head} {e['model']}  {e['outcome']}  {e['latency_ms']} ms  "
                f"tokens {e['prompt_tokens']}/{e['completion_tokens']}  | {e['summary']}")
    if e["type"] == "TOOL_CALL":
        return f"{head} {e['summary']}"
    if e["type"] == "TOOL_RESULT":
        return f"{head} {e['tool']} -> {e['outcome']} ({e['latency_ms']} ms)  | {e['summary']}"
    return f"{head} {e['outcome'] or ''}  | {e['summary']}"


def format_footer(inv: dict) -> list[str]:
    v = inv.get("verdict") or {}
    lines = [
        "",
        f"Investigation {inv['id']}  application {inv['application_id']}",
        f"Mode:     {inv['mode']}  ({inv['mode_label']})"
        + (f"  fallback_reason={inv['fallback_reason']}" if inv.get("fallback_reason") else ""),
        f"Model:    {inv.get('model') or '-'}",
        f"Status:   {inv['status']}   duration {inv.get('duration_ms')} ms   model turns {inv['model_turns']}   "
        f"tool calls {inv['tool_calls']}",
        f"Tokens:   prompt {inv['prompt_tokens']}  completion {inv['completion_tokens']}  "
        f"total {inv['prompt_tokens'] + inv['completion_tokens']}"
        + (f"  cost_usd {inv['cost_usd']:.6f}" if inv.get("cost_usd") is not None else ""),
    ]
    if v:
        check = v.get("deterministic_check") or {}
        lines += [
            "Verdict:",
            f"  status             {v.get('status')}",
            f"  blocking_agency    {v.get('blocking_agency')}",
            f"  recommended_action {v.get('recommended_action')}",
            f"  evidence_refs      {', '.join(v.get('evidence_refs') or [])}",
            f"  case_id            {v.get('case_id') or '-'}",
            f"  summary            {v.get('summary')}",
            f"  deterministic check {check.get('status')} / {check.get('blocking_agency')}  "
            f"agrees={v.get('agrees_with_deterministic_check')}",
        ]
    else:
        lines.append("Verdict:  none")
    return lines


DEMO_ROLE_BY_EMAIL = {"ops@bridger.demo": "BRIDGER_OPS", "kwirs@bridger.demo": "KWIRS",
                      "vio@bridger.demo": "VIO", "frsc@bridger.demo": "FRSC"}


def sign_in(client: httpx.Client, email: str) -> httpx.Response:
    """Sign in with BRIDGER_PASSWORD / DEMO_ACCOUNT_PASSWORD if one is set; otherwise use one-click demo access
    (POST /api/auth/demo-login, public demo mode only). No password is built in."""
    password = os.getenv("BRIDGER_PASSWORD") or os.getenv("DEMO_ACCOUNT_PASSWORD")
    if password:
        return client.post("/api/auth/login", json={"email": email, "password": password})
    role = DEMO_ROLE_BY_EMAIL.get(email.strip().lower())
    if role is None:
        raise SystemExit(f"ERROR: set BRIDGER_PASSWORD to sign in as {email}.")
    r = client.post("/api/auth/demo-login", json={"role": role})
    if r.status_code == 404:
        raise SystemExit("ERROR: one-click demo access is off (BRIDGER_PUBLIC_DEMO is not true). Set "
                         "DEMO_ACCOUNT_PASSWORD in .env and restart the app, or set BRIDGER_PASSWORD.")
    return r


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run a Bridger investigation and print its timeline.")
    parser.add_argument("application_id")
    parser.add_argument("--mode", choices=["llm", "deterministic"], default=None)
    parser.add_argument("--base-url", default=f"http://127.0.0.1:{config.port()}")
    parser.add_argument("--save", type=Path, default=None, help="Also write the timeline to this file")
    parser.add_argument("--timeout", type=float, default=180)
    args = parser.parse_args(argv)

    out: list[str] = []

    def emit(line: str) -> None:
        print(line, flush=True)
        out.append(line)

    body = {"application_id": args.application_id}
    if args.mode:
        body["mode"] = args.mode
    # Sign in to the Bridger Operations workspace (session cookie kept by the client).
    email = os.getenv("BRIDGER_EMAIL", "ops@bridger.demo")
    with httpx.Client(base_url=args.base_url, timeout=30) as client:
        try:
            login = sign_in(client, email)
        except httpx.HTTPError as exc:
            print(f"ERROR: cannot reach {args.base_url} ({type(exc).__name__}). Is the app running?")
            return 1
        if login.status_code != 200:
            print(f"ERROR: sign-in as {email} failed (HTTP {login.status_code}). Set BRIDGER_EMAIL / BRIDGER_PASSWORD.")
            return 1
        r = client.post("/api/investigations", json=body)
        if r.status_code != 202:
            print(f"ERROR: HTTP {r.status_code}: {r.text[:200]}")
            return 1
        started = r.json()
        inv_id = started["id"]
        emit(f"Started {inv_id} for {started['application_id']}: {started['mode_label']}")
        last, deadline = 0, time.monotonic() + args.timeout
        while True:
            events = client.get(f"/api/investigations/{inv_id}/events", params={"after": last}).json()["events"]
            for e in events:
                emit(format_event(e))
                last = e["seq"]
            inv = client.get(f"/api/investigations/{inv_id}").json()
            if inv["status"] not in ("RUNNING", "WAITING_RETRY"):
                for e in client.get(f"/api/investigations/{inv_id}/events", params={"after": last}).json()["events"]:
                    emit(format_event(e))
                break
            if time.monotonic() > deadline:
                emit("Timed out waiting for the investigation to finish.")
                break
            time.sleep(0.7)
    for line in format_footer(inv):
        emit(line)
    if args.save:
        args.save.parent.mkdir(parents=True, exist_ok=True)
        args.save.write_text("\n".join(out) + "\n" + "\nRaw verdict JSON:\n"
                             + json.dumps(inv.get("verdict"), indent=2) + "\n", encoding="utf-8")
        print(f"Saved to {args.save}")
    return 0 if inv["status"] == "COMPLETED" else 2


if __name__ == "__main__":
    sys.exit(main())
