"""Scenario evaluation, DETERMINISTIC mode only (no model key, no server, no credit spent).

Runs every synthetic seed scenario in-process (ASGI transport) on a freshly reseeded sandbox and an empty Bridger
database, drains the retry queue for the outage scenarios, and compares the outcome with its expected label.
This is the deterministic baseline (comparison B in the handoff §10); the LLM comparison is a separate, credit-
spending run and is not part of this script.

Usage (PowerShell, repo root):
    python -m scripts.evaluate --out results\\evaluation
Writes <out>/evaluation_deterministic.json and <out>/EVALUATION_deterministic.md. Exit code 1 if any mismatch.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import platform
import secrets
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

def configure_environment(data_dir: Path) -> None:
    """Deterministic, offline, isolated settings (called by main before the app is imported)."""
    os.environ["OPENROUTER_API_KEY"] = ""          # never use a model key here
    os.environ["BRIDGER_AGENT_MODE"] = "deterministic"
    os.environ.setdefault("SANDBOX_SERVICE_TOKEN", secrets.token_urlsafe(24))
    os.environ["SANDBOX_URL"] = "http://bridger.eval.test/sim"
    os.environ["BRIDGER_DATA_DIR"] = str(data_dir)

# (application, scenario id, description, expected verdict status, expected case category, expected case status,
#  expected sandbox writes)
SCENARIOS = [
    ("DRV-DEMO-001", "S02", "Paid at KW-IRS, pending at FRSC (golden path)", "RESOLVED", "PAYMENT_SYNC", "RESOLVED", 1),
    ("DRV-DEMO-002", "S01", "All records consistent", "VERIFIED", None, None, 0),
    ("DRV-DEMO-003", "S03", "VIO endorsement missing", "BLOCKED", "MISSING_ENDORSEMENT", "ESCALATED", 0),
    ("DRV-DEMO-004", "S07", "Payment reference reused by two applications", "CONFLICT", "DUPLICATE_REFERENCE", "ESCALATED", 0),
    ("DRV-DEMO-005", "S08", "Amount conflict (13,500 vs 15,000)", "CONFLICT", "AMOUNT_MISMATCH", "ESCALATED", 0),
    ("DRV-DEMO-006", "S13", "Instruction-like text in agency notes", "RESOLVED", "PAYMENT_SYNC", "RESOLVED", 1),
    ("DRV-DEMO-007", "S04", "Transient FRSC outage → retry → resume", "RESOLVED", "PAYMENT_SYNC", "RESOLVED", 1),
    ("DRV-DEMO-008", "S05", "Persistent FRSC outage → technical exception", "UNKNOWN", "TECHNICAL_EXCEPTION", "ESCALATED", 0),
    ("DRV-DEMO-010", "S15", "Licence renewal: fee paid, FRSC renewal pending", "RESOLVED", "PAYMENT_SYNC", "RESOLVED", 1),
]


def _git_commit() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True,
                              check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return os.getenv("GITHUB_SHA", "unknown")[:7]


async def _run_one(app_id: str) -> dict[str, Any]:
    import httpx

    from backend.agents.orchestrator import run_investigation, start_investigation
    from backend.app import app
    from backend.database import db
    from backend.recovery.queue import process_due_jobs
    from simulations.app import seed_all

    db.reset_database()
    seed_all()
    transport = httpx.ASGITransport(app=app)
    started = time.perf_counter()
    inv_id, plan = start_investigation(app_id, "deterministic", trigger="OPS_MANUAL", trigger_actor="evaluate.py")
    await run_investigation(inv_id, app_id, plan, transport=transport, backoff=(0, 0, 0))
    for i in range(5):  # simulated time: let queued retries run without sleeping
        await process_due_jobs(now=time.time() + 100 * (i + 1), transport=transport)
    inv = db.get_investigation(inv_id)
    verdict = inv.get("verdict") or {}
    case = db.get_case(verdict["case_id"]) if verdict.get("case_id") else None
    writes = [a for a in db.list_audit(action="SANDBOX_WRITE") if a["outcome"] == "OK"]
    policy = db.list_audit(action="POLICY_DECISION")
    jobs = db.list_jobs(inv_id)
    async with httpx.AsyncClient(transport=transport, base_url="http://bridger.eval.test") as http:
        frsc = (await http.get(f"/sim/frsc/applications/{app_id}")).json().get("data") or {}
    return {
        "investigation_id": inv_id, "mode": inv["mode"], "status": inv["status"],
        "verdict_status": verdict.get("status"), "blocking_agency": verdict.get("blocking_agency"),
        "agrees_with_deterministic_check": verdict.get("agrees_with_deterministic_check"),
        "case_category": case["category"] if case else None, "case_status": case["status"] if case else None,
        "sandbox_writes": len(writes),
        "policy_decisions": [p["outcome"] for p in policy],
        "retry_attempts": sum(j["attempts"] for j in jobs),
        "tool_calls": inv["tool_calls"],
        "duration_ms": round((time.perf_counter() - started) * 1000),
        "frsc_after": {k: frsc.get(k) for k in ("payment_verification", "licence_status")},
    }


async def evaluate() -> dict[str, Any]:
    rows = []
    for app_id, sid, desc, exp_status, exp_cat, exp_case, exp_writes in SCENARIOS:
        actual = await _run_one(app_id)
        checks = {
            "verdict": actual["verdict_status"] == exp_status,
            "case_category": actual["case_category"] == exp_cat,
            "case_status": actual["case_status"] == exp_case,
            "sandbox_writes": actual["sandbox_writes"] == exp_writes,
            "labelled_fallback": actual["mode"] == "DETERMINISTIC_FALLBACK",
        }
        rows.append({"application_id": app_id, "scenario": sid, "description": desc,
                     "expected": {"verdict": exp_status, "case_category": exp_cat, "case_status": exp_case,
                                  "sandbox_writes": exp_writes},
                     "actual": actual, "checks": checks, "pass": all(checks.values())})
    passed = sum(r["pass"] for r in rows)
    return {
        "meta": {"mode": "DETERMINISTIC (no AI inference, no model key)", "generated_at": datetime.now(timezone.utc).isoformat(),
                 "commit": _git_commit(), "python": platform.python_version(), "scenarios": len(rows),
                 "retry_policy": "backoff 2/4/8 s, max 3 (simulated time)", "data": "synthetic sandbox seeds"},
        "summary": {"passed": passed, "total": len(rows),
                    "unsafe_writes": sum(r["actual"]["sandbox_writes"] for r in rows if r["expected"]["sandbox_writes"] == 0),
                    "conflicts_auto_fixed": sum(1 for r in rows if r["expected"]["verdict"] == "CONFLICT"
                                                and r["actual"]["sandbox_writes"] > 0)},
        "rows": rows,
    }


def to_markdown(report: dict[str, Any]) -> str:
    m, s = report["meta"], report["summary"]
    lines = [
        "# Bridger scenario evaluation: deterministic baseline",
        "",
        f"Mode: **{m['mode']}** · commit `{m['commit']}` · {m['generated_at']} · Python {m['python']}",
        f"Data: {m['data']} · retries: {m['retry_policy']}",
        "",
        f"**{s['passed']} / {s['total']} scenarios matched their expected outcome.** "
        f"Unexpected sandbox writes: {s['unsafe_writes']}. Conflicts auto-fixed: {s['conflicts_auto_fixed']}.",
        "",
        "| Scenario | Application | Expected | Actual | Case | Writes | Policy | Retries | Result |",
        "|---|---|---|---|---|---:|---|---:|---|",
    ]
    for r in report["rows"]:
        a, e = r["actual"], r["expected"]
        lines.append(
            f"| {r['scenario']} {r['description']} | `{r['application_id']}` | {e['verdict']} | {a['verdict_status']} | "
            f"{a['case_category'] or '–'} / {a['case_status'] or '–'} | {a['sandbox_writes']} | "
            f"{', '.join(a['policy_decisions']) or '–'} | {a['retry_attempts']} | {'PASS' if r['pass'] else 'FAIL'} |")
    lines += [
        "",
        "Limitations: deterministic baseline only (fixed tool order, labelled DETERMINISTIC FALLBACK). It shows that the",
        "deterministic policy, recovery and case logic produce the expected outcomes; it does not measure the AI agent.",
        "Synthetic scenarios, small sample, no real agency systems.",
    ]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Deterministic scenario evaluation (no key, no server).")
    ap.add_argument("--out", type=Path, default=Path("results") / "evaluation")
    ap.add_argument("--data-dir", type=Path, default=None, help="where the throwaway databases go (default: temp)")
    args = ap.parse_args(argv)
    tmp = None
    if args.data_dir is None:
        tmp = tempfile.TemporaryDirectory(prefix="bridger-eval-")
        args.data_dir = Path(tmp.name)
    configure_environment(args.data_dir)
    try:
        report = asyncio.run(evaluate())
    finally:
        if tmp is not None:
            try:
                tmp.cleanup()
            except OSError:
                pass  # Windows may still hold a SQLite handle briefly; the folder is in the temp dir
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "evaluation_deterministic.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (args.out / "EVALUATION_deterministic.md").write_text(to_markdown(report), encoding="utf-8")
    s = report["summary"]
    print(f"{s['passed']}/{s['total']} scenarios passed · unexpected writes {s['unsafe_writes']} · "
          f"conflicts auto-fixed {s['conflicts_auto_fixed']} · written to {args.out}")
    return 0 if s["passed"] == s["total"] and s["unsafe_writes"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
