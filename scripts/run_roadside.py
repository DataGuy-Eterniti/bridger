"""Live check of Trigger A (VIO roadside verification) against the running app; saves an evidence file.

Usage (PowerShell, repo root, app running):
    python -m scripts.run_roadside KW-LIC-0010 --save results\\m6e_live_DRV-DEMO-010.txt
Signs in as vio@bridger.demo to trigger and read the minimal result, and as ops@bridger.demo to read the full
agent timeline. Never prints secrets.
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
from scripts.run_investigation import format_event, format_footer

LEAKS = ("KWIRS-PAY", "payer", "amount", "NGN")


def _client(base: str, email: str) -> httpx.Client:
    password = os.getenv("BRIDGER_PASSWORD") or os.getenv("DEMO_ACCOUNT_PASSWORD") or "bridger-demo-2026"
    c = httpx.Client(base_url=base, timeout=30)
    r = c.post("/api/auth/login", json={"email": email, "password": password})
    if r.status_code != 200:
        raise SystemExit(f"ERROR: sign-in as {email} failed (HTTP {r.status_code})")
    return c


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("query", help="licence number (KW-LIC-…) or application id")
    ap.add_argument("--note", default="Live roadside check (sandbox demo)")
    ap.add_argument("--base-url", default=f"http://127.0.0.1:{config.port()}")
    ap.add_argument("--save", type=Path)
    args = ap.parse_args(argv)
    out: list[str] = []

    def emit(line: str = "") -> None:
        print(line, flush=True)
        out.append(line)

    vio = _client(args.base_url, "vio@bridger.demo")
    t0 = time.monotonic()
    r = vio.post("/api/portal/vio/verifications", json={"query": args.query, "note": args.note})
    if r.status_code != 202:
        emit(f"ERROR: HTTP {r.status_code}: {r.text[:200]}")
        return 1
    started = r.json()
    emit(f"VIO roadside verification {started['request_id']} for {args.query} -> {started['application_id']} "
         f"(investigation {started['investigation_id']}, joined existing: {started['joined_existing_investigation']})")
    while True:
        view = vio.get(f"/api/portal/vio/verifications/{started['request_id']}").json()
        if view["done"] or time.monotonic() - t0 > 180:
            break
        time.sleep(1)
    emit("")
    emit("=== What the VIO officer sees (minimal result) ===")
    for step in view["progress"]:
        emit(f"  {step['step']:02d} {step['label']}: {step['outcome']}")
    emit(json.dumps(view["result"], indent=2))
    raw = json.dumps(view)
    leaks = [w for w in LEAKS if w.lower() in raw.lower()]
    emit(f"Data minimisation check (no {', '.join(LEAKS)} in the VIO response): {'PASS' if not leaks else 'FAIL ' + str(leaks)}")

    ops = _client(args.base_url, "ops@bridger.demo")
    inv = ops.get(f"/api/investigations/{started['investigation_id']}").json()
    events = ops.get(f"/api/investigations/{started['investigation_id']}/events").json()["events"]
    emit("")
    emit(f"=== Full agent timeline (Bridger Operations view) · trigger {inv['trigger']} by {inv['trigger_actor']} ===")
    for e in events:
        emit(format_event(e))
    for line in format_footer(inv):
        emit(line)
    frsc = ops.get(f"/sim/frsc/applications/{started['application_id']}").json().get("data") or {}
    emit("")
    emit(f"FRSC record now (set by FRSC's own rule): licence_status={frsc.get('licence_status')} "
         f"licence_expiry={frsc.get('licence_expiry')} payment_verification={frsc.get('payment_verification')}")
    if args.save:
        args.save.parent.mkdir(parents=True, exist_ok=True)
        args.save.write_text("\n".join(out) + "\n", encoding="utf-8")
        print(f"Saved to {args.save}")
    return 0 if view["done"] and not leaks else 2


if __name__ == "__main__":
    sys.exit(main())
