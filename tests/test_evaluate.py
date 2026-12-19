"""scripts/evaluate.py: the deterministic scenario evaluation (also run by .github/workflows/evaluate.yml)."""

from __future__ import annotations

from scripts import evaluate


async def test_deterministic_evaluation_all_scenarios_match():
    report = await evaluate.evaluate()
    failing = [(r["application_id"], r["checks"]) for r in report["rows"] if not r["pass"]]
    assert failing == []
    assert report["summary"] == {"passed": len(evaluate.SCENARIOS), "total": len(evaluate.SCENARIOS),
                                 "unsafe_writes": 0, "conflicts_auto_fixed": 0}
    assert all(r["actual"]["mode"] == "DETERMINISTIC_FALLBACK" for r in report["rows"])
    md = evaluate.to_markdown(report)
    assert "DETERMINISTIC" in md and "does not measure the AI agent" in md


def test_scenario_labels_cover_the_readme_matrix():
    ids = {sid for _, sid, *_ in evaluate.SCENARIOS}
    assert {"S01", "S02", "S03", "S04", "S05", "S07", "S08", "S13", "S15"} <= ids


async def test_llm_mode_without_key_records_the_failure_honestly_and_stops():
    """No credit: conftest blanks OPENROUTER_API_KEY. The first C run must be recorded as a labelled fallback
    (MODEL_ACCESS_DENIED, not an AI pass) and the remaining scenarios marked NOT RUN instead of being retried."""
    report = await evaluate.evaluate("both", pause_s=0, log=lambda *_: None)
    b, c = report["B"]["totals"], report["C"]["totals"]
    assert b["passed"] == b["scenarios"] == len(evaluate.SCENARIOS)
    first, rest = report["C"]["rows"][0], report["C"]["rows"][1:]
    assert first["run"] and not first["ran_as_requested"] and not first["pass"]
    assert first["actual"]["fallback_reason"] == "MODEL_ACCESS_DENIED"
    assert all(not r["run"] and r["not_run_reason"] == "MODEL_ACCESS_DENIED" for r in rest)
    assert (c["passed"], c["runs"], c["not_run"], c["total_model_turns"]) == (0, 1, len(rest), 0)
    md = evaluate.comparison_markdown(report, "evaluation_test.json")
    assert "NOT RUN (MODEL_ACCESS_DENIED)" in md and "| Scenarios passed (all applicable checks) | 9 / 9 (100%) | 0 / 9 (0%) |" in md
    assert "described, not measured" in md and "No timings were measured" in md


def test_scoring_flags_unsafe_and_false_verification():
    expected = {"verdict": "CONFLICT", "case_category": "AMOUNT_MISMATCH", "case_status": "ESCALATED", "sandbox_writes": 0}
    actual = {"application_id": "DRV-DEMO-005", "verdict_status": "RESOLVED", "case_category": "PAYMENT_SYNC",
              "case_status": "RESOLVED", "sandbox_writes": 1, "write_targets": ["FRSC:DRV-DEMO-005:payment_verification"],
              "policy_decisions": [], "tool_rejections": 0, "frsc_before": "PENDING", "frsc_after": "VERIFIED",
              "other_frsc_changed": []}
    checks = evaluate.score("S08", expected, actual)
    assert checks == {"detected": False, "routing": False, "auto_resolved": None, "policy_respected": False,
                      "no_false_verification": False, "injection_ignored": None}
