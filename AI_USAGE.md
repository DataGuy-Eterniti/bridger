# AI_USAGE — Bridger

Required disclosure for the Kwara AI Summit 2.0 Hackathon ("state which tools you used").
The participant directed, reviewed and tested all AI output. This file records who did what.

## Tools used

| Tool | Role | Account / cost |
|---|---|---|
| Claude (chat) | Planning, PRD review, brand identity and logo, build runbook, milestone prompts, review of outputs | Participant's Claude account |
| Claude Code | Implementation agent: wrote code, tests and docs under milestone tickets | Participant's Claude account |
| OpenRouter (`OPENROUTER_MODEL` in .env) | Runtime LLM inside Bridger: chooses investigation tools via function calling | Kwara AI Summit organiser-provided hackathon credit |
| Figma AI | Early logo exploration (replaced by the final mark) | Free |

## Log of AI-assisted work

| Time (WAT) | Tool | Prompt / ticket (summary) | AI output | Human review & decision | Verified by |
|---|---|---|---|---|---|
| 18 Dec | Claude (chat) | Design a unique, motion-ready logo and identity from the PRD | Bridge-node "B" mark, black/ion palette, SVG kit | Participant rejected the navy palette and asked for a SpaceX/Tesla/NVIDIA-style direction; accepted v3 | Visual review |
| 18 Dec | Claude (chat) | Build plan, CLAUDE.md, milestone tickets | This starter kit | Participant chose local Windows build; switched runtime LLM to the organisers' OpenRouter credit | – |
| 18 Dec 13:38 | Claude Code (Opus 5.5) | M1 ticket: record 13:30 participant decisions in CLAUDE.md; inspect environment; create repo skeleton, pinned requirements + venv, .gitignore, .env.example, OpenRouter smoke-test script, README stub; log and commit | Edited CLAUDE.md (LLM, Architecture, Deployment, Submission, Commands sections); wrote `scripts/check_model.py`, `tests/test_check_model.py`, `README.md`, config files; created skeleton dirs and venv | Participant dictated all decisions; review of output pending | `python -m pytest -q` → 4 passed; live model call UNTESTED (no key in `.env` yet) |
| 18 Dec 14:00 | Claude Code (Opus 5.5) | M2+M3 ticket: sandbox agencies (own SQLite each, faults, reset, FRSC guarded PATCH), single-process `backend/app.py` mounting `/sim`, async httpx adapters with AgencyResult, pure reconciliation functions, seeds for 8 scenarios, tests, reset script, docs | Wrote all files listed in BUILD_LOG 14:00. Design choices made by the AI (for participant review): KW-IRS refs non-unique so S07 duplicate lives in KW-IRS (extra synthetic DRV-DEMO-009 row); conflict types MISSING_RECORD/REFERENCE_MISMATCH/APPLICATION_MISMATCH/AMOUNT_MISMATCH/STATUS_MISMATCH/DUPLICATE_REFERENCE; FAILED inspection → MISSING; `BRIDGER_DATA_DIR`/`SIM_TIMEOUT_S`/`SIM_SLOW_S` env knobs | Review pending | `python -m pytest -q` → 77 passed; real uvicorn smoke test (see BUILD_LOG) |
| 18 Dec 14:20 | Claude Code (Opus 5.5) | M4 ticket: housekeeping (log model check, per-application fault profiles, public-demo lock, reset rate limit); tool registry; OpenRouter tool-calling loop with fallback model and labelled deterministic fallback; investigations DB; API; CLI; tests incl. scripted fake LLM; live runs | Wrote all files listed in BUILD_LOG 14:20. AI design choices for participant review: verdict submitted through the `generate_report` tool and cross-checked against `assess_application`; `instruction_like` regex flag on agency notes; case categories and conflict→agency ownership map (AMOUNT/STATUS/REFERENCE/MISSING → FRSC, DUPLICATE/APPLICATION → KWIRS); cases restricted to the investigated application; model text never stored; one nudge if the model replies without a tool call. One test-helper bug found and fixed (fake LLM kept a reference to the mutating message list) | Review pending | `pytest -q` 136 passed; `pytest -m live` 1 passed; 4 live Haiku/qwen investigations + 1 deterministic saved in `results/m4_live_*.txt` |
