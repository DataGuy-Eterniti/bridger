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
