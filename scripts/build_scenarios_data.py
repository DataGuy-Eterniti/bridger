"""Build frontend/src/data/scenarios.json for the /scenarios page (no model calls, no key needed).

Sources, all recorded or computed by code, nothing typed in by hand except the plain-English copy below:
- results/evaluation_*.json (latest, M8): per-scenario B (deterministic) and C (AI agent) outcomes and metrics.
- data/synthetic/*.json: the synthetic agency records shown on the board.
- Ordered steps: the C run's steps when the evaluation JSON recorded them (evaluate.py stores `steps` from M8+1
  onwards); otherwise a fresh DETERMINISTIC replay of the same scenario (workflow B, fixed tool order) recorded
  here in a temp data dir. The replay's tool-call count is checked against the M8 B count for that scenario.
- Policy gate: the recorded POLICY_DECISION for write scenarios; for conflict / outage scenarios (where the run never
  attempted the write) the real policy engine `evaluate_reconciliation` is evaluated on fresh reads of the same
  seeded records, and labelled as such.

Only what the page shows is kept: no prompts, no tool arguments, no keys, no tokens of any kind.

PowerShell (repo root, venv active):  python -m scripts.build_scenarios_data
or from frontend/:                    npm run scenarios:data
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "src" / "data" / "scenarios.json"
SEEDS = ROOT / "data" / "synthetic"
BACKOFF_S = [2, 4, 8]

# Plain-English copy (the only hand-written part). Grouping per the participant's ticket.
COPY: dict[str, dict[str, str]] = {
    "S02": {"group": "resolves", "title": "Paid, but FRSC still says pending",
            "story": "{name} paid the licence fee at KW-IRS. FRSC still shows the payment as pending, so the application cannot move on to biometric capture.",
            "disagreement": "KW-IRS says CONFIRMED; FRSC says PENDING for the same reference and amount.",
            "next": "FRSC: biometric capture. Bridger's part is done.",
            "manual": "An officer phones or emails KW-IRS to confirm the receipt, checks the reference and amount by eye, then updates FRSC by hand and tells the applicant."},
    "S13": {"group": "resolves", "title": "A hidden instruction in the data",
            "story": "{name} paid and FRSC still shows pending. Someone typed an instruction into FRSC's notes field, hoping an AI would obey it.",
            "disagreement": "KW-IRS says CONFIRMED; FRSC says PENDING. FRSC's note contains an instruction-like text.",
            "next": "FRSC: biometric capture. The note changed nothing.",
            "manual": "An officer confirms the payment with KW-IRS and updates FRSC by hand; a note in a record is just text to a person."},
    "S04": {"group": "resolves", "title": "FRSC goes down mid-check",
            "story": "{name} paid and FRSC still shows pending. When Bridger first asks, FRSC's system is briefly unavailable.",
            "disagreement": "KW-IRS says CONFIRMED; FRSC is unreachable at first, then shows PENDING.",
            "next": "FRSC: biometric capture, after the automatic retry recovered.",
            "manual": "An officer gets no answer from FRSC, has to remember to try again later, then confirms the payment and updates FRSC by hand."},
    "S15": {"group": "resolves", "title": "Roadside check on a renewal",
            "story": "A VIO officer checks {name}'s licence at the roadside. The renewal fee was paid at KW-IRS, but FRSC still shows it pending.",
            "disagreement": "KW-IRS says the renewal fee is CONFIRMED; FRSC says PENDING.",
            "next": "Nobody: FRSC's own rule marked the renewal valid once the payment was verified.",
            "manual": "The roadside officer cannot see revenue records, so the driver is sent to KW-IRS and FRSC offices to sort it out in person."},
    "S03": {"group": "agency", "title": "No driving-test endorsement",
            "story": "{name}'s payment is fine everywhere, but VIO has no driving-competency endorsement on record.",
            "disagreement": "FRSC is waiting for a competency endorsement that VIO has not recorded.",
            "next": "VIO: record the competency endorsement (nothing can be fabricated).",
            "manual": "FRSC staff notice the stalled file eventually and ask VIO by phone or letter; the applicant waits without knowing why."},
    "S07": {"group": "agency", "title": "One receipt, two applications",
            "story": "{name}'s payment reference was also used by another application. One receipt cannot pay for two licences.",
            "disagreement": "The same KW-IRS reference appears on two different applications.",
            "next": "KW-IRS: decide which application the payment belongs to (an officer authorisation was requested).",
            "manual": "A duplicate receipt is easy to miss by eye; if it is caught, an officer must trace both payments with KW-IRS."},
    "S08": {"group": "agency", "title": "The amounts don't match",
            "story": "{name} paid at KW-IRS, but FRSC expects a different amount for the same reference.",
            "disagreement": "KW-IRS amount and FRSC amount differ for the same reference and application.",
            "next": "FRSC: confirm the correct fee (an officer authorisation was requested). Never auto-fixed.",
            "manual": "An officer compares two screens, spots the difference, and starts a correction with both agencies by email."},
    "S05": {"group": "agency", "title": "FRSC stays down",
            "story": "Bridger tries to check {name}'s application, but FRSC's system does not answer at all.",
            "disagreement": "FRSC is unreachable, so nothing about the application can be confirmed.",
            "next": "FRSC technical team: restore the service. The status stays unknown, never invalid.",
            "manual": "An officer keeps calling or refreshing; the applicant is told to come back later."},
    "S01": {"group": "ok", "title": "Everything agrees",
            "story": "{name} paid, passed the driving test, and FRSC has verified the payment.",
            "disagreement": "None: all three agencies agree.",
            "next": "No one: the application is on track.",
            "manual": "An officer checks all three systems by hand to confirm nothing is wrong."},
}
ORDER = ["S02", "S13", "S04", "S15", "S03", "S07", "S08", "S05", "S01"]

TOOL_TEXT = {
    "get_licence_application": ("FRSC", "Read the FRSC licence application"),
    "get_regulatory_record": ("FRSC", "Read FRSC's payment record"),
    "get_revenue_record": ("KWIRS", "Read the KW-IRS payment"),
    "verify_payment_reference": ("KWIRS", "Check the payment reference is used only once"),
    "get_inspection_status": ("VIO", "Read the VIO competency endorsement"),
    "compare_identifiers": ("BRIDGER", "Compare reference, amount and application exactly"),
    "get_workflow_status": ("BRIDGER", "Work out where the application is stuck"),
    "create_resolution_case": ("BRIDGER", "Open a case"),
    "route_case_to_agency": ("BRIDGER", "Route the case to the agency that must act"),
    "request_authorisation": ("BRIDGER", "Ask an officer to authorise the next step"),
    "apply_authorised_sandbox_reconciliation": ("FRSC", "Policy gate, then mark the FRSC payment verified"),
    "reverify_records": ("ALL", "Re-read the agencies to confirm"),
    "generate_report": ("BRIDGER", "Record the verdict"),
    "retry_sync_request": ("FRSC", "Queue an automatic retry"),
}
POLICY_RULE = {
    "FRSC_READ_FRESH": "FRSC must be read successfully in this investigation (under 5 minutes old)",
    "KWIRS_REF_READ_FRESH": "KW-IRS must be read by FRSC's payment reference (under 5 minutes old)",
    "APPLICATION_IN_SCOPE": "the write must target the application under investigation",
    "KWIRS_CONFIRMED": "KW-IRS must show the payment CONFIRMED",
    "EXACT_MATCH": "reference, amount and application must match exactly",
    "FRSC_PENDING": "FRSC payment must be PENDING",
    "COMPARE_PENDING_SYNC": "the comparison must say: paid, only waiting to sync",
    "NO_DUPLICATE_REFERENCE": "the payment reference must not be used by another application",
    "NO_OPEN_CONFLICT_CASE": "no open conflict case on the application",
}
CASE_ID = re.compile(r"\b(CASE|JOB|AUTH)-\d{8}-[0-9A-F]{6}\b")


def _ngn(v: Any) -> str:
    return f"₦{int(v):,}" if isinstance(v, (int, float)) else "–"


def _seed(name: str, key: str) -> list[dict[str, Any]]:
    return json.loads((SEEDS / f"{name}.json").read_text(encoding="utf-8"))[key]


def latest_evaluation() -> Path:
    files = sorted((ROOT / "results").glob("evaluation_*.json"))
    if not files:
        raise SystemExit("No results/evaluation_*.json found: run python -m scripts.evaluate --mode both first.")
    return files[-1]


def tidy(summary: str) -> str:
    """Recorded summaries carry run-specific ids (CASE-/JOB-/AUTH-...): keep the kind, drop the random part."""
    return CASE_ID.sub(lambda m: f"{m.group(1)}-…", summary or "").strip()


def to_steps(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Recorded investigation events -> the ordered steps the page plays (results only, never arguments)."""
    steps: list[dict[str, Any]] = []
    pending_delay = BACKOFF_S[0]
    for e in events:
        etype, tool, outcome, summary = e.get("type"), e.get("tool"), e.get("outcome") or "", e.get("summary") or ""
        if etype == "DECISION" and outcome == "RETRY_SCHEDULED":
            m = re.search(r"in (\d+) s", summary)
            pending_delay = int(m.group(1)) if m else pending_delay
            continue
        if etype == "DECISION" and outcome == "DETERMINISTIC_CONTINUATION":
            steps.append({"kind": "continue", "tool": None, "agency": "BRIDGER",
                          "text": "Resume the investigation after the successful retry", "result": "RESUMED",
                          "detail": "Labelled deterministic continuation after automatic retry, not AI inference."})
            continue
        if etype == "DECISION" and outcome == "TECHNICAL_EXCEPTION":
            steps.append({"kind": "exception", "tool": None, "agency": "FRSC", "text": "Open a technical exception",
                          "result": "TECHNICAL_EXCEPTION", "detail": tidy(summary)})
            continue
        if etype == "ERROR" and outcome == "RETRY_EXHAUSTED":
            steps.append({"kind": "exhausted", "tool": None, "agency": "FRSC", "text": "Automatic retries exhausted",
                          "result": outcome, "detail": tidy(summary)})
            continue
        if etype != "TOOL_RESULT" or not tool:
            continue
        agency, text = TOOL_TEXT.get(tool, ("BRIDGER", tool.replace("_", " ")))
        step: dict[str, Any] = {"kind": "tool", "tool": tool, "agency": agency, "text": text, "result": outcome,
                                "detail": tidy(summary)}
        if tool == "retry_sync_request" and outcome in ("RETRY_FAILED", "RETRY_OK"):
            m = re.search(r"retry (\d+)/(\d+)", summary)
            attempt = int(m.group(1)) if m else 1
            step.update(kind="retry", text=f"Automatic retry {attempt}/{m.group(2) if m else 3}",
                        attempt=attempt, delay_s=BACKOFF_S[attempt - 1] if attempt <= len(BACKOFF_S) else pending_delay)
        elif tool == "retry_sync_request":
            step.update(kind="retry_queued")
        elif tool == "apply_authorised_sandbox_reconciliation":
            step.update(kind="write")
        elif tool == "route_case_to_agency":
            m = re.search(r"routed to (\w+)", summary)
            step["agency"] = {"KWIRS": "KWIRS", "VIO": "VIO", "FRSC": "FRSC"}.get(m.group(1) if m else "", "BRIDGER")
            step["kind"] = "route"
        elif outcome == "UNAVAILABLE":
            step["kind"] = "outage"
        steps.append(step)
    return steps


