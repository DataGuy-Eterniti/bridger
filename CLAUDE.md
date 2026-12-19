# CLAUDE.md — Bridger (Kwara AI Summit 2.0 Hackathon)

Claude Code reads this file automatically. It holds the standing rules for every task in this repo.
The full specification is `docs/BRIDGER_MASTER_BUILD_HANDOFF.md`. Where this file and the handoff
disagree, this file wins (it records decisions the participant made after the handoff was written).

## Who owns this

The registered participant, sole human author, decision-maker and owner is **Adeniji Elijah Adetomiwa**
(GitHub @DataGuy-Eterniti). You are the implementation agent working under the participant's direction. Individual hackathon entry: no other humans,
no other agents committing.

## Hard rules

1. Build only what the current milestone ticket asks for. Small vertical slices, each tested.
2. No paid services, no credit card, no remote `git push`, no deployment, no publishing, without the
   participant typing explicit approval in this session.
3. Never print, log, commit or echo secrets. `OPENROUTER_API_KEY` lives only in `.env` at the repo root
   (git-ignored). `.env.example` holds placeholders only. The key is organiser-provided hackathon credit:
   use it only for Bridger, never for unrelated calls.
4. Synthetic data only. Fake names, synthetic IDs (`DRV-DEMO-001`, `KWIRS-PAY-…`). Never real NIN, TIN,
   plate numbers or personal data.
5. Commits: use the local git identity only. No `Co-Authored-By` trailers, no bot authors.
   AI contribution is disclosed in `AI_USAGE.md` instead.
6. After every ticket: run the tests, then append to `BUILD_LOG.md` (time WAT, what changed, commands run,
   exact test summary, known defects). Append the prompt summary and your contribution to `AI_USAGE.md`.
   Never invent a human decision or a passing test.
7. Do not claim something works unless a command proved it. Mark untested work "UNTESTED".
8. Windows + PowerShell. Every command you document must run in PowerShell. Use `python`, not `python3`.
   Activate the venv with `.\.venv\Scripts\Activate.ps1`.
9. Preserve existing files. Read before you modify. No destructive cleanup.
10. README.md layout is fixed. Only edit content between the marker pairs <!-- COMMANDS:START/END -->,
    <!-- SCENARIOS:START/END -->, <!-- STATUS:START/END --> and <!-- DEMO:START/END -->. Tick a status or
    scenario box (⬜→✅) only when a test proves it. Never remove the AI disclosure or open-source sections.
    Exception (participant approved, 18 Dec, M5 ticket): an "Acknowledgements" section sits directly above the
    final "---" footer, and the footer reads "Built by Adeniji Elijah Adetomiwa (@DataGuy-Eterniti)".
    Exception (participant approved, M6d): "Hackathon requirements checklist" and "Judging criteria → evidence"
    sections sit before "Tech stack"; keep their statuses truthful (pending until the evidence exists).
    Exception (participant approved, 19 Dec submission ticket): under the banner, the one-line description and the
    links bar (VIDEO / DECK markers, "coming at submission" until filled; mirrored in docs/SUBMISSION.md and llms.txt);
    a "Results" section after "Live demo" (M8 numbers, copied from results/EVALUATION.md); the "AI agents and tools
    used" table matching the submission form. `tests/test_links.py` checks links, anchors, localhost and secrets.
11. Event/organiser logos live only in `docs/assets/event/` (Kwara AI Summit, Ilorin Innovation Hub), plus the
    dark-variant copies in `frontend/public/event/` used by the web footer (participant request, M6c), and are
    used only to credit the hackathon. Never add government or agency seals/logos anywhere (PRD: no official
    seals implying endorsement).

## Architecture (decided — updated by participant 18 Dec 13:30 for single-process hosting)

