"""Runtime settings, read from the environment (.env at the repo root) at call time.

Never log secret values. Functions (not constants) so tests can change env per test.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(REPO_ROOT / ".env")

DEFAULT_CONNECTOR_TIMEOUT_S = 5.0

# The organiser key permits ONLY these (CLAUDE.md, LLM). Never use any other id.
ALLOWED_MODELS = (
    "qwen/qwen3-coder",
    "qwen/qwen3-coder-next",
    "moonshotai/kimi-k2.7-code",
    "anthropic/claude-haiku-5.5",
    "anthropic/claude-sonnet-5.5",
)
DEFAULT_MODEL = "anthropic/claude-haiku-5.5"
DEFAULT_FALLBACK_MODEL = "qwen/qwen3-coder"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def port() -> int:
    return int(_env("PORT", "8000"))


def sandbox_url() -> str:
    return _env("SANDBOX_URL", f"http://127.0.0.1:{port()}/sim").rstrip("/")


def data_dir() -> Path:
    path = Path(_env("BRIDGER_DATA_DIR") or REPO_ROOT / "data")
    path.mkdir(parents=True, exist_ok=True)
    return path


# ------------------------------------------------------------------ LLM

def api_key() -> str:
    key = _env("OPENROUTER_API_KEY")
    return "" if key == "your-key-here" else key


def primary_model() -> str:
    return _env("OPENROUTER_MODEL", DEFAULT_MODEL)


def fallback_model() -> str:
    return _env("OPENROUTER_FALLBACK_MODEL", DEFAULT_FALLBACK_MODEL)


def token_budget() -> int:
    return int(_env("OPENROUTER_TOKEN_BUDGET", "2000000"))


def demo_max_llm_investigations() -> int:
    return int(_env("DEMO_MAX_LLM_INVESTIGATIONS", "40"))


def public_demo() -> bool:
    """BRIDGER_PUBLIC_DEMO=true on the public deployment (locks fault injection, Ops sign-up invite-only)."""
    return _env("BRIDGER_PUBLIC_DEMO").lower() in ("1", "true", "yes")


def agent_mode() -> str:
    mode = _env("BRIDGER_AGENT_MODE", "llm").lower()
    return mode if mode in ("llm", "deterministic") else "llm"


def http_referer() -> str:
    return f"http://localhost:{port()}"


# ------------------------------------------------------------------ policy / recovery / sandbox auth

EVIDENCE_MAX_AGE_S = 300  # policy: reads must be < 5 min old and from this investigation


def service_token() -> str:
    """Token Bridger presents to the FRSC sandbox for the one permitted write. Never logged."""
    return _env("SANDBOX_SERVICE_TOKEN")


def retry_backoff() -> tuple[float, ...]:
    raw = _env("RETRY_BACKOFF_S", "2,4,8")
    return tuple(float(x) for x in raw.split(",") if x.strip())


def retry_poll_s() -> float:
    return float(_env("RETRY_POLL_S", "1"))


def demo_reset_min_interval_s() -> float:
    return float(_env("DEMO_RESET_MIN_INTERVAL_S", "10"))
