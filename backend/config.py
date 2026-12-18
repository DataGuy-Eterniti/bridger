"""Runtime settings, read from the environment (.env at the repo root). Never log secret values."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(REPO_ROOT / ".env")

DEFAULT_SANDBOX_URL = "http://127.0.0.1:8000/sim"
DEFAULT_CONNECTOR_TIMEOUT_S = 5.0


def sandbox_url() -> str:
    return (os.getenv("SANDBOX_URL") or DEFAULT_SANDBOX_URL).rstrip("/")


def port() -> int:
    return int(os.getenv("PORT") or 8000)