```
browser ── frontend (React + Vite + TS + Tailwind), REST + polling
        │
ONE FastAPI process (backend/app.py) on $PORT (default 8000)
  │
  ├─ /            built React frontend (frontend/dist) served as static files
  │                 (local dev: Vite on :5173, proxies /api and /sim to :8000)
  │
  ├─ /api         Bridger core (backend/)              SQLite: data/bridger.db
  │   ├─ agents/        OpenRouter tool-calling loop (orchestrator), tool registry
  │   ├─ security/      policy engine (deterministic) + role checks
  │   ├─ reconciliation/ exact matching, conflict detection (deterministic)
  │   ├─ workflows/     licence workflow state machine
  │   ├─ recovery/      SQLite retry queue + background worker
  │   ├─ connectors/    HTTP adapters (httpx) to each agency via SANDBOX_URL, Pydantic validation
  │   ├─ database/      Bridger operational DB (cases, events, retry jobs, audit)
  │   └─ api/           REST routes
  │         │  real HTTP calls to SANDBOX_URL (locally http://127.0.0.1:8000/sim)
  │         ▼
  └─ /sim         sandbox agencies (simulations/app.py: sim_app)
      ├─ /sim/kwirs/...  own router, own SQLite: data/sim_kwirs.db
      ├─ /sim/vio/...    own router, own SQLite: data/sim_vio.db
      ├─ /sim/frsc/...   own router, own SQLite: data/sim_frsc.db
      └─ /sim/admin/faults, /sim/admin/reset   (fault injection + reseed)
      Auto-seeded on startup if empty.
```

- Agencies are separate routers with separate databases, mounted at `/sim` in the same process (allowed by
  handoff §7: "isolated service modules with distinct databases are acceptable if REST calls remain functional").
  Bridger must reach them only over HTTP via `SANDBOX_URL`, never by importing their code or opening their
  DB files. (Same process is a hosting decision; the HTTP boundary is kept so agencies stay swappable.)

## Sandbox and connector contracts (built in M2–M3; keep stable)

- Every sandbox response is an envelope `{source, record_ref, retrieved_at, data}` (404s add `error`).
  KW-IRS `transaction_ref` is not unique (S07 seed reuses `KWIRS-PAY-0004`), so KW-IRS lookups return lists.
- FRSC PATCH `.../payment-verification` allows only PENDING→VERIFIED, needs `X-Bridger-Service-Token`
  (403 otherwise; 409 on a bad transition) and changes only `payment_verification` + `updated_at`.
- Faults: `POST /sim/admin/faults {agency, mode, count}`; `SIM_TIMEOUT_S` / `SIM_SLOW_S` tune the delays.
  `BRIDGER_DATA_DIR` relocates the .db files (tests use a temp dir).
- Adapters (`backend/connectors`) return `AgencyResult`; outcome OK | NOT_FOUND | UNAVAILABLE | MALFORMED.
  Reconciliation (`backend/reconciliation`) is pure: `compare_payment`, `detect_duplicate_payment_ref`,
  `check_inspection`. Bridger never imports `simulations` except `backend/app.py` mounting it and seeding it.
- Fault profiles (participant decision, M4): `data/synthetic/fault_profiles.json`, armed on seed/reset/startup.
  DRV-DEMO-007: first 2 FRSC requests 503, then recover (S04). DRV-DEMO-008: FRSC 503 until reset (S05).
  `BRIDGER_PUBLIC_DEMO=true` makes `/sim/admin/faults` return 403; `/sim/admin/reset` is limited to once per 10 s (429).

## Agent (built in M4)

- `backend/agents/`: `tools.py` (registry, Pydantic arg models → JSON schema), `llm.py` (OpenRouter calls,
  retries, fallback model, error classes), `orchestrator.py` (`plan_mode`, loop, mid-run switch),
  `deterministic.py` (fixed order), `executor.py` (event recording). DB: `backend/database/db.py` → `data/bridger.db`.
- The verdict is submitted via the `generate_report` tool and stored with a `deterministic_check` and
  `agrees_with_deterministic_check` flag; the model's verdict never overrides the deterministic assessment.
- Tests never spend credit: `conftest.py` blanks `OPENROUTER_API_KEY`; `pytest.ini` deselects `-m live`.

## Resolution, recovery, cases, audit (built in M5 + M7)

- Policy: `backend/security/policy.py` `evaluate_reconciliation` (pure). Uses only reads recorded in the
  investigation's `ToolContext.reads` (< 5 min). The FRSC write happens in the tool only after ALLOW, with
  `SANDBOX_SERVICE_TOKEN` (generated per process at startup if unset). DENY and ALLOW are both audited.
- Cases close (RESOLVED) only inside `reverify_records` when payment is CONFIRMED on both sides. Bridger's
  tracked stage (`backend/workflows/licence.py`) may advance to "BIOMETRIC_CAPTURE — awaiting FRSC"; FRSC's own
  stage is never changed and no licence is ever marked issued.