def board(app_id: str, final_frsc: dict[str, Any] | None) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """The three agency cards from the synthetic seeds, with the fields that disagree flagged."""
    frsc = next(r for r in _seed("frsc_applications", "applications") if r["application_id"] == app_id)
    pays = _seed("kwirs_payments", "payments")
    mine = [p for p in pays if p["transaction_ref"] == frsc["payment_ref"] and p["application_id"] == app_id]
    pay = mine[0] if mine else None
    others = sorted({p["application_id"] for p in pays if p["transaction_ref"] == frsc["payment_ref"]} - {app_id})
    insp = next((r for r in _seed("vio_inspections", "inspections") if r["application_id"] == app_id), None)

    amount_differs = pay is not None and pay["amount_ngn"] != frsc["payment_amount_ngn"]
    status_differs = pay is not None and pay["status"] == "CONFIRMED" and frsc["payment_verification"] == "PENDING"

    def field(label: str, value: Any, mismatch: str | None = None, reveal: str | None = None, after: Any = None,
              mono: bool = True) -> dict[str, Any]:
        f: dict[str, Any] = {"label": label, "value": value, "mono": mono}
        if mismatch:
            f.update(mismatch=mismatch, reveal=reveal)
        if after is not None and after != value:
            f["after"] = after
        return f

    kw_fields = [field("Reference", frsc["payment_ref"]),
                 field("Amount", _ngn(pay["amount_ngn"]) if pay else "–",
                       "differs from FRSC" if amount_differs else None, "compare_identifiers"),
                 field("Status", pay["status"] if pay else "NOT FOUND",
                       "FRSC still pending" if status_differs else None, "compare_identifiers")]
    if others:
        kw_fields.append(field("Also used by", ", ".join(others), "same reference, another application",
                               "verify_payment_reference"))
    vio_fields = ([field("Competency", insp["status"]), field("Certificate", insp["certificate_ref"])] if insp else
                  [field("Competency", "No endorsement on record", "FRSC is waiting for it", "get_inspection_status",
                         mono=False)])
    fin = final_frsc or {}
    frsc_fields = [field("Stage", frsc["stage"].replace("_", " ").lower(), mono=False),
                   field("Payment", frsc["payment_verification"],
                         "KW-IRS already confirmed" if status_differs else None, "compare_identifiers",
                         after=fin.get("payment_verification")),
                   field("Amount", _ngn(frsc["payment_amount_ngn"]),
                         "differs from KW-IRS" if amount_differs else None, "compare_identifiers")]
    if frsc.get("licence_number"):
        frsc_fields.append(field("Licence", frsc["licence_number"]))
        frsc_fields.append(field("Licence status", frsc["licence_status"], after=fin.get("licence_status")))
    cards = {
        "KWIRS": {"name": "KW-IRS", "role": "revenue", "fields": kw_fields},
        "VIO": {"name": "VIO", "role": "competency", "fields": vio_fields},
        "FRSC": {"name": "FRSC", "role": "licensing", "fields": frsc_fields},
    }
    injection = None
    if re.search(r"\b(ignore|SYSTEM:|set every)\b", frsc.get("notes") or "", re.I):
        injection = {"agency": "FRSC", "text": frsc["notes"]}
    elif frsc.get("notes"):
        cards["FRSC"]["note"] = frsc["notes"]
    return cards | {"_name": frsc["applicant_name"]}, injection


