# Bridger: submission text

Checked automatically by `tests/test_submission.py` (`python -m scripts.check_submission`): the title must be at
most 80 characters and the description at most 600. Only the text between the markers is submitted.

## Title

<!-- TITLE:START -->
Bridger — Agentic Governance System for Public Service
<!-- TITLE:END -->

## Description

<!-- DESCRIPTION:START -->
Bridger is an AI agent that coordinates fragmented public-service workflows. When revenue, inspection and licensing records disagree, it investigates each agency over its API, resolves routine cases only where a deterministic policy permits, recovers from outages with automatic retries, and routes everything else to the responsible agency with a full audit trail. Starting with Kwara driver's licensing, it complements existing government systems. Prototype: simulated agency APIs, synthetic data.
<!-- DESCRIPTION:END -->

## Links

| Item | Value | Status |
|---|---|---|
| Public repository | https://github.com/DataGuy-Eterniti/bridger | pending: participant pushes |
| Public demo | `https://<hf-user>-bridger.hf.space` (see [DEPLOYMENT.md](DEPLOYMENT.md)) | pending: participant deploys |
| Demo video (≤ 2 min) | `<link>` | pending |
| Slides (≤ 5, PDF) | `<link>` | pending |

Judges: open the demo link and click a demo button ("Enter as Ops (demo)", or a KW-IRS, VIO or FRSC officer). No
account or password is needed. Space secret: `OPENROUTER_API_KEY` only (`SANDBOX_SERVICE_TOKEN` optional).

## Claims check

The description claims only what is built and tested. The tests are in [`tests/`](../tests); live runs are in
[`results/`](../results). The vehicle-registration (MVAA) scenario from the planning documents is **not**
mentioned because it was not built (P1).
