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
