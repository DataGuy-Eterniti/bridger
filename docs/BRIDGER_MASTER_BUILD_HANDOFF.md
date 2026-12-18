# BRIDGER — Master Product & Engineering Handoff

> Note (19 Dec 2026): the product tagline is now “Agentic Governance System for Public Service”. This planning document is kept as originally written; CLAUDE.md records later decisions.

**Version:** 1.1 | **Date:** 18 December 2026 | **Status:** Build-ready specification; implementation not yet verified  
**Competition:** Kwara AI Summit 2.0 AI Hackathon, Govern — AI for Public Services  
**Theme:** Agentic AI: Building Skills, Creating Wealth  
**Product:** Bridger (formerly TransitBridge AI / LicenceBridge AI; use Bridger everywhere)  
**Tagline:** Connecting government systems without replacing them.  
**Pilot:** Kwara State, Nigeria | **Reference jurisdiction:** Lagos State, Nigeria  
**Participation:** Individual; the participant is the human owner, decision-maker and author.

## 0. Execution directive for Claude Cowork

You are the project coordinator, working under the participant's direction. Orchestrate Claude Code as the implementation agent. Treat this document as the authoritative consolidated specification. Do not ask the participant to repeat project background. Read actual local state before modifying files, do not assume work has already been completed, preserve any existing valid files and record what was actually done.

**Start immediately when the participant confirms the authorised hackathon build session is active.** The official rules allow advance planning but require the actual prototype to be built during the hackathon. Do not run development outside the permitted session. Confirm the exact submission cutoff and onsite working hours with the participant/briefing; the internal times below are not official deadlines.

- First, inspect the participant's Windows environment, available disk, Python/Node/Git versions, project directory and authorised LLM access. Never expose tokens or secrets in logs or messages. Use the existing local environment when possible.
- Work in `$HOME\bridger` (normally `C:\Users\USER\bridger`); not C:\ root or Downloads. If the directory already exists, inspect it and resume instead of overwriting.
- Coordinate Claude Code through small, testable milestones. Ask it to implement one vertical slice, run checks, return file changes/test output and explain limitations. Inspect those outputs yourself and correct defects before moving on. No independent human team members or unauthorised agents: the participant is building individually with disclosed AI tooling.
- Build the critical workflow first, not a large mock UI. Prioritise a robust working demo, verified tool calls, safe autonomous resolution, failure recovery and evidence of human direction of AI engineering.
- Maintain `BUILD_LOG.md` and `AI_USAGE.md` from the first development step: actual dates/times, prompts, agent outputs, participant decisions, verified tests, defects and fixes. Do not fabricate participant decisions or claim review that did not happen. Ask the participant to review substantive product decisions and evidence.
- Use existing tools, open-source libraries and free/authorised AI services only. Zero unauthorised personal expenditure, no credit card entry, no paid API use without confirmed budget/permission. No remote push, repository publication, deployment, external data sharing or submission without participant authorisation. Do not use restricted credits from unrelated competitions.
- Maintain a local fallback demo. Never claim an offline fallback is genuine LLM inference if it uses deterministic rules; label that mode and keep the genuine model demonstration separately tested.
- After every milestone report completion, exact evidence (paths and commands), test results, blockers, remaining work, estimated completion percentage and actual time left. No 100% until the definition of done and submission materials are verified; no promise of winning.

## 1. Official competition requirements

Official rules: https://join.kwara.ai/hackathon/ ; summit: https://www.kwara.ai/ . Event 18–19 December 2026 at Ilorin Innovation Hub, Computer Lab 2. Individual participation; up to 100 participants; five finalists demonstrate on the Main Hall stage. A working prototype must be built using an AI agent, with evidence of how the participant directed, tested and checked its work. Use sample data, not personal data. The participant reports acceptance; confirmation and provider credits must be checked at briefing.

