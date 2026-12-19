"""Submission text limits (docs/SUBMISSION.md) and the AI-reviewer summary (frontend/public/llms.txt)."""

from __future__ import annotations

from pathlib import Path

import pytest

from scripts import check_submission

ROOT = Path(__file__).resolve().parent.parent


def test_title_and_description_within_limits():
    results = check_submission.check()
    assert results["TITLE"][2], f"title is {results['TITLE'][0]} chars (max 80)"
    assert results["DESCRIPTION"][2], f"description is {results['DESCRIPTION'][0]} chars (max 600)"


def test_checker_rejects_over_limit_text():
    long = "<!-- TITLE:START -->" + "x" * 81 + "<!-- TITLE:END -->" \
           "<!-- DESCRIPTION:START -->" + "y" * 601 + "<!-- DESCRIPTION:END -->"
    results = check_submission.check(long)
    assert results["TITLE"] == (81, 80, False) and results["DESCRIPTION"] == (601, 600, False)


def test_checker_requires_markers():
    with pytest.raises(ValueError):
        check_submission.check("no markers here")


def test_description_makes_no_unbuilt_claims():
    desc = check_submission.extract("DESCRIPTION", (ROOT / "docs" / "SUBMISSION.md").read_text(encoding="utf-8"))
    assert "vehicle" not in desc.lower()  # MVAA vehicle scenario (P1) was not built
    assert "simulated" in desc.lower() and "synthetic" in desc.lower()


def test_llms_txt_summarises_bridger_for_ai_reviewers():
    text = (ROOT / "frontend" / "public" / "llms.txt").read_text(encoding="utf-8")
    for needle in ("# Bridger", "Simulated", "synthetic", "Enter as Ops (demo)", "Enter as VIO officer (demo)", "DRV-DEMO-001",
                   "DRV-DEMO-008", "https://github.com/DataGuy-Eterniti/bridger", "README", "EVALUATION",
                   "AI_USAGE.md", "deterministic"):
        assert needle in text, needle


async def test_llms_txt_is_served_at_root(http, tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Bridger</title>", encoding="utf-8")
    (dist / "llms.txt").write_text((ROOT / "frontend" / "public" / "llms.txt").read_text(encoding="utf-8"),
                                   encoding="utf-8")
    monkeypatch.setenv("BRIDGER_FRONTEND_DIST", str(dist))
    r = await http.get("/llms.txt")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/plain") and "# Bridger" in r.text
