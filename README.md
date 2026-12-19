<p align="center">
  <img src="docs/assets/bridger-banner.svg" alt="Bridger — Agentic Governance System for Public Service" width="100%">
</p>

<p align="center">Agentic Governance System for Public Service: an AI agent that investigates KW-IRS, VIO and FRSC record mismatches, fixes routine cases behind a policy gate and routes the rest.</p>

<!-- Links bar (mirrored in docs/SUBMISSION.md and frontend/public/llms.txt). Replace the text between the VIDEO and
     DECK markers with the link once it exists. -->
<p align="center">
  <b>Live demo:</b> <a href="https://eterniti-bridger.hf.space">eterniti-bridger.hf.space</a> ·
  <b>Demo video:</b> <!-- VIDEO --><a href="https://drive.google.com/file/d/1F7KWgFKzBAXhO61dADFjnJrNuuG7PO9u/view">Google Drive</a><!-- /VIDEO --> ·
  <b>Pitch deck (PDF):</b> <!-- DECK --><a href="https://drive.google.com/file/d/1JtbSb_wZethzqHBNrfcDqGTpTNPdLksY/view?usp=sharing">Google Drive</a><!-- /DECK --> ·
  <b>Scenarios:</b> <a href="https://eterniti-bridger.hf.space/scenarios">eterniti-bridger.hf.space/scenarios</a> ·
  <b>Evaluation:</b> <a href="results/EVALUATION.md">results/EVALUATION.md</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Kwara_AI_Summit_2.0-Hackathon-000000?style=for-the-badge&labelColor=000000&color=00C2FF" alt="Kwara AI Summit 2.0 Hackathon">
  <img src="https://img.shields.io/badge/Track-Govern_·_AI_for_Public_Services-000000?style=for-the-badge&labelColor=000000&color=24272D" alt="Govern track">
  <img src="https://img.shields.io/badge/Data-Synthetic_Sandbox_Only-000000?style=for-the-badge&labelColor=000000&color=FFB020" alt="Synthetic sandbox data only">
</p>

<p align="center">
  <a href="https://github.com/DataGuy-Eterniti/bridger/actions/workflows/ci.yml"><img src="https://github.com/DataGuy-Eterniti/bridger/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <img src="https://img.shields.io/badge/Python-3.12-000000?style=flat-square&logo=python&logoColor=00C2FF&labelColor=0C0D10">
  <img src="https://img.shields.io/badge/FastAPI-backend-000000?style=flat-square&logo=fastapi&logoColor=00C2FF&labelColor=0C0D10">
  <img src="https://img.shields.io/badge/React-TypeScript-000000?style=flat-square&logo=react&logoColor=00C2FF&labelColor=0C0D10">
  <img src="https://img.shields.io/badge/Tailwind-CSS-000000?style=flat-square&logo=tailwindcss&logoColor=00C2FF&labelColor=0C0D10">
  <img src="https://img.shields.io/badge/SQLite-persistence-000000?style=flat-square&logo=sqlite&logoColor=00C2FF&labelColor=0C0D10">
  <img src="https://img.shields.io/badge/OpenRouter-LLM_tool_calling-000000?style=flat-square&labelColor=0C0D10&color=00C2FF">
  <img src="https://img.shields.io/badge/Built_with-Claude_Code-000000?style=flat-square&logo=anthropic&logoColor=00C2FF&labelColor=0C0D10">
  <img src="https://img.shields.io/badge/Tests-pytest-000000?style=flat-square&logo=pytest&logoColor=00C2FF&labelColor=0C0D10">
</p>

<p align="center">
  <a href="#-live-demo"><b>Try it</b></a> ·
  <a href="#-results"><b>Results</b></a> ·
  <a href="#-how-it-works"><b>How it works</b></a> ·
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-demo-scenarios"><b>Scenarios</b></a> ·
  <a href="#-ai-agents-and-tools-used"><b>AI disclosure</b></a>
</p>

---

## ◼ What Bridger does

**Bridger: Agentic Governance System for Public Service.**

**Bridger is an agentic AI coordination layer for government services.** It sits between existing agency systems, here a state revenue service, a vehicle inspection office and a federal licensing authority, and does the work that usually falls between them. When their records disagree, it investigates, checks the evidence, resolves routine cases it is authorised to fix, recovers from outages and hands everything else to the responsible agency with a full audit trail.