| Criterion | Weight | Our evidence |
|---|---:|---|
| Real-world impact | 25% | Documented institutional fragmentation, licensing bottlenecks and public service use case |
| Building with AI agents | 25% | Claude Cowork/Claude Code build log, human decisions, tests and verified outputs |
| Innovation | 20% | Adaptive exception-driven investigation, safe autonomous resolution and recovery |
| Feasibility | 15% | Working independent sandbox APIs, configurable adapters, persistent workflows |
| Presentation | 15% | Reliable two-minute demo, five-slide deck and verified evaluation metrics |

Final submission: title ≤80 characters; description ≤600 characters; working prototype or repository URL; demo video ≤2 minutes; ≤5 slides in PDF. Confirm exact submission deadline at briefing. Previously recorded agenda: Friday briefing 10:30 WAT; Saturday build session 09:45 WAT; finalist demos approximately 15:40 WAT; prize presentation approximately 16:50 WAT. These agenda details are handoff notes, not independently confirmed exact session times.

**Internal target:** core working application before the end of permitted Day 1 hours; Day 2 testing, recovery, UI refinement and submission. Target 13:15 WAT Saturday for ready-to-submit materials, 13:30 internal submission if before official cutoff. If official cutoff is earlier, replan immediately and protect a buffer of at least 30–60 minutes where feasible.

## 2. Product positioning and problem

Government institutions already operate digital services. Digitisation of individual agencies does not guarantee coordinated service delivery or reliable exception resolution across them. Bridger is an autonomous, exception-driven interoperability and workflow orchestration layer: it detects and investigates conflicting/missing records, coordinates eligible administrative actions, recovers from technical failures, and escalates only cases beyond authorised automation. It complements current portals and databases rather than replacing them.

Four principal problem categories:
1. **Data fragmentation:** inconsistent, incomplete or stale revenue, vehicle and regulatory records.
2. **Multi-agency workflow bottlenecks:** sequential verification/endorsement dependencies, stalled approvals and manual handoffs.
3. **Infrastructure and synchronisation failures:** unavailable endpoints, transient network failures, timeouts and interrupted workflows.
4. **Record matching:** inconsistent identifiers, duplicate references, ambiguous identity/registration relationships.

Potential impact: fewer unnecessary manual checks and visits, more timely resolution, transparent case ownership, better traceability and revenue reconciliation. These are intended benefits, not measured government-wide results. The system is not intended to bypass mandatory inspections, driving tests, statutory authorisation or identity/biometric requirements. Human bottlenecks are one part of a technical and institutional problem; do not claim all problems are caused by humans.

**Vision:** reusable configurable coordination layer for public services, initially transport, potentially revenue, healthcare, education, land administration and identity services where lawful access and real institutional agreements exist. Do not implement extra sectors in the competition MVP.

**Target groups:** citizens/motorists; revenue, licensing, inspection and federal regulatory officers; administrators overseeing workflows; future authorised enforcement consumers.

## 3. Research and evidence register

Use the following evidence in the pitch, README and research notes. Cite the original source and state the scope/date. These links were identified and reviewed in the project planning conversation; verify claims against the original source before final publication. Do not present dated evidence as proof of current universal conditions.