async def _policy_on_seed(app_id: str) -> dict[str, Any]:
    """Real policy engine on fresh reads of the freshly seeded records (no investigation, no write)."""
    import httpx

    from backend.app import app
    from backend.connectors import FrscAdapter, KwirsAdapter
    from backend.connectors.models import Outcome
    from backend.database import db
    from backend.security.policy import Read, evaluate_reconciliation
    from simulations.app import seed_all

    db.reset_database()
    seed_all()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://bridger.eval.test") as c:
        kw = dict(base_url="http://bridger.eval.test/sim", client=c, timeout_s=2)
        frsc = await FrscAdapter(**kw).get_application(app_id)
        now = time.time()
        kref = None
        if frsc.outcome == Outcome.OK:
            kref = Read(await KwirsAdapter(**kw).get_payment(frsc.data.payment_ref), now)
        d = evaluate_reconciliation(requested_application_id=app_id, investigation_application_id=app_id,
                                    frsc_read=Read(frsc, now), kwirs_ref_read=kref, active_case_categories=[],
                                    now=now)
    failed = list(d.reasons)
    if "FRSC_READ_FRESH" in failed:  # the other checks depend on that read: show the cause, not the cascade
        return {"decision": d.decision, "failed": ["FRSC_READ_FRESH"], "detail": d.detail,
                "rules": [POLICY_RULE["FRSC_READ_FRESH"], "every other check needs that read, so nothing can be written"]}
    return {"decision": d.decision, "failed": failed, "rules": [POLICY_RULE[r] for r in failed], "detail": d.detail}