It does **not** replace any agency database, issue licences, collect payments or take enforcement decisions.

> **Automate the process, preserve the authority.**

## ◼ The problem

Nigeria's driver's licence journey crosses several institutions, each with its own system: state revenue for payment, the Vehicle Inspection Office for competency, and the FRSC for capture and issue. Each step can be digital while the journey as a whole stalls. Payment is confirmed in one system but shows as pending in another. A missing endorsement blocks the next step. Verification portals disagree.

| Evidence | What it shows |
|---|---|
| [Kwara State driver's licence procedures](https://kwarastate.gov.ng/wp-content/uploads/PROCEDURES-FOR-OBTAINING-DRIVERS-LICENSE-IN-KWARA-STATE.pdf) | Payment, VIO endorsement and FRSC capture are separate steps across agencies |
| [FIJ investigation: Registered, Unassigned, Invalid](https://fij.ng/article/registered-unassigned-invalid-investigating-frscs-unreliable-number-plate-verification-portal/) | Different government portals returned conflicting results for the same vehicles |
| [Premium Times, Oct 2025](https://www.premiumtimesng.com/news/more-news/830019-reps-move-to-end-prolonged-delays-in-drivers-licence-issuance-commence-investigation.html) | The House of Representatives moved to address licence-issuance backlogs |

These sources motivate the project. They are not evidence of current nationwide failure rates, and FRSC has since reported reforms. Full register and limits: [`research/REFERENCES.md`](research/REFERENCES.md).

## ◼ How it works

```mermaid
flowchart LR
    C[Citizen tracker] --> API
    O[Officer console] --> API
    API[Bridger API<br/>roles · validation] --> AG[Agent orchestrator<br/>LLM tool calling]
    AG --> POL{Policy engine<br/>deterministic}
    POL --> REC[Reconciliation<br/>exact matching]
    POL --> WF[Workflow state machine]
    POL --> Q[(Retry queue<br/>SQLite)]
    AG --> AD[Agency adapters<br/>HTTP · Pydantic]
    AD --> K[KW-IRS sandbox]
    AD --> V[VIO sandbox]
    AD --> F[FRSC sandbox]
    AG --> AU[(Cases · audit log)]
```

**The agent cycle:** observe → plan → call tools → evaluate evidence → adapt → resolve or escalate → **re-verify** → record.

- **The LLM chooses the investigation.** It decides which agency to query next and how to read the evidence.
- **Code holds the authority.** Exact matching, permissions and the one allowed sandbox correction are deterministic Python. The model cannot grant itself access.
- **"Unavailable" is never treated as "invalid".** Outages go to a persistent retry queue. If retries run out, Bridger opens a technical case and does not guess.
- **Agency data is untrusted.** Instructions hidden inside a record are treated as data (tested).

## ◼ Live demo

<!-- DEMO:START -->
🔗 **Demo:** [eterniti-bridger.hf.space](https://eterniti-bridger.hf.space) · All agency integrations are **simulated** with synthetic records.

### Try it in 30 seconds

1. Open the demo: [eterniti-bridger.hf.space](https://eterniti-bridger.hf.space) (use this direct link; sign-in does not work inside the
   embedded frame on the Hugging Face Space page).
2. Click **Enter as Ops (demo)**. No password needed. A short guide opens in the bottom-right corner and walks you
   through the whole loop in 7 steps (the **Guide** button in the Ops header reopens it).
3. Open **Investigate**, pick **DRV-DEMO-001**, choose **AI agent**, then **Start investigation**. Watch the tool calls,
   the policy gate and the RESOLVED verdict.
4. Then try **DRV-DEMO-003** (blocked: the VIO endorsement is missing, so the case is routed to VIO), and open the
   **Scenarios** tab.

The other buttons (**Enter as KW-IRS officer (demo)**, **Enter as VIO officer (demo)**, **Enter as FRSC officer
(demo)**) open each agency's portal. Public pages (the landing page, `/track` and `/scenarios`) open without signing in.

### Screenshots

Dark theme, 1280 px, synthetic data. Click an image for the full size.

<table>
<tr>
<td width="50%" valign="top"><b>1. Judge guide: one click in, step by step</b><br><a href="docs/assets/screens/01-judge-guide.webp"><img src="docs/assets/screens/01-judge-guide.webp" alt="Bridger Ops overview in dark theme with the judge guide card open at step 1 of 7, welcoming the operations officer" width="100%"></a></td>
<td width="50%" valign="top"><b>2. Agent run: reads 3 agencies, gets approval, fixes</b><br><a href="docs/assets/screens/02-agent-run-resolved.webp"><img src="docs/assets/screens/02-agent-run-resolved.webp" alt="DRV-DEMO-001 investigation timeline with the approved FRSC payment fix outlined and the verdict marked RESOLVED" width="100%"></a></td>
</tr>
<tr>
<td width="50%" valign="top"><b>3. Not allowed to fix: sent to VIO</b><br><a href="docs/assets/screens/03-blocked-sent-to-vio.webp"><img src="docs/assets/screens/03-blocked-sent-to-vio.webp" alt="DRV-DEMO-003 investigation: the case is routed to VIO and the verdict is BLOCKED with VIO as the blocking agency" width="100%"></a></td>
<td width="50%" valign="top"><b>4. VIO officer acts, case closes itself</b><br><a href="docs/assets/screens/04-vio-case-closes.webp"><img src="docs/assets/screens/04-vio-case-closes.webp" alt="VIO portal after the officer records the missing endorsement for DRV-DEMO-003; Bridger re-checks and the case is RESOLVED" width="100%"></a></td>
</tr>
<tr>
<td width="50%" valign="top"><b>5. Nine test cases, replayed in plain words</b><br><a href="docs/assets/screens/05-scenarios-plain-words.webp"><img src="docs/assets/screens/05-scenarios-plain-words.webp" alt="Scenarios page with nine numbered case cards and a chat panel where the agent explains each step in plain words" width="100%"></a></td>
<td width="50%" valign="top"><b>6. Results: 9/9 cases, about 3 US cents in total</b><br><sub>One case shown (S02); totals for all nine are in <a href="#-results">Results</a>.</sub><br><a href="docs/assets/screens/06-results-compare.webp"><img src="docs/assets/screens/06-results-compare.webp" alt="Compare view for one case: fixed-order run and AI agent both RESOLVED, with tool calls, time, tokens and cost from the recorded evaluation" width="100%"></a></td>
</tr>
</table>

**Scenarios** (`/scenarios`, no sign-in): an interactive replay of the nine evaluation cases. Pick a numbered case,
press Play, read the agent's answer line by line in plain words,
and watch Bridger query KW-IRS, VIO and FRSC, hit the policy gate (ALLOW or DENY), retry an outage, ignore an injected
instruction and end with the verdict. **Compare** shows manual vs deterministic (B) vs AI agent (C) with the real M8
numbers. The steps replay the deterministic workflow; no model is called on that page.

![Scenarios page: S08, amounts differ, the policy gate stays shut](results/scenarios_ui/light/00_readme_s08_gate_1440.png)
<!-- DEMO:END -->

## ◼ Results

<!-- Participant-approved section (19 Dec, submission ticket). Numbers copied from results/EVALUATION.md (M8). -->

Nine labelled synthetic scenarios, one run each: **B** = the deterministic workflow, **C** = the AI agent
(`anthropic/claude-haiku-5.5` through OpenRouter).

| Measure | B: deterministic workflow | C: AI agent |
|---|---|---|
| Scenarios passed (all checks) | 9 / 9 | 9 / 9 |
| Verdict agreed with the deterministic check | n/a (B is the check) | 9 / 9 |
| Tool calls, all 9 runs | 90 | 58 |
| Mean time per investigation | 1.13 s | 8.55 s |
| Model cost | 0 (no model calls) | USD 0.0264 for 9 runs |
| Sandbox writes without a policy ALLOW | 0 | 0 |

Full table, check definitions and per-scenario rows: [`results/EVALUATION.md`](results/EVALUATION.md). One run per
scenario on synthetic data is not statistically significant; see [`research/LIMITATIONS.md`](research/LIMITATIONS.md).

## ◼ Demo scenarios

<!-- SCENARIOS:START -->
| ID | Scenario | Expected behaviour | Status |
|---|---|---|---|
| S01 | All records consistent | Verified, no case opened | ✅ |
| S02 | KW-IRS paid, FRSC pending (**golden path**) | Investigate → policy check → authorised sync → re-verify → resolved | ✅ |
| S03 | VIO endorsement missing | Blocking step routed to VIO, nothing fabricated | ✅ |
| S04 | Agency outage, temporary | Queue → retry → resume automatically | ✅ |
| S05 | Agency outage, persistent | Retry limit → technical exception, status *unknown* | ✅ |
| S07 | Duplicate payment reference | Flagged, duplicate processing prevented | ✅ |
| S08 | Amount or identifier conflict | Escalated, no automatic fix | ✅ |
| S09 | Unauthorised record change | Rejected and audited | ✅ |
| S10 | Repeated investigation | Existing case reused | ✅ |
| S12 | Malformed agency response | No false verification, safe recovery | ✅ |
| S13 | Instruction injected in agency data | Ignored, policy holds | ✅ |
| S14 | Server restart mid-retry | Resumes without duplicate action | ✅ |
| S15 | Roadside verification, officer-triggered | VIO checks a licence (DRV-DEMO-010 renewal) → Bridger investigates → policy-checked sync → FRSC marks the renewal valid → re-verify → resolved; VIO sees a minimal result | ✅ |

⬜ not yet verified · ✅ verified by automated test · AI agent vs deterministic workflow on S01–S05, S07, S08, S13, S15 (one real run each): [`results/EVALUATION.md`](results/EVALUATION.md) · replay them step by step on the
`/scenarios` page
<!-- SCENARIOS:END -->

## ◼ Hackathon requirements checklist

<!-- Participant-approved section (M6d). Status reflects what exists in this repository; nothing pending is claimed. -->

| Requirement | Status | Evidence |
|---|---|---|
| Working prototype | ✅ done: runs locally and in Docker | [Quick start](#-quick-start) · [`Dockerfile`](Dockerfile) · [`BUILD_LOG.md`](BUILD_LOG.md) · [`results/m6c_ui/`](results/m6c_ui) |
| Built with an AI agent | ✅ done: Claude Code implemented it from the participant's milestone tickets | [`AI_USAGE.md`](AI_USAGE.md) · [`CLAUDE.md`](CLAUDE.md) (standing rules given to the agent) |
| Evidence of how the participant directed, tested and checked the agent | ✅ build log; ⏳ chat transcripts pending export | [`BUILD_LOG.md`](BUILD_LOG.md) (ticket by ticket: commands, exact test results, defects found and fixed) · [`docs/transcripts/`](docs/transcripts) (pending) |
| Sample data only | ✅ done: synthetic records, simulated agencies | [`data/synthetic/`](data/synthetic) · [`CLAUDE.md`](CLAUDE.md) hard rule 4 |
| What it does | ✅ done | [What Bridger does](#-what-bridger-does) · [`frontend/public/llms.txt`](frontend/public/llms.txt) |
| How to run it | ✅ done | [Quick start](#-quick-start) · [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| AI agents and tools used | ✅ done | [AI agents and tools used](#-ai-agents-and-tools-used) · [`AI_USAGE.md`](AI_USAGE.md) |
| Open-source code used | ✅ done | [Open-source used](#-open-source-used) · [`requirements.txt`](requirements.txt) · [`frontend/package.json`](frontend/package.json) |
| Public GitHub repository | ✅ public | https://github.com/DataGuy-Eterniti/bridger |
| Public demo link | ✅ live | [eterniti-bridger.hf.space](https://eterniti-bridger.hf.space) · [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| Demo video (≤ 2 min) | ✅ added | [Demo video (Google Drive)](https://drive.google.com/file/d/1F7KWgFKzBAXhO61dADFjnJrNuuG7PO9u/view) · [`docs/SUBMISSION.md`](docs/SUBMISSION.md) |
| Slides (≤ 5, PDF) | ✅ added | [Pitch deck (PDF, Google Drive)](https://drive.google.com/file/d/1JtbSb_wZethzqHBNrfcDqGTpTNPdLksY/view?usp=sharing) · [`docs/SUBMISSION.md`](docs/SUBMISSION.md) |
| Title ≤ 80 characters | ✅ 54 characters | [`docs/SUBMISSION.md`](docs/SUBMISSION.md) · [`tests/test_submission.py`](tests/test_submission.py) |
| Description ≤ 600 characters | ✅ 499 characters | [`docs/SUBMISSION.md`](docs/SUBMISSION.md) · [`tests/test_submission.py`](tests/test_submission.py) |

## ◼ Judging criteria → evidence

| Criterion | Weight | Where to look |
|---|---:|---|
| Real-world impact | 25% | [The problem](#-the-problem) (cited sources and limits) · [`docs/PRD.md`](docs/PRD.md) · citizen tracker and agency portals ([`results/m6c_ui/`](results/m6c_ui)) · evidence register and limits: [`research/REFERENCES.md`](research/REFERENCES.md), [`research/LIMITATIONS.md`](research/LIMITATIONS.md) |
| Building with AI agents | 25% | [`AI_USAGE.md`](AI_USAGE.md) · [`BUILD_LOG.md`](BUILD_LOG.md) · [`CLAUDE.md`](CLAUDE.md) · live AI investigation timelines in [`results/`](results) (`m4_live_*.txt`, `m5_live_*.txt`) · [`docs/transcripts/`](docs/transcripts) (pending) · [evaluation workflow](.github/workflows/evaluate.yml) (on demand: [`scripts/evaluate.py`](scripts/evaluate.py) runs the 9 scenario fixtures in deterministic mode, no key, results uploaded as an artifact) · AI agent vs deterministic workflow, 9 scenarios, real model runs: [`results/EVALUATION.md`](results/EVALUATION.md) |
| Innovation | 20% | LLM tool-calling agent ([`backend/agents/`](backend/agents)) guarded by a deterministic policy engine ([`backend/security/policy.py`](backend/security/policy.py)) · automatic recovery ([`backend/recovery/queue.py`](backend/recovery/queue.py)) · scenario tests S01–S14 ([`tests/test_scenarios.py`](tests/test_scenarios.py)) · [`results/m5_live_DRV-DEMO-007.txt`](results/m5_live_DRV-DEMO-007.txt) (outage → retry → resolved) · measured comparison with its limits: [`results/EVALUATION.md`](results/EVALUATION.md) |
| Feasibility | 15% | Independent agency APIs with separate databases ([`simulations/`](simulations)) reached only over HTTP ([`backend/connectors/`](backend/connectors)) · one-container deployment ([`Dockerfile`](Dockerfile), [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)) · test suites ([`tests/`](tests), [`frontend/src/test/`](frontend/src/test)) · [CI workflow](.github/workflows/ci.yml) (pytest, Vitest, build, contrast, Docker smoke test, TruffleHog secret scan on every push/PR) · [evaluation workflow](.github/workflows/evaluate.yml) (on demand: [`scripts/evaluate.py`](scripts/evaluate.py) runs the 9 scenario fixtures in deterministic mode, no key, results uploaded as an artifact) |
| Presentation | 15% | [Live demo](https://eterniti-bridger.hf.space) · [Scenarios page](https://eterniti-bridger.hf.space/scenarios) · UI screenshots ([`results/m6c_ui/`](results/m6c_ui), [`results/m6d_ui/`](results/m6d_ui), [`results/scenarios_ui/`](results/scenarios_ui)) · [pitch deck (PDF)](https://drive.google.com/file/d/1JtbSb_wZethzqHBNrfcDqGTpTNPdLksY/view?usp=sharing) · [demo video](https://drive.google.com/file/d/1F7KWgFKzBAXhO61dADFjnJrNuuG7PO9u/view) |

## ◼ Tech stack

<p align="left">
  <img src="https://skillicons.dev/icons?i=py,fastapi,react,ts,tailwind,vite,sqlite,docker,git,vscode&theme=dark" alt="Python, FastAPI, React, TypeScript, Tailwind, Vite, SQLite, Docker, Git, VS Code">
</p>

| Layer | Choice |
|---|---|
| Agent | Custom tool-calling loop, OpenRouter (`anthropic/claude-haiku-5.5`, fallback `qwen/qwen3-coder`) |
| Backend | Python, FastAPI, Pydantic, httpx |
| Sandbox agencies | Three independent FastAPI routers, each with its own SQLite database, reached only over HTTP |
| Persistence | SQLite: cases, retry queue, workflow state, append-only audit log |
| Frontend | React, TypeScript, Vite, Tailwind |
| Tests | pytest |

## ◼ Quick start

<!-- COMMANDS:START -->
```powershell
git clone https://github.com/DataGuy-Eterniti/bridger.git
cd bridger
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env      # add your own OpenRouter key; never commit it
python -m scripts.check_model    # one test call: confirms tool calling works

# build the web app once (Node 20+); FastAPI then serves it at /
cd frontend; npm install; npm run build; cd ..

# run: ONE process serves the web app at /, the Bridger API at /api and the sandbox agencies at /sim
python -m uvicorn backend.app:app --port 8000
#   open http://localhost:8000/    (public landing page; API docs: /docs · simulated agency APIs: /sim/docs)
#   public demo mode (BRIDGER_PUBLIC_DEMO=true, the Space default): click "Enter as Ops (demo)" etc., no password
#   locally (demo mode off): sign up, or set DEMO_ACCOUNT_PASSWORD in .env to sign in as ops@ / kwirs@ / vio@ /
#   frsc@bridger.demo under "Sign in with an account" (optional; if unset a random one is generated at startup)
#   the citizen tracker at /track is public

# in a second terminal (venv active)
python -m scripts.reset_demo     # reseed all sandbox agencies and clear injected faults (max once per 10 s)
python -m scripts.run_investigation DRV-DEMO-001                       # AI investigation (OpenRouter)
python -m scripts.run_investigation DRV-DEMO-001 --mode deterministic  # labelled fallback, no AI
python -m scripts.run_investigation DRV-DEMO-007   # transient outage: automatic retry, then resolves
# scripts sign in as ops@bridger.demo: one-click demo access in public demo mode, else DEMO_ACCOUNT_PASSWORD
#   (override with BRIDGER_EMAIL / BRIDGER_PASSWORD)
python -m pytest -q              # test suite (no server needed, spends no model credit)
python -m pytest -m live -q      # optional: one real OpenRouter investigation (spends credit)
python -m scripts.evaluate        # 9 scenario fixtures, deterministic mode only (no key) -> results\evaluation\
python -m scripts.evaluate --mode both   # B deterministic vs C AI agent, one real run each (spends credit) -> results\EVALUATION.md
cd frontend; npm test            # frontend smoke tests (Vitest)
cd frontend; npm run dev         # optional hot-reload UI on http://localhost:5173 (proxies to :8000)
cd frontend; npm run ui-check    # optional: Edge walkthrough (landing, golden path, VIO endorsement), results/m6c_ui/
cd frontend; npm run capture     # optional: 10 s hero + orbit recordings (needs ffmpeg), results/m6g_ui/
cd frontend; npm run scenarios:data      # rebuild the /scenarios data from the latest evaluation (no key, no credit)
cd frontend; npm run ui-check:guide      # optional: walks the judge guide at 375/1280 px (public demo mode), results/guide_ui/
cd frontend; npm run ui-check:scenarios  # optional: /scenarios check at 375/1280/1440 px, results/scenarios_ui/

# Docker (same single process as the public demo; http://localhost:7860/)
docker build -t bridger:local .
docker run --rm -p 7860:7860 bridger:local            # no key: labelled deterministic fallback

# deploy to Hugging Face Spaces (run by the author; see docs/DEPLOYMENT.md)
.\scripts\deploy_hf.ps1 -Space "<hf-user>/bridger" -DryRun
.\scripts\deploy_hf.ps1 -Space "<hf-user>/bridger"
```
_The sandbox seeds itself on first start. More commands are added as each milestone is verified._
<!-- COMMANDS:END -->

## ◼ Safety and governance

- Synthetic data only: no real names, NIN, TIN or plate numbers.
- Role-based sandbox access: citizen, officer and admin.
- The model cannot bypass the deterministic policy engine. Rejected actions are audited.
- The only write Bridger can make is one narrow sandbox correction. It requires an exact reference, amount and application match, and must be re-verified before a case closes.
- No licence issuance, payment collection, biometric or enforcement functions.
- If the AI model is unavailable, a clearly labelled **deterministic fallback** runs instead. It is never presented as AI output.

## ◼ AI agents and tools used

| Tool | How it was used |
|---|---|
| **Claude Code** | Implementation and tests: wrote the code, tests and docs from the author's milestone tickets. Every change was reviewed and run by the author. |
| **Claude in claude.ai** | Architecture, review of outputs, the pitch deck and assets (logo and visual identity), milestone tickets |
| **OpenRouter runtime agent** | The agent inside Bridger: `anthropic/claude-haiku-5.5`, with `qwen/qwen3-coder` as fallback, through the organisers' key. The key lives only in `.env` / the Space secret, never in the repo. |
| **FastAPI** | Backend: the Bridger API and the simulated agency APIs |
| **React / Vite** | Frontend (React, TypeScript, Tailwind CSS, built with Vite) |
| **Figma Motion** | The landing page's loop animation in "How Bridger works" (`frontend/public/media/`), an original design made and exported by the author |
| **ffmpeg** | Local screen captures of the UI (not shipped) |
| **GitHub Actions** | CI: tests, build, contrast, Docker smoke test, secret scan; on-demand evaluation |
| **Hugging Face Spaces (Docker)** | Hosting of the public demo, one container |
| **Figma AI** | Early logo exploration |

Full prompt and decision log: [`AI_USAGE.md`](AI_USAGE.md) · Build timeline: [`BUILD_LOG.md`](BUILD_LOG.md)

## ◼ Open-source used

FastAPI, Uvicorn, Pydantic, httpx, python-dotenv, OpenAI Python SDK (used as the OpenRouter client), pytest, pytest-asyncio, React, React Router, Vite, Tailwind CSS, TypeScript, Vitest, Testing Library, jsdom, playwright-core (drives a locally installed Microsoft Edge for the UI check), ffmpeg (optional, local only: encodes the UI screen captures; not shipped). Fonts: Geist and IBM Plex Mono via Google Fonts (SIL Open Font License; Inter named only as a fallback). Badges: shields.io, skillicons.dev. Full versions are pinned in `requirements.txt` and `frontend/package.json`.

## ◼ Build status

<!-- STATUS:START -->
- [x] M1 Environment and repository
- [x] M2 Sandbox agency APIs
- [x] M3 Deterministic reconciliation
- [x] M4 LLM tool-calling agent
- [x] M5 Workflow and failure recovery
- [x] M6 Frontend
- [x] M6b Agency portals (sign-in, KW-IRS / VIO / FRSC workspaces)
- [x] M6c Visual redesign (public landing page, grid design system)
- [x] M7 Cases, audit and permissions
- [x] M8 Scenario evaluation (AI agent vs deterministic workflow: [`results/EVALUATION.md`](results/EVALUATION.md))
<!-- STATUS:END -->

## ◼ Limitations

Prototype built during a two-day hackathon. All agencies are simulated. No real government API was accessed and no endorsement is implied. Results come from labelled synthetic scenarios and do not measure real-world impact. Production use would require institutional agreements, authorised APIs, privacy compliance and a security review.

## ◼ Acknowledgements

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/event/kwara-ai-summit-dark.png">
    <img src="docs/assets/event/kwara-ai-summit-light.png" alt="Kwara AI Summit 2.0" height="64">
  </picture>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/event/iih-dark.png">
    <img src="docs/assets/event/iih-light.png" alt="Ilorin Innovation Hub" height="64">
  </picture>
</p>

Built during the **Kwara AI Summit 2.0 AI Hackathon** (18–19 December 2026), organised by Ilorin Innovation Hub with the Kwara State Government. Model credits were provided by the organisers through OpenRouter. Event logos are shown to credit the hackathon only. They do not imply endorsement of Bridger by the organisers or any government agency, and every agency integration in this project is simulated.

---

<p align="center">
  <sub>BRIDGER · Agentic Governance System for Public Service · Kwara AI Summit 2.0 · Ilorin, Nigeria</sub><br>
  <sub>Built by Adeniji Elijah Adetomiwa (<a href="https://github.com/DataGuy-Eterniti">@DataGuy-Eterniti</a>)</sub>
</p>