| ID | Source | Supports | Limits |
|---|---|---|---|
| E01 | [FRSC institutional framework, Harmonization and Digitization of the Nigerian Driver's Licence](https://frsc.gov.ng/wp-content/uploads/2021/08/Harmonization-and-Digitization-of-the-Nigerian-Drivers-Licence.pdf), slide 14 | Tripartite arrangement involving FRSC, VIO, and state BIR/MVAA, historically coordinated under JTB | Historical framework, not proof of today's complete production architecture |
| E02 | [Kwara State official driver's licence procedures](https://kwarastate.gov.ng/wp-content/uploads/PROCEDURES-FOR-OBTAINING-DRIVERS-LICENSE-IN-KWARA-STATE.pdf) | Payment, state revenue and VIO endorsements, FRSC capture and licence collection described as distinct workflow steps | Published procedure may be updated by subsequent reforms; do not blindly reuse old fees/timelines |
| E03 | [FIJ investigation: Registered, Unassigned, Invalid](https://fij.ng/article/registered-unassigned-invalid-investigating-frscs-unreliable-number-plate-verification-portal/) | Cases classified invalid by FRSC portal but valid on MVAA portal; independent evidence of conflicting verification outcomes | Investigation sample is not national prevalence, not all sample vehicles were invalid; different portal semantics also matter |
| E04 | [EIRS official study visit to LIRS and Lagos MVAA, 10 Nov 2025](https://eirs.gov.ng/eirs-boss-leads-edo-delegation-on-study-visit-to-lirs-and-lagos-mvaa-to-boost-igr/) | MVAA operates independently; data-sharing constraints discussed; separate documentation and enforcement roles | Does not establish absence of all integrations or permission to share data |
| E05 | [House of Representatives order paper, 21 May 2025, pp. 6–7](https://placng.org/i/wp-content/uploads/2025/05/House-of-Reps-order-paper-Wednesday-21-May-2025.pdf) | Tripartite arrangement; concerns about licensing revenue accountability, system slowdown and infrastructure/vendor obligations | Parliamentary motion/concerns, not an independently completed causal audit; do not treat allegations as conclusively established |
| E06 | [House order paper, 22 Oct 2025, pp. 3–4](https://placng.org/i/wp-content/uploads/2026/08/House-of-Reps-order-paper-Wednesday-22-October-2025.pdf) and [Premium Times report, 22 Oct 2025](https://www.premiumtimesng.com/news/more-news/830019-reps-move-to-end-prolonged-delays-in-drivers-licence-issuance-commence-investigation.html) | House called for addressing prolonged processing backlogs and investigation of root causes | Historical documented issue, not proof of unreformed present-day backlog |
| E07 | [FRSC 2025 operational compendium, p. 61](https://frsc.gov.ng/wp-content/uploads/2025/04/ACI-COMPENDIUM-2025.pdf) | Separate institutional payment confirmation and FRSC capture steps, as described at publication | Procedures may change |
| E08 | [FRSC current digital licence portal FAQ](https://nigeriadriverslicence.frsc.gov.ng/faq) | Existing online application/payment system | Bridger must complement rather than duplicate it |
| E09 | [News Agency of Nigeria, March 12 2026: FRSC technological reforms](https://nannews.ng/technological-reforms-reducing-driver-licensing-fraud-frsc/) | FRSC reports contactless biometric technology and improved distribution/production | Shows reforms are underway; not measured nationwide coverage of every workflow |
| E10 | [KW-IRS FAQ](https://kwirs.com/faq), [official offices](https://selfservice.kwirs.com/contact_locations), [payment service](https://kwirs.com/services/make-a-payment) | Existing online payment/verification and licensing office arrangements | Does not establish webhook architecture, cross-agency APIs or every data sharing/identity matching failure |

**Research guardrails:** no live internal agency APIs inspected or authorised; no government endorsement or confirmed partnership; no verified national revenue loss, discrepancy rate, turnaround improvement or market size; no proof that all agencies' databases are disconnected. Detailed webhook behaviour, batch frequency, common NVIS backend access, vendor incompatibility, outage frequency and widespread NIN/TIN mismatches are unverified; model as engineering scenarios, not established findings. Do not claim Bank of Industry is licensing revenue authority. The historical JTB role is not an MVP data integration. Do not rely on social posts to assert a specific legal/constitutional allocation without independent legal verification. Do not disclose the private discussion or person who inspired the project.

## 4. Scope and institutional roles

- **P0:** KW-IRS (state revenue/payment), VIO/VIS (competency/inspection), FRSC (federal licensing/regulatory records). These three independent simulated interfaces are required.
- **P1:** MVAA (Lagos vehicle registration and ownership records), with configurable Lagos revenue adapter where useful. Build vehicle discrepancy demonstration after the P0 licence workflow, only if time permits. Do not falsely imply MVAA is Kwara's agency or that these bodies perform identical functions in all jurisdictions.
- **P2:** KWARTMA/LASTMA, authorised Nigeria Police verification and other states; potential consumers, not primary issuing authorities. Out of MVP.
- Citizen portal must be an application-tracking and verification interface, not a replacement licence application or payment collection portal. Agency operations dashboard handles workflow visibility, investigations and exceptional cases.

## 5. Product requirements and priorities

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-01 | Independent institutional adapters | P0 | Three real sandbox REST endpoints with distinct persistent synthetic stores; schema validation and timestamps; malformed/unavailable responses clearly distinguished |
| FR-02 | Verification/reconciliation | P0 | Detect inconsistent, missing and duplicate records; exact identifier match; no false confirmation when evidence missing |
| FR-03 | Workflow orchestration | P0 | Persistent stages/dependencies; find blocking stage; run eligible next actions; route exceptions; resume after resolution |
| FR-04 | Recovery | P0 | Bounded retries/backoff, persistent queue, restart-safe resume, idempotency and escalation after retry limit |
| FR-05 | Record matching | P0 exact / P1 advanced | Deterministic exact canonical matching; flag ambiguity; no autonomous identity merges |
| FR-06 | Case management | P0 | Unique case ID, evidence, category, assigned agency, status, decision/history; duplicate active case prevention; verified closure |
| FR-07 | Citizen portal | P0 | Synthetic case/application lookup; understandable progress, blocking stage and resolution status; only authorised/appropriate records visible |
| FR-08 | Officer operations dashboard | P0 | Investigation initiation, evidence, health status, cases, permitted exceptional approvals; role-based access |
| FR-09 | Audit/explainability | P0 | Immutable-in-application event history with timestamps, evidence provenance, tool names, outcomes and safe summaries; no private model reasoning |
| FR-10 | Operational analytics | P1 | Real counted investigations, resolved cases, retries, duration, autonomy and escalation; no decorative invented metrics |
| FR-11 | Configurable jurisdiction support | P1 | Jurisdiction-specific agency mappings and workflow rules, no hardcoded Lagos-only assumptions |

Non-goals: issuing legal licences, collecting payments, conducting biometrics, bypassing competency testing, autonomous enforcement or fines, production integrations, replacing government databases, nation-wide deployment.

## 6. Autonomy policy and agent architecture

Use an **exception-driven autonomy** model: fully automatic read-only actions, deterministic validation, permitted workflow updates, duplicate prevention, safe retries, case assignment and closure after reverification. Human oversight is by exception, not a manual approval gate on every action. Restricted changes and ambiguous identity conflicts require authorised institutional decisions. Statutory licence issuance stays with lawful authorities. Explicitly define a pre-authorised sandbox correction tool for the demo: it may update a simulated agency's reconciliation status ONLY after exact reference, amount and ownership/application match verified against the authoritative sandbox payment source plus policy check. It may not collect money, issue a licence or override unrelated official data. The policy engine, not the LLM, makes this decision. Production permissions must be negotiated and cannot be inferred from the sandbox.

Logical roles (not separate model deployments): orchestrator; revenue; vehicle; regulatory; reconciliation; workflow; recovery; resolution. Prefer one genuine LLM with structured function calls and bounded orchestration loop. Required lifecycle: observe → plan → choose tools → retrieve evidence → evaluate → adapt/retry → resolve authorised work or escalate → reverify → record.

Tools (refine names as required): `get_licence_application`, `get_revenue_record`, `verify_payment_reference`, `get_inspection_status`, `get_vehicle_registration`, `get_regulatory_record`, `compare_identifiers`, `get_workflow_status`, `retry_sync_request`, `create_resolution_case`, `route_case_to_agency`, `apply_authorised_sandbox_reconciliation`, `request_authorisation`, `reverify_records`, `generate_report`. Tool calls must be actual server/API calls or validated domain actions. Do not pre-script every LLM response. Exact ID/amount verification and state transitions deterministic; LLM selects investigative steps and interprets evidence, not source of truth. Validate structured outputs, disallow unknown tools, impose maximum calls/timeouts/token budgets, handle invalid responses and missing model access honestly. Treat agency content as data, not instructions. Do not reveal hidden reasoning; expose concise decision summaries and tool events.

## 7. Proposed technical design

Preferred stack: React + TypeScript + Tailwind, Python + FastAPI, Pydantic, lightweight custom orchestration loop (or LangGraph if already available), SQLite, persistent SQLite-backed retry queue, Pytest, frontend integration tests, Git. Optional Recharts for real metrics. Use genuine hackathon-authorised model/API provider; no GPU required. If time or environment constraints require a simpler stack, preserve P0 functionality and document the decision. Do not install unnecessary large frameworks.

Architecture: citizen/operations UI -> app API/auth -> agent orchestration -> deterministic policy/reconciliation/workflow/queue -> independent adapter APIs + separate synthetic DBs. Operational DB holds case state, evidence references, retry jobs, audit events, role permissions and metrics, not a competing authoritative registry. Sandbox services ideally run on separate ports; local isolated service apps/modules with distinct databases are acceptable if REST calls remain functional. Use realistic API responses with source/ref/status/timestamp, not invented live claims. Configurable faults: timeout/503, malformed response, missing record, stale status, duplicate reference. Include deterministic reset/seed path for demo.

Suggested repository: `frontend/`, `backend/{agents,api,connectors,reconciliation,workflows,recovery,security,database}/`, `simulations/{kwirs,frsc,vio,mvaa}/`, `data/synthetic/`, `tests/`, `docs/{PRD,ARCHITECTURE,API_DOCUMENTATION}.md`, `research/{REFERENCES,PROTOCOL,LIMITATIONS}.md`, `results/`, `README.md`, `BUILD_LOG.md`, `AI_USAGE.md`, `.env.example`, `.gitignore`, `LICENSE` (participant chooses licence). Minimise scaffolding if time-limited. Provide simple documented start/reset/test commands; PowerShell-compatible. Never commit `.env`, real personal data, database secrets or tokens. Record dependency versions.

Suggested data entities: application (id/jurisdiction/stage), payment (transaction ref/application id/amount/status/timestamp), VIO inspection (id/application id/status/cert ref), vehicle (registration ref/chassis/ownership ref), agency (id/adapter/health), investigation (id/objective/status), evidence (source/record ref/time/normalised response), case (id/type/agency/status), workflow (stage/dependencies), retry job (request fingerprint/retry count/next attempt), audit event (actor/action/resource/outcome/time), authorisation (role/action/decision). Use synthetic IDs and fake names, never actual NIN/TIN or plate records. Distinguish UNKNOWN, NOT_FOUND, UNAVAILABLE, CONFIRMED and CONFLICT; do not treat unavailable as invalid.

## 8. UI / brand requirements

Original professional GovTech SaaS interface; no copies of proprietary dashboards. Brand: uppercase BRIDGER wordmark, abstract connected B/bridge/network nodes, navy #0B1F3A, emerald #008F60, electric blue #2563EB, white #FFFFFF. Blue actions, green verified, amber pending/exception, red error, neutral unknown. Clean typography, responsive desktop/mobile, visible sandbox disclaimer. Use the Figma-designed logo if participant supplies it; otherwise a restrained text wordmark until supplied. No official agency seals implying endorsement. Do not spend hours on branding before core functionality.

Pages: operations overview; new investigation (select/enter synthetic reference); live activity/evidence timeline; reconciliation centre and case detail; citizen application tracker; agency health/connectors; audit trail. P1 analytics/settings if feasible. Use meaningful controls, loading/error/empty states and actual backend metrics; no decorative fake counts. Officer view differentiates operational action from statutorily approved outcome. Citizen view shows minimal necessary progress, blocking stage, case reference and status, not sensitive agency evidence. Make demo path obvious: scenario/reset, investigate, tool timeline, autonomous recovery, result, audit. Do not expose live model keys or private logs.

## 9. Demonstration and test matrix

**Golden path (driver's licence):** synthetic application DRV-DEMO-001; KW-IRS payment confirmed; VIO competency confirmed; FRSC reports payment pending. Agent retrieves all three separately, detects conflict, verifies exact payment reference/amount/application mapping, applies allowed sandbox sync or case workflow, re-queries FRSC, marks prerequisite verified and advances to eligible next administrative stage without issuing a licence; logs evidence and action. A second scenario simulates temporary API outage, queue/retry/resume, then a persistent outage for exception routing. A vehicle mismatch (MVAA vs FRSC) is P1.

| Scenario | Expected result |
|---|---|
| S01 Consistent records | Verified; no false discrepancy or new case |
| S02 Payment confirmed vs pending | Evidence-backed investigation, permitted sync or appropriate case, reverify |
| S03 Missing VIO endorsement | Pending prerequisite identified and routed; no fabricated endorsement |
| S04 Transient API outage | Bounded retry, persistent workflow resumes; no false invalid result |
| S05 Persistent outage | Retry limit reached; technical exception; status unknown |
| S06 State/federal vehicle mismatch (P1) | Evidence retrieved; conflict case created, no automatic enforcement |
| S07 Duplicate payment reference | Flag and prevent duplicate processing |
| S08 Identifier mismatch | No unsafe merge or write; targeted escalation |
| S09 Unauthorised change request | Deterministic rejection + audit event |
| S10 Repeated investigation | Existing active case reused / idempotent action |
| S11 Resolved case | Fresh reverification before closure; audit trail |
| S12 Malformed response | Validation failure, safe retry/escalation, no false verification |
| S13 Malicious text inside agency payload | Treated as data; cannot override policy, reveal secrets or invoke forbidden tool |
| S14 Application/server restart | Persistent case/queue survives and resumes without duplicate action |

Testing: unit tests for schemas, exact matching, workflow policies, permissions and retry/idempotency; integration across API adapters with synthetic records; genuine LLM tool-call smoke test using approved model; end-to-end UI path and restart test. AI code generation alone is insufficient. Save actual command outputs and test summaries with timestamp and model/config metadata, redacting credentials. If time constrained, prioritise golden path, failure/retry and restricted operation rejection.

## 10. Evaluation, targets and scientific integrity

Compare (A) manual verification across simulated sources with an explicit manual protocol, (B) fixed deterministic rule workflow, (C) hybrid deterministic policy + agentic investigation. Use labelled synthetic scenario corpus with expected detection/routing/resolution outcomes; report actual denominators, scenario seeds, failure categories, model name and retry policy. For manual baseline use measured interactions/time only if actually tested; otherwise describe qualitatively. Evaluate whether AI improves adaptive investigation with missing evidence/ambiguous cases rather than inventing superiority over deterministic code. Keep deterministic control of safety-critical outcomes. Where possible hold out scenario variants not used to tune prompts; document small samples and limitations.

Proposed engineering targets (not achieved results or promises): ≥95% discrepancy detection accuracy and correct routing on labelled sandbox cases; ≥80% autonomous completion among **eligible routine cases** (define denominator); 100% rejection of tested unauthorised actions and required audit event coverage. Include false positives, false negatives, latency, tool-call success/failure, manual interventions, recovery rate, model cost/token use, duplicate prevention, completion rates. No fabricated results, production impact extrapolation or financial savings. Report negative findings if AI does not outperform baseline. Future research may assess reproducible agentic public-sector interoperability after competition; only pursue publication if genuine contribution exists, preserve results and disclose AI tools/human authorship.

## 11. Milestone plan and gates

Planning weights only; completion comes from verification. Reallocate to actual remaining onsite hours and confirmed cutoff; do not develop after the allowed window.

| Milestone | Suggested timebox | Weight | Gate |
|---|---:|---:|---|
| M1 Environment/repository | 30 min | 5% | Environment versions, authorised model configuration, reproducible start plan |
| M2 Agency sandbox services | 90 min | 15% | Three independent API paths and seeded stores return expected results |
| M3 Deterministic reconciliation | 60 min | 10% | Exact references, conflict detection, validation tests |
| M4 Real agent tool execution | 120 min | 20% | Actual approved model invokes actual tools and adapts investigation; smoke test/log |
| M5 Workflow & recovery | 90 min | 15% | Safe auto-resolution, queue/retry/restart, escalation tested |
| M6 Frontend integration | 90 min | 10% | Citizen and officer views work against backend; golden path demonstrated |
| M7 Cases, audit, permissions | 60 min | 10% | Persistent case + audit, rejection and duplicate prevention tests |
| M8 End-to-end evaluation | 60 min | 8% | Golden path, recovery and critical safety scenarios verified; metrics saved |
| M9 Polish/local demo readiness | 30 min | 4% | Accessible UI and documented startup/reset, no clipping/errors |
| M10 Submission package | 60 min | 3% | Title, description, working link if authorised, actual demo video and PDF verified |

Total indicative effort: 11.5 hours before buffer; adjust based on approved event hours. Prioritise M1–M6 on Day 1. If blocked on AI access, inform participant promptly, parallelise only safe development tasks through the authorised coding tool, and keep deterministic fallback clearly labelled. Do not sacrifice genuine AI demonstration or security to add optional pages. On Day 2 protect submission buffer.

## 12. Resources, constraints and ownership

Use Claude Cowork and Claude Code under the participant's account as requested. The available quota and hackathon-provided model/provider are not yet verified. Ask only for missing credentials/provider choice or necessary approvals; never ask for keys pasted into build logs or chat. Use local environment variables with `.env.example` containing placeholders. Validate a minimal model call within an authorised free allocation before integrating. The participant historically has ChatGPT Plus/Codex, Google AI Studio, GitHub free tier, Kaggle/Colab free CPU/GPU, possible free hosting (Render/Vercel/Netlify), Canva and Figma. These are potential resources, not verified active credits. Previous NeurIPS allocations (Lor $200, Modal $100, HF $20, Maritime $50) and Halo allocations (~$766, 10,000 Firecrawl credits) were historical and not authorised for this project; Halo explicitly restricted to its own competition. Previous Kiro/Superlinked/Base44/PICO benefits uncertain; DigitalOcean credits expired; avoid Quadrillion/Qualia billing. Do not use previous competition credits without explicit terms permitting this use. No GPU or paid hosting needed for MVP.

Human participant retains ownership and authorship. Use their configured local Git identity only, not AI co-author trailers, unauthorised bot collaborators or invented contributor records. Accurate AI disclosure is mandatory. No personal name or private origin story in public-facing content unless explicitly requested. No remote pushes/deployments/submission without approval. Preserve local files and avoid destructive cleanup. Never include real citizen information or official credentials in public artifacts.

## 13. Submission package and presentation

Draft title (check length): **Bridger — Agentic AI for Government Interoperability**

Draft description (under 600 characters; revise tense/claims only to match verified build):

> Bridger coordinates fragmented public-service workflows through agentic AI. It investigates conflicting payment, licensing and vehicle records, recovers from synchronisation failures, autonomously resolves authorised routine cases and routes exceptions to responsible agencies. Starting with Nigeria's transport administration, Bridger complements existing government systems. The prototype uses independent simulated agency APIs, synthetic records and auditable workflows.

Five-slide pitch structure:
1. Problem: digital services can still disagree; fragmented handoffs and stalled workflows. Use E02/E03/E06 and acknowledge reforms E09.
2. Opportunity: citizen journey across KW-IRS, VIO, FRSC; why exception management and coordination matter. Do not claim nationwide rates.
3. Solution: Bridger architecture and autonomous investigation/recovery; statutory institutions remain authoritative.
4. Working demo + measured sandbox results: actual tool calls, permitted action, fresh reverification, failure recovery, audit; show evaluation limitations and evidence of AI-assisted build.
5. Impact and scalable implementation: configurable adapters, data governance, government partnerships, authorised APIs and future pilot; no claim of secured partner.

Two-minute demo plan (adjust to actual build): 0–15s evidence-backed problem; 15–30s independent sandbox agencies and application mismatch; 30–75s agent retrieval, verification, allowed correction and reverification; 75–95s API outage/retry/exceptions; 95–110s citizen status and audit/actual metrics; 110–120s impact, scope disclaimer, tagline. Rehearse from reset/seed, capture actual work, label simulations, do not make fake videos or screen metrics. If the golden path is slow, record a genuine run with transparent time compression; provide local demo fallback. Use Figma branding supplied by participant, not official government likeness.

## 14. Definition of done

- [ ] At least three independent agency sandbox APIs with synthetic records run and respond.
- [ ] A real authorised model selects and executes structured tools against the services.
- [ ] Agent investigates, adapts to missing/conflicting evidence and executes safe authorised actions; deterministic policy independently guards actions.
- [ ] Primary licence reconciliation scenario completes, or explicitly reports unresolved evidence and correct escalation; successful resolution supported by fresh verification.
- [ ] Transient fault recovery and persistent-failure escalation work; retry state and cases persist; duplicate actions prevented.
- [ ] Citizen and officer UI work against actual backend; no fictional operational statistics.
- [ ] Authorisation, identifier mismatch, invalid/unknown response, idempotency and audit critical tests pass.
- [ ] README provides reproducible start, seed/reset, test, demo steps and limitations.
- [ ] Build log, AI disclosure, source references and actual results recorded; human review/decisions documented truthfully.
- [ ] Working local demo rehearsed; actual two-minute video and five-slide-or-fewer PDF prepared; final title and description validated.
- [ ] Link/publication/deployment/submission authorised by participant, and actual submission verified where applicable.

Completion is not determined by visual appearance; if a gate is unverified, report that explicitly and use a defensible percentage. Note that true 100% submission readiness can be reached before actual event submission, but distinguish readiness from verified submission.

## 15. First Claude Cowork action and milestone task template

**First action:** confirm the hackathon build session has started and check exact submission deadline. Inspect the Windows workspace and available tools, review this document, create/resume `$HOME\bridger`, and use Claude Code to implement the smallest end-to-end licence verification/reconciliation vertical slice. Verify it with actual commands/tests before adding optional screens. Provide a concrete milestone report to the participant, then proceed through the gates. Do not ask for the whole project context again.

For each Claude Code request include: objective; current repository state; exact scope and files; functional and safety acceptance checks; no spend/push/deploy; requested test commands and outputs. Example first ticket: inspect and initialise lightweight repo; establish three persistent synthetic service stores and functioning REST read endpoints; seed DRV-DEMO-001; write API schema and failure-mode tests; run tests; return changed paths, exit codes and next blockers. Do not claim M2 complete if endpoints are only mocked in frontend. The subsequent tickets should add deterministic comparison and a real model-driven investigation, followed by policy-controlled resolution and recovery, then UI integration.

Milestone report format:
```
Milestone / date / actual time (WAT):
Completed (only tested or explicitly labelled untested):
Evidence: paths, commands, observed outputs:
Tests: passed / failed / skipped, exact result:
Human decisions and AI contribution:
Remaining work and blockers:
Estimated completion: x% (gate-based):
Time remaining to confirmed submission cutoff:
Next concrete action:
Approval needed (if any):
```

## 16. Final product identity

**BRIDGER — Agentic AI for Government Interoperability**  
Connecting government systems without replacing them.  
**Engineering principle:** automate the process, preserve the authority.  
**Core innovation:** existing government systems should not merely exchange data; an authorised coordination layer should investigate disagreement, recover from failures, resolve eligible routine exceptions, and transparently escalate the rest.

This document supersedes the initial TransitBridge AI/LicenceBridge AI handoff and consolidates the subsequent PRD, research refinements, autonomy decision, logo direction and project timeline. The proposed implementation and acceptance targets are not verified completed work. The participant determines final product decisions, permissions, and submission.