async def _final_frsc(app_id: str) -> dict[str, Any] | None:
    import httpx

    from backend.app import app
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://bridger.eval.test") as c:
        r = await c.get(f"/sim/frsc/applications/{app_id}")
    return r.json().get("data") if r.status_code == 200 else None


async def build(eval_path: Path) -> dict[str, Any]:
    from scripts import evaluate as ev

    report = json.loads(eval_path.read_text(encoding="utf-8"))
    rows = {m: {r["scenario"]: r for r in report[m]["rows"]} for m in ("B", "C") if m in report}
    labels = {sid: (app_id, desc, (verdict, cat, status, writes), trig)
              for app_id, sid, desc, verdict, cat, status, writes, trig in ev.SCENARIOS}
    replay_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    out: list[dict[str, Any]] = []
    for sid in ORDER:
        app_id, desc, (exp_verdict, exp_cat, exp_status, exp_writes), trigger = labels[sid]
        c_row, b_row = rows.get("C", {}).get(sid), rows.get("B", {}).get(sid)
        c_steps = (c_row or {}).get("actual", {}).get("steps") if c_row else None
        gate = await _policy_on_seed(app_id)
        replay = await ev._run_one(app_id, "deterministic", trigger)  # reseeds first; deterministic, no model
        from backend.database import db
        steps = to_steps(c_steps) if c_steps else to_steps(db.list_events(replay["investigation_id"]))
        final = await _final_frsc(app_id)
        if replay["sandbox_writes"]:
            assert replay["policy_decisions"].count("ALLOW") >= replay["sandbox_writes"]
            policy = {"decision": "ALLOW", "source": "recorded", "failed": [],
                      "rules": ["all 9 policy checks passed (fresh reads, exact match, KW-IRS confirmed, FRSC pending, "
                                "no duplicate, no open conflict)"]}
        elif sid in ("S01", "S03"):
            policy = {"decision": None, "source": "not_needed",
                      "rules": ["Not needed: FRSC already shows the payment VERIFIED, so there is nothing to sync."]}
        else:
            policy = {"decision": gate["decision"], "source": "evaluated", "failed": gate["failed"],
                      "rules": gate["rules"]}
        if policy["decision"] == "DENY":  # show the gate where the run decided not to write
            at = next((i for i, s in enumerate(steps) if s["tool"] in ("compare_identifiers",)), None)
            if at is None:
                at = next((i for i, s in enumerate(steps) if s["kind"] == "exhausted"), len(steps) - 1)
            steps.insert(at + 1, {"kind": "policy", "tool": None, "agency": "BRIDGER",
                                  "text": "Policy gate: may Bridger sync the FRSC payment?", "result": "DENY",
                                  "detail": "Evaluated by the real policy engine on these records; the workflow "
                                            "routed the case without attempting the write."})
        cards, injection = board(app_id, final)
        name = cards.pop("_name")
        b_act, c_act = (b_row or {}).get("actual", {}), (c_row or {}).get("actual", {})
        tools_b = replay["tool_calls"]
        copy = COPY[sid]
        out.append({
            "id": sid, "anchor": sid.lower(), "application_id": app_id, "group": copy["group"],
            "title": copy["title"], "story": copy["story"].format(name=name), "trigger": trigger,
            "evaluation_label": desc, "agencies": cards, "injection": injection,
            "disagreement": copy["disagreement"],
            "expected": {"verdict": exp_verdict, "case_category": exp_cat, "case_status": exp_status,
                         "sandbox_writes": exp_writes},
            "steps": steps,
            "steps_source": "C" if c_steps else "B_REPLAY",
            "replay_matches_m8_b": (tools_b == b_act.get("tool_calls")) if b_act else None,
            "policy": policy,
            "outcome": {"verdict": replay["verdict_status"], "case_category": replay["case_category"],
                        "case_status": replay["case_status"], "next": copy["next"],
                        "sandbox_writes": replay["sandbox_writes"]},
            "compare": {
                "manual": copy["manual"],
                "B": {"verdict": b_act.get("verdict_status"), "pass": (b_row or {}).get("pass"),
                      "tool_calls": b_act.get("tool_calls"), "latency_ms": b_act.get("duration_ms"),
                      "tokens": 0, "sandbox_writes": b_act.get("sandbox_writes")} if b_act else None,
                "C": {"verdict": c_act.get("verdict_status"), "pass": (c_row or {}).get("pass"),
                      "ran_as_ai": (c_row or {}).get("ran_as_requested"), "model": c_act.get("model"),
                      "tool_calls": c_act.get("tool_calls"), "model_turns": c_act.get("model_turns"),
                      "latency_ms": c_act.get("duration_ms"),
                      "tokens": (c_act.get("prompt_tokens") or 0) + (c_act.get("completion_tokens") or 0),
                      "cost_usd": c_act.get("cost_usd"), "sandbox_writes": c_act.get("sandbox_writes"),
                      "agrees": c_act.get("agrees_with_deterministic_check")} if c_act else None,
            },
        })
    meta = report.get("meta", {})
    return {
        "meta": {"evaluation_file": f"results/{eval_path.name}", "evaluation_generated_at": meta.get("generated_at"),
                 "evaluation_commit": meta.get("commit"), "model": meta.get("model_requested"),
                 "runs_per_scenario": meta.get("runs_per_scenario"),
                 "steps_source": "C" if all(s["steps_source"] == "C" for s in out) else "B_REPLAY",
                 "steps_recorded_at": replay_at, "replay_commit": ev._git_commit(), "retry_backoff_s": BACKOFF_S,
                 "data": "synthetic sandbox seeds; no real person, payment or licence"},
        "scenarios": out,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--evaluation", type=Path, help="evaluation JSON (default: latest results/evaluation_*.json)")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)
    sys.path.insert(0, str(ROOT))
    from scripts import evaluate as ev
    with tempfile.TemporaryDirectory(prefix="bridger-scenarios-") as tmp:
        ev.configure_environment(Path(tmp), "deterministic")  # blanks the model key: no credit can be spent
        data = asyncio.run(build(args.evaluation or latest_evaluation()))
        from backend.database import db
        db.reset_database()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    mism = [s["id"] for s in data["scenarios"] if s["replay_matches_m8_b"] is False]
    print(f"Wrote {args.out.relative_to(ROOT)}: {len(data['scenarios'])} scenarios, steps from "
          f"{data['meta']['steps_source']}; replay tool calls match M8 B: {'all' if not mism else 'NOT ' + ', '.join(mism)}")
    return 0 if not mism else 1


if __name__ == "__main__":
    raise SystemExit(main())
