# BRIDGER

**Agentic AI for Government Interoperability** — connecting government systems without replacing them.

Kwara AI Summit 2.0 Hackathon · Govern track · individual entry.

> Status: **work in progress (Milestone M1: repository skeleton).** Only the OpenRouter smoke-test
> script and its tests exist so far. Everything below marked "M2+" is planned, not yet built.

## What it does

Bridger is an exception-driven coordination layer for public-service workflows, starting with the driver's
licence journey across three independent agencies: state revenue (KW-IRS), vehicle inspection (VIO) and the
federal licensing authority (FRSC). An AI agent investigates when their records disagree (for example,
payment confirmed by revenue but still pending at FRSC), gathers evidence from each agency over its API,
applies only narrowly pre-authorised sandbox corrections that a deterministic policy engine approves,
recovers from outages with a persistent retry queue, and routes everything else to the responsible agency
with a full audit trail. It never issues licences or collects money. All agencies in this prototype are
**simulated sandboxes with synthetic data** — no real agency systems or personal data are used.

## How to run (Windows PowerShell, from the repo root)

Requirements: Python 3.12, Node 20+ (for the frontend, M6+), Git.

```powershell
# 1. setup
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env        # then edit .env and set OPENROUTER_API_KEY (never commit .env)

# 2. check the LLM connection (one small tool-calling request)
python -m scripts.check_model
python -m scripts.check_model --model qwen/qwen3-coder

# 3. tests
python -m pytest -q

# 4. run the app (M2+): one process serves /sim (agencies), /api (Bridger) and the UI at /
python -m uvicorn app:app --port 8000

# 5. frontend dev server (M6+, optional hot reload; proxies to :8000)
cd frontend; npm install; npm run dev
```

Without an API key (or once the hackathon key expires) Bridger is designed to run in a clearly labelled
**DETERMINISTIC FALLBACK** mode — not AI inference (M4+).

## AI agents and tools used

| Tool | Used for |
|---|---|
| Claude Code | Building: wrote code, tests and docs under milestone tickets directed by the participant |
| Claude (chat) | Planning, product requirements, brand/logo design, milestone prompts, review of outputs |
| OpenRouter models (runtime) | Inside Bridger, the agent chooses investigation tools via function calling. Default `anthropic/claude-haiku-5.5`, fallback `qwen/qwen3-coder` (organiser-provided hackathon key) |

Full disclosure of who did what: [AI_USAGE.md](AI_USAGE.md). Build history: [BUILD_LOG.md](BUILD_LOG.md).

## Open-source used

Python packages (pinned in [requirements.txt](requirements.txt)):

- [FastAPI](https://github.com/fastapi/fastapi) — web framework
- [Uvicorn](https://github.com/encode/uvicorn) — ASGI server
- [HTTPX](https://github.com/encode/httpx) — HTTP client for agency connectors
- [Pydantic](https://github.com/pydantic/pydantic) — data validation
- [python-dotenv](https://github.com/theskumar/python-dotenv) — `.env` loading
- [openai (Python SDK)](https://github.com/openai/openai-python) — OpenAI-compatible client for OpenRouter
- [pytest](https://github.com/pytest-dev/pytest) and [pytest-asyncio](https://github.com/pytest-dev/pytest-asyncio) — tests

Frontend packages will be listed here when the frontend is added (M6).

## Disclaimer

Simulated agency data only. Not affiliated with or endorsed by KW-IRS, VIO, FRSC or any government body.