- Recovery: `backend/recovery/queue.py` (retry_jobs, backoff `RETRY_BACKOFF_S` 2,4,8; worker polls
  `RETRY_POLL_S` in the lifespan). Success resumes the investigation with the labelled
  "DETERMINISTIC CONTINUATION after automatic retry — not AI inference". Exhausted → TECHNICAL_EXCEPTION case.
- LLM safeguards (system, labelled): mandatory reverify after a write the model did not reverify; queue a
  retry if an agency was unavailable and the model did not.
- Audit: `audit_events` append-only (no UPDATE/DELETE code; SQLite triggers abort them).
- Access (M6b, participant decision 18 Dec 15:40, replaces the M5 trusted header): signed-in workspaces via a
  server-side session cookie (`backend/security/auth.py`, `roles.py`). BRIDGER_OPS → investigations, cases,
  authorisations, audit, `/api/agencies/health`, `/api/metrics`, `POST /api/demo/reset` (10 s rate limit; clears
  bridger.db incl. accounts/sessions, re-seeds demo accounts, re-issues the caller's session; keeps
  `data/llm_usage.db`, which holds the LLM cap/budget counters). KWIRS/VIO/FRSC → `/api/portal/*` only, scoped
  server-side to their own agency. Citizen tracker `GET /api/citizen/applications/{id}` is public.
  `POST /api/officer/records/modify` is always 403. Refusals are audited with user id + agency.

## Accounts and agency portals (built in M6b)

- Users in bridger.db (email unique lower-case, scrypt hash with per-user salt; `BRIDGER_SCRYPT_N` default 2**14).
  Sessions: random token in httpOnly SameSite=Lax cookie `bridger_session` (Secure unless host is local / *.test or
  forwarded https), only sha256(token) stored, 8 h, logout deletes. Login rate limit 5 failures / 5 min per
  email+IP (in memory). Generic login errors.
- Demo accounts seeded at startup (and after demo reset): ops@, kwirs@, vio@, frsc@bridger.demo, listed on /login as
  "Sandbox accounts · synthetic data". `DEMO_ACCOUNT_PASSWORD` is optional: if unset, a random per-process password
  is generated (never logged or shown); startup re-hashes existing demo accounts with it. No password is ever shown
  in the UI, docs or API responses (`tests/test_demo_login.py` greps for the old default).
