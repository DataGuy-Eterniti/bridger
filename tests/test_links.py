"""Submission docs: every relative link resolves, anchors exist, no localhost links, no secrets, links bar mirrored.

Offline only (CI has no network): the live demo URL was checked by hand with curl (BUILD_LOG, 19 Dec).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DEMO = "https://eterniti-bridger.hf.space"
DOCS = [ROOT / "README.md", ROOT / "docs" / "SUBMISSION.md"]
LLMS = ROOT / "frontend" / "public" / "llms.txt"
DESCRIPTION = ("Agentic Governance System for Public Service: an AI agent that investigates KW-IRS, VIO and FRSC record "
               "mismatches, fixes routine cases behind a policy gate and routes the rest.")
LINK = re.compile(r"\]\(([^)\s]+)\)|(?:href|src|srcset)=\"([^\"]+)\"")
SECRETS = re.compile(r"sk-or-v1-[0-9a-f]{8,}|OPENROUTER_API_KEY=(?!your-key-here)\S+|" + "bridger-demo-" + "2026")
LOCAL = re.compile(r"https?://(localhost|127\.0\.0\.1|0\.0\.0\.0)", re.I)


def _strip_code(text: str) -> str:
    """Fenced code blocks hold commands (e.g. local run instructions), not links."""
    return re.sub(r"```.*?```", "", text, flags=re.S)


def _slug(heading: str) -> str:
    """GitHub heading anchor."""
    s = re.sub(r"[^\w\- ]", "", heading.strip().lower())
    return s.replace(" ", "-")


def _links(path: Path) -> list[str]:
    return [a or b for a, b in LINK.findall(_strip_code(path.read_text(encoding="utf-8")))]


@pytest.mark.parametrize("doc", DOCS, ids=lambda p: p.name)
def test_relative_links_and_anchors_resolve(doc):
    text = doc.read_text(encoding="utf-8")
    anchors = {_slug(h) for h in re.findall(r"^#{1,6} (.+)$", _strip_code(text), flags=re.M)}
    missing = []
    for link in _links(doc):
        if re.match(r"^(https?:|mailto:)", link):
            continue
        if link.startswith("#"):
            if link[1:] not in anchors:
                missing.append(link)
            continue
        target = (doc.parent / link.split("#")[0]).resolve()
        if not target.exists():
            missing.append(link)
    assert missing == []


@pytest.mark.parametrize("doc", [*DOCS, LLMS], ids=lambda p: p.name)
def test_no_localhost_links_no_plain_http_no_secrets(doc):
    text = doc.read_text(encoding="utf-8")
    urls = [u for u in _links(doc) if u.startswith("http")] + re.findall(r"https?://[^\s)\"'<>]+", _strip_code(text))
    assert [u for u in urls if LOCAL.match(u)] == []
    assert [u for u in urls if u.startswith("http://")] == []
    assert SECRETS.search(text) is None


def test_llms_txt_paths_exist():
    text = LLMS.read_text(encoding="utf-8")
    paths = re.findall(r"(?<![\w/.])((?:results|docs|tests|scripts|backend|frontend|research|data)/[\w./*-]*[\w*/])", text)
    paths += re.findall(r"(?<![\w/.])([A-Z_]+\.md)\b", text)
    missing = [p for p in paths if not any(ROOT.glob(p.rstrip("/")))]
    assert paths and missing == []


@pytest.mark.parametrize("doc", [*DOCS, LLMS], ids=lambda p: p.name)
def test_links_bar_is_mirrored(doc):
    text = doc.read_text(encoding="utf-8")
    assert DEMO in text and f"{DEMO}/scenarios" in text and "EVALUATION.md" in text
    for marker in ("VIDEO", "DECK"):
        m = re.search(rf"<!-- {marker} -->(.*?)<!-- /{marker} -->", text)
        assert m, marker
        # Until filled in, a placeholder text, never a broken link.
        value = m.group(1).strip()
        assert value == "coming at submission" or re.fullmatch(r'https://\S+|<a href="https://[^"]+">[^<]+</a>', value)


def test_readme_opens_with_the_one_line_description():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    assert f"<p align=\"center\">{DESCRIPTION}</p>" in text
    assert text.index(DESCRIPTION) < text.index("Live demo:") < text.index("## ")
