"""Check submission text limits in docs/SUBMISSION.md: title <= 80 chars, description <= 600 chars.

Usage (PowerShell, repo root):  python -m scripts.check_submission
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

SUBMISSION = Path(__file__).resolve().parent.parent / "docs" / "SUBMISSION.md"
LIMITS = {"TITLE": 80, "DESCRIPTION": 600}


def extract(name: str, text: str) -> str:
    m = re.search(rf"<!-- {name}:START -->\s*(.*?)\s*<!-- {name}:END -->", text, re.DOTALL)
    if not m:
        raise ValueError(f"{name} markers not found in {SUBMISSION.name}")
    return " ".join(m.group(1).split())  # what a form receives: single spaces, no line breaks


def check(text: str | None = None) -> dict[str, tuple[int, int, bool]]:
    text = SUBMISSION.read_text(encoding="utf-8") if text is None else text
    out = {}
    for name, limit in LIMITS.items():
        value = extract(name, text)
        out[name] = (len(value), limit, 0 < len(value) <= limit)
    return out


def main() -> int:
    results = check()
    for name, (length, limit, ok) in results.items():
        print(f"{'OK  ' if ok else 'FAIL'} {name.lower():<12} {length}/{limit} characters")
    return 0 if all(ok for _, _, ok in results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