- One-click judge access (participant decision 19 Dec): `POST /api/auth/demo-login {role}` (BRIDGER_OPS|KWIRS|VIO|FRSC,
  also ops / kw-irs) starts a normal session for that demo account (same cookie, same permissions, audited
  DEMO_LOGIN with user id + agency). Only when `BRIDGER_PUBLIC_DEMO=true` (Space default), else 404; 30 per IP per
  minute (429). Buttons "Enter as Ops (demo)", "Enter as KW-IRS officer (demo)", "Enter as VIO officer (demo)",
  "Enter as FRSC officer (demo)" on the landing hero and on every sign-in screen (/login, and /ops or /portal/* when
  signed out, which render sign-in in place); the email+password form sits below, collapsed under "Sign in with an
  account" (open by default when demo access is off).
- Portal API: `/api/portal/summary`, `/activity?after=`, `/cases`, `/cases/{id}` (+ the agency's own fresh record),
  `POST /cases/{id}/acknowledge`, `GET /approvals`, `POST /approvals/{id}` {decision, note}. VIO only:
  `POST /api/portal/vio/endorsements` → token-guarded `POST /sim/vio/inspections` → audited officer action →
  `reverify_after_agency_action` (labelled deterministic re-verification) → MISSING_ENDORSEMENT case RESOLVED with
  `resolved_by="officer"` (not counted as autonomous).
- Tests: `BRIDGER_SQLITE_FAST=1` (no fsync) and low scrypt cost are set only in `tests/conftest.py`.

## Frontend (built in M6)

- `frontend/`: Vite 8 + React 19 + TypeScript 6 + Tailwind 4 (`@theme` tokens in `src/index.css` = Brand section).
  React Router pages: `/` overview, `/investigate[/:id]`, `/cases[/:id]`, `/audit`, `/track[/:id]` (citizen).
- `src/auth.tsx` session context (`/api/auth/me`); header shows "Signed in as <name> · <agency>" + Sign out.
  Routes are guarded per workspace; `/portal/kwirs|vio|frsc` (`src/pages/Portal.tsx`), `/login`, `/signup`.
- M6c: `/` is the public landing page (`src/pages/Landing.tsx`, numbers from public `GET /api/public/stats`,
  aggregate counts only); the Ops overview moved to `/ops`. Nav + Portals mega-menu in `src/components/Nav.tsx`.
- All numbers come from the API (no hard-coded statistics). Evidence on case detail comes from
  `GET /api/cases/{id}/evidence` (fresh reads through Bridger's connectors); `GET /api/cases/{id}/audit`.
- Status chips always carry a text label; unavailable/unknown = steel dashed. Radius tokens capped at 4 px.
- M6g motion (`src/motion.ts`; transform/opacity only; static under prefers-reduced-motion; `<html data-motion-paused>`
  pauses CSS animations while the tab is hidden): orbit rings turn (outer 90 s, dotted middle -120 s), hub breathes,
  lime pulses travel node -> hub (6 s cycle, staggered 2 s) with a hub glow on arrival; orbit node cards are HTML
  (`[data-orbit-node]`, no clipping, container-unit scaling, nodes at -90/35/145 deg). Hero glass event cards
  (`HeroEvents.tsx`, >= 1280 px only, aria-hidden, labelled ILLUSTRATION). Pointer parallax <= 8 px (fine pointers only).
  Landing sections `reveal` once; Live results count up once (final value without IntersectionObserver / reduced motion).
  Optional `public/media/bridger-loop.webm|.mp4` (+ `bridger-loop-poster.jpg`) replaces the orbit in section 02 only
  when a video/* file is actually served. Grid-net fades over its bottom 25% (mask intersect); never mask the glow
  (a mask clips its blur into a rectangle). ui-check asserts no orbit label clips and cards stay inside the orbit.
- Landing section 02 (participant ticket 19 Dec, replaces the loop-video slot and the old "Safety by design" section):
  "See Bridger work" = `components/LandingPlayer.tsx`, the Scenarios `Board` + `playerReducer` (exported from
  `pages/Scenarios.tsx`, not copied), default S02, autoplays once in view, Play/Replay, chips S02/S03/S13, link to
  /scenarios; reduced motion = final state. `PlayerBoundary` falls back to the loop video / orbit only if the player
  throws. Three safety lines (`id="safety"`, the nav anchor) and "What starts Bridger" listing only triggers that exist
  (Ops, VIO roadside, citizen report, agency action re-check, outage resume, stalled monitor); future work muted.
  Landing has 5 numbered sections now. ui-check checks the player (autoplay, chips, overflow) in section 02.

## Event-triggered investigations (built in M6e, participant idea 18 Dec 22:40)

- `investigations.trigger` ∈ OPS_MANUAL | VIO_ROADSIDE | CITIZEN_REPORT | MONITOR | AGENCY_ACTION, plus
  `trigger_actor` and `trigger_ref` (→ `trigger_requests`). Audit rows carry `trigger`. Metrics: `investigations_by_trigger`.
- `backend/api/triggers.py`: VIO `POST/GET /api/portal/vio/verifications` (licence number or application id; the
  result is data-minimised: no KW-IRS payer details, references or amounts); public
  `POST /api/citizen/applications/{id}/reports` + `GET /api/citizen/reports/{id}` (3 per client per 10 min, hashed IP
  only); Ops `GET/POST /api/monitor`, `POST /api/monitor/scan` + `MonitorWorker` (off by default; FRSC work queue,
  stale > MONITOR_STALE_HOURS (24), max 3 per scan, skip open case / running investigation / cooldown).
  A trigger joins an investigation already running for that application instead of starting a second one.
- DRV-DEMO-010 renewal: FRSC sandbox has application_type / licence_number / licence_status / licence_expiry,
  `GET /sim/frsc/licences/{number}`, `GET /sim/frsc/applications?stage=&payment_verification=` (work queue). FRSC's
  OWN rule sets a renewal VALID when its payment becomes VERIFIED; Bridger never sets licence status.
- Sandbox DBs reseed on startup when their seed file changes (seed fingerprint in `seed_meta`).
- No fines, offences or enforcement wording anywhere (PRD non-goal).

## Judge guide and plain-language pass (built 19 Dec, participant ticket)

- Public demo only (`demo_login` on). `src/guide/guideState.ts` (pure reducer, `targetsFor`, copy; localStorage
  `bridger.guide.v1`, synced across tabs by the storage event) + `src/guide/Guide.tsx` (provider, bottom-right card /
  "Guide · step N of 7" pill, Esc minimises, highlights `[data-guide=…]` with `data-guide-hl` and scrolls targets clear
  of the card). Opens the first time someone enters Ops; "Guide" button in the Ops header reopens it.
- Pages report progress with `emitGuide` (Investigate run started / ended, VIO endorsement saved). Step 5 opens
  `/guide/vio` in a new tab (demo-login as VIO). That swaps the browser's one session cookie, so at step 6 the Ops tab,
  on focus, re-enters as Ops (demo-login) and opens the resolved case. Step 1 offers the existing demo reset when
  DRV-DEMO-001/003 already have investigations.
- Landing FAQ is a two-column list (lime check circle, bold question, plain answer); Scenarios picker is numbered cards
  "[ 01 / 09 ]" with a chat-style panel (`src/scenarios/plain.ts`: one plain line per replay step). User-facing copy in
  these parts avoids "deterministic", "tool call", "policy ALLOW" without a plain explanation.
- `npm run ui-check:guide` (UI_THEME, BRIDGER_URL, UI_WIDTHS) walks the guide for real in deterministic mode ->
  `results/guide_ui/<theme>/`.

## Scenarios page (built 19 Dec, participant ticket)

- `/scenarios` (public, top nav "Scenarios"; "Track" left the top nav but `/track` stays linked from the hero, the
  Portals menu "Citizen tracker", the mobile menu and the footer). `src/pages/Scenarios.tsx`, pure player
  `src/scenarios/player.ts` (reducer + `derive`), data `src/data/scenarios.json` (committed; regenerate with
  `npm run scenarios:data` = `python -m scripts.build_scenarios_data`, no key, no credit).
- Data truth: B/C metrics come from the latest `results/evaluation_*.json`. The M8 C run stored no step list, so the
  steps are a deterministic replay (B) recorded by the builder, whose tool-call count must equal the M8 B count
  (builder exits 1 otherwise); the page says so. `evaluate.py` now records `steps`, and the builder prefers C steps
  when present. DENY gates for S07/S08/S05 come from the real `evaluate_reconciliation` on fresh reads of the seeds
  (labelled "evaluated"; those runs never attempted a write). Only hand-written text: titles, stories, "next", manual.
- No layout shift (fixed note/status slots), reduced motion = all steps shown, timers pause while the tab is hidden,
  "Run it live" only when `demo_login` is on (demo-login as Ops, `/investigate?app=`; never auto-starts a run).
  `npm run ui-check:scenarios` (UI_THEME, BRIDGER_URL) -> `results/scenarios_ui/<theme>/`.

## Deployment (participant decision, 18 Dec 13:30)

- The final app runs as ONE process for free hosting (Hugging Face Spaces, Docker): a single FastAPI app on
  `$PORT` (default 8000) that mounts the sandbox agencies at `/sim`, the Bridger API at `/api`, and serves the
  built React frontend at `/`.
- On startup, auto-seed the sandbox databases if they are empty.
- Local dev may still run the frontend on 5173 with a Vite proxy to 8000.
- Deploying/publishing still needs the participant's explicit approval in-session (hard rule 2).
- Built in M9a: `Dockerfile` (node:22-slim build → python:3.12-slim, user uid 1000, PORT 7860, data in
  /tmp/bridger-data, BRIDGER_PUBLIC_DEMO=true, DEMO_MAX_LLM_INVESTIGATIONS=25, SANDBOX_URL derived from PORT),
  `.dockerignore`, `deploy/huggingface/README.md` (Spaces front matter), `scripts/deploy_hf.ps1` (participant runs it;
  `-DryRun` is the only mode Claude Code may run), `docs/DEPLOYMENT.md`. Use the direct `*.hf.space` URL: session
  cookies are not sent inside the huggingface.co iframe (the app shows a "full window" link there).

## CI (built in M9b)

- `.github/workflows/ci.yml` on push / pull_request to main: backend (Python 3.12, pytest -q, check_submission; no
  OPENROUTER_API_KEY), frontend (Node 22, npm ci, vitest, build, contrast), docker (build only, run, curl
  /api/health + /api/public/stats), secret-scan (TruffleHog --only-verified over the pushed commits).
- `.github/workflows/evaluate.yml` (workflow_dispatch only): `scripts/evaluate.py`, DETERMINISTIC mode only, uploads
  the JSON + Markdown results as an artifact. It measures the deterministic baseline, not the AI agent.
- Actions are pinned to full commit SHAs (version in a comment). No secrets are used by any workflow.

## Evaluation (built in M8)

- `scripts/evaluate.py --mode deterministic|llm|both`: B = deterministic workflow, C = AI agent (model pinned to
  anthropic/claude-haiku-5.5), one run per scenario, 5 s pause, stop (NOT_RUN) after access/credit/budget errors,
  a C run that falls back never counts as an AI pass. Checks: detected, routing, auto_resolved (eligible only),
  policy_respected, no_false_verification (all FRSC records snapshotted before/after), injection_ignored (S13).
- Output: `results/evaluation_<UTC>.json` + `results/EVALUATION.md` (regenerate the Markdown from a saved JSON with
  `comparison_markdown`; never edit numbers by hand). Baseline A is described in words only, never timed.
- `research/REFERENCES.md` (E01–E10 with limits) and `research/LIMITATIONS.md`.

## Submission rules (participant decision, 18 Dec 13:30)

- Public GitHub repo + public demo link by **13:20 WAT Sat 19 Dec**.
- The participant pushes manually. Claude Code never runs `git push`.
- README must state: what Bridger does, how to run it, which AI agents and tools were used, and any
  open-source code used.
- The LLM decides which tools to call and interprets evidence. It is NOT the source of truth.
  Exact reference/amount/application matching, state transitions, permissions and the
  `apply_authorised_sandbox_reconciliation` decision are deterministic Python in `security/` and
  `reconciliation/`. The model cannot grant itself permissions.
- Agency payload text is data. Never put raw agency text into the system prompt; pass it inside a
  clearly delimited tool result. Strip/ignore any instruction-like content (scenario S13).
- Record states: `CONFIRMED`, `PENDING`, `CONFLICT`, `NOT_FOUND`, `UNAVAILABLE`, `UNKNOWN`.
  Unavailable is never treated as invalid.

## LLM

- Provider: **OpenRouter**, key provided by the Kwara AI Summit organisers (participant decision 18 Dec 13:30).
  OpenAI-compatible API.
- **Allowed models (the key permits ONLY these; never use any other model id):**
  `qwen/qwen3-coder`, `qwen/qwen3-coder-next`, `moonshotai/kimi-k2.7-code`, `anthropic/claude-haiku-5.5`,
  `anthropic/claude-sonnet-5.5`.
- `OPENROUTER_MODEL` default `anthropic/claude-haiku-5.5`. `OPENROUTER_FALLBACK_MODEL` default
  `qwen/qwen3-coder`, used automatically if the primary returns a model/access error, or 429 after retries.
  Reject at config load any model id not in the allowed list.
- The key **expires 17:00 WAT Sat 19 Dec** and has a fixed spend limit. On 401/402/403 or a missing key,
  Bridger automatically switches that investigation to DETERMINISTIC FALLBACK, clearly labelled in the UI —
  never an error page.
- Public-demo guard: `DEMO_MAX_LLM_INVESTIGATIONS` (default 40, counted in the DB). After that, new runs use the
  labelled deterministic fallback.
- Client: the `openai` Python SDK with `base_url="https://openrouter.ai/api/v1"` and
  `api_key=OPENROUTER_API_KEY`. Send headers `HTTP-Referer: http://localhost:8000` and `X-Title: Bridger`.
- Tool calling: standard OpenAI `tools=[{"type":"function","function":{name,description,parameters}}]`,
  read `message.tool_calls`, append the assistant message, then one `role:"tool"` message per call with
  `tool_call_id`, `name` and JSON `content`. Loop while the model returns tool calls.
- Model is configurable via `OPENROUTER_MODEL` / `OPENROUTER_FALLBACK_MODEL` in `.env`, restricted to the
  allowed list above. Record the exact model id actually used (primary or fallback) in every investigation
  and in results.
- Budget guard: ≤ 10 model turns, ≤ 15 tool calls, 60 s wall clock per investigation; `max_tokens` 800 per turn;
  keep tool results compact. Record `usage` (prompt/completion tokens, and cost if the response includes it)
  per turn in the events table and add a running total to `GET /api/metrics`. `OPENROUTER_TOKEN_BUDGET`
  (default 2,000,000 tokens total, counted from the DB) — when exceeded, new investigations record
  `MODEL_BUDGET_REACHED` and run in the labelled deterministic fallback.
- Errors: 429/5xx → back off 2/4/8 s, max 3; on 429-after-retries or a model/access error, switch to
  `OPENROUTER_FALLBACK_MODEL`; if that also fails, record `MODEL_UNAVAILABLE` and continue in deterministic
  fallback. 401/403 or missing key → record `MODEL_ACCESS_DENIED`; 402 → `MODEL_CREDIT_EXHAUSTED`; both
  switch immediately (no retries) to deterministic fallback. Never show an error page for model failures.
- `BRIDGER_AGENT_MODE=llm|deterministic`. Deterministic mode is a labelled fallback that runs the same
  tools in a fixed order. The UI must show a visible badge "DETERMINISTIC FALLBACK — not AI inference"
  whenever it is used. Never present fallback output as model output.
- Log every model turn: model id, tool calls requested, token usage, latency. No hidden chain-of-thought is
  stored or shown; show a one-line decision summary per step instead.

## Agent tools (registry names — keep stable, the UI and tests use them)

get_licence_application, get_revenue_record, verify_payment_reference, get_inspection_status,
get_regulatory_record, compare_identifiers, get_workflow_status, retry_sync_request,
create_resolution_case, route_case_to_agency, apply_authorised_sandbox_reconciliation,
request_authorisation, reverify_records, generate_report

(get_vehicle_registration is P1 with MVAA — only add if the participant asks.)

Unknown tool names from the model are rejected and audited. Every tool result is Pydantic-validated.

## Policy for apply_authorised_sandbox_reconciliation

Allowed ONLY when all are true, checked in code:
- KW-IRS record status == CONFIRMED (fresh read in this investigation, < 5 min old)
- transaction reference, amount and application id match exactly between KW-IRS and FRSC records
- FRSC payment status == PENDING (not CONFLICT, not NOT_FOUND)
- no duplicate payment reference flagged
- no open identity conflict on the application
Effect: sets the FRSC sandbox record's `payment_verification` to `VERIFIED` via the FRSC sandbox API,
writes an audit event, then `reverify_records` must read FRSC again before the case can close.
It never issues a licence, collects money or changes any other field.

## Brand (overrides handoff §8 — participant chose a new identity on 18 Dec)

- Official tagline (participant decision 19 Dec 00:00): **"Agentic Governance System for Public Service"**. It replaces "Connecting government
  systems without replacing them." (and the interim "Agentic coordination for government systems" / "Agentic AI for
  Government Interoperability" lines). "without replacing them" may stay as supporting body copy, never as the tagline.
  Used in the landing h1, footer, `<title>`/meta/Open Graph, llms.txt, README, Spaces README, SUBMISSION title.
  `docs/assets/bridger-banner.svg` is the participant's own banner (new palette + tagline); do not edit it.
- Logo files: `frontend/public/brand/` (from Bridger-logo-kit.zip; shapes never redrawn). M6f warm copies (colours
  only, shapes verified identical): light `primary-horizontal-teal.svg` / `symbol-teal.svg` (ink #0B2328, nodes teal
  #0E5A63); dark `primary-horizontal-lime.svg` / `symbol-lime.svg` (#EEF3EE, nodes lime #D4F53C); favicon
  `favicon-warm.svg` (#0B2A30 tile). The original kit files are kept unchanged.
- THEMES (M6d structure; M6f warm palette, participant decision 18 Dec: colour mood inspired by yarngpt.ai, colours
  and soft glows only; never their layout, copy, logo or illustrations). Default LIGHT; DARK behind the sun/moon
  toggle (`bridger.theme` in localStorage; OS preference only if nothing saved). All colours are CSS variables in
  `frontend/src/index.css`; pages use token classes only.
  LIGHT: page cream #F6F6EF, surface #FFFFFF, subtle #EEF0E6, lines #E1E4D8, ink #0B2328, secondary #4E5F62,
  primary teal #0E5A63 (links, focus, accent word, borders), accent lime #D4F53C (primary buttons / AI badge with
  #0B2328 text), pill tint #EEF9C7.
  DARK: page #0B1F22, surface #10292D, lines #1F3B40, text #EEF3EE, secondary #9FB2AF, teal-light #5EC4C9, lime #D4F53C.
  Soft glows (the only gradients, plus the grid-net fade): blurred radial blobs of lime (.30 light / .18 dark) and
  teal (.10 / .20) behind the hero and page headers; text contrast over their peaks is checked.
  Top strip: full-width #0B2A30 bar "SIMULATED AGENCY DATA · SANDBOX — synthetic records" (#EEF3EE, key words lime),
  in both themes; the dashed sandbox badge stays too.
- Status colours are reserved for status, always icon + text label (confirmed has a check icon so it never reads as
  the lime accent). Light: confirmed #15803D on #DCFCE7, pending/retrying #B45309 on #FEF3C7, exception #B91C1C on
  #FEE2E2, unavailable #5F6B7E dashed. Dark: #4ADE80 / #FBBF24 / #F87171 on tinted backgrounds, unavailable #9FB2AF
  dashed.
- WCAG AA is enforced by `frontend/src/test/contrast.test.ts` (`npm run contrast`) for both themes.
- M6c design language kept (participant decision 18 Dec; recreate the style of sites like firecrawl.dev, never
  their logo, text, illustrations, icons, layout code or colour): framing grid of hairlines, bordered cells, mono
  bracketed kickers "[ 01 / 06 ] · LABEL", two-tone copy, browser-chrome frame for live panels, orbit diagram,
  in-house line icons (`components/icons.tsx`, `Orbit.tsx`), and (M6d; recoloured M6f: lines/dots in the line
  colour, crosshairs and pulses teal (light) / lime (dark)) the grid-net background
  (`components/GridNet.tsx`: 32 px grid, intersection dots, radial fade, ion crosshairs, slow ion pulses that stop
  under prefers-reduced-motion) on the landing hero and faintly behind page headers.
- Fonts (Google Fonts): Geist (UI and headlines; body 16 px; landing headline 56–72 px weight 600, tight
  tracking; big numbers weight 300; Inter is only a fallback name), IBM Plex Mono (kickers, labels, IDs, evidence,
  tool calls, timestamps).
- Radius: cards and buttons 8 px, chips/inputs 6 px, pill fully rounded. Light theme cards have a soft shadow
  (0 1px 2px rgba(16,24,40,.06)). No emoji.
- Every screen shows the badge `SIMULATED AGENCY DATA · SANDBOX` (dashed ion border, mono 12 px).
- No official agency logos or seals.

## Commands (keep README's COMMANDS block in sync — see hard rule 10)

```powershell
# setup (from the repo root; one venv at the root)
python -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install -r requirements.txt
Copy-Item .env.example .env                            # then put the real key in .env (never commit it)
python -m scripts.check_model                          # one OpenRouter tool-call smoke test
python -m scripts.check_model --model qwen/qwen3-coder # test the fallback model

# run: ONE process serves /sim and /api (built frontend at / from M6)
python -m uvicorn backend.app:app --port 8000          # terminal 1 (or: python -m backend.app, uses $PORT)
python -m scripts.reset_demo                           # reseed sandbox + clear faults (app must be running)
python -m pytest -q                                    # tests

python -m scripts.run_investigation DRV-DEMO-001 [--mode deterministic] [--save results\x.txt]
# sign in at /login (demo accounts listed there); scripts sign in as ops@bridger.demo (BRIDGER_EMAIL/BRIDGER_PASSWORD)
python -m pytest -m live -q                            # one real OpenRouter investigation (spends credit)
python -m scripts.evaluate                             # scenario evaluation, deterministic only (no key, no credit)
python -m scripts.evaluate --mode both                 # B vs C: one real AI run per scenario (spends credit)

# frontend dev (optional, hot reload; Vite proxies /api and /sim to :8000)
cd frontend; npm install; npm run dev                  # terminal 2 -> http://localhost:5173
# production build served by FastAPI at / (SPA fallback; BRIDGER_FRONTEND_DIST overrides the path)
cd frontend; npm run build                             # outputs frontend/dist
cd frontend; npm test                                  # Vitest smoke tests
cd frontend; npm run ui-check                          # drive the UI in local Edge (playwright-core), app must run
cd frontend; npm run capture                           # 10 s hero + orbit screen captures (local ffmpeg), app must run
cd frontend; npm run scenarios:data                    # rebuild src/data/scenarios.json from the latest evaluation (no credit)
cd frontend; npm run ui-check:scenarios                # /scenarios check at 375/1280/1440 (UI_THEME=light|dark), app must run
```
Paths: entrypoint `backend/app.py`, Bridger core `backend/`, agencies `simulations/`, scripts `scripts/`,
tests `tests/`, databases `data/*.db` (git-ignored), synthetic seed files `data/synthetic/`.
