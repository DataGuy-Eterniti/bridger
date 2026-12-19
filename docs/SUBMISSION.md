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

Links bar (same as the README; replace the text between the VIDEO and DECK markers once the links exist):

Live demo: https://eterniti-bridger.hf.space · Demo video: <!-- VIDEO -->https://drive.google.com/file/d/1F7KWgFKzBAXhO61dADFjnJrNuuG7PO9u/view<!-- /VIDEO --> · Pitch deck (PDF): <!-- DECK -->https://drive.google.com/file/d/1JtbSb_wZethzqHBNrfcDqGTpTNPdLksY/view?usp=sharing<!-- /DECK --> · Scenarios: https://eterniti-bridger.hf.space/scenarios · Evaluation: [results/EVALUATION.md](../results/EVALUATION.md)

| Item | Value | Status |
|---|---|---|
| Public repository | https://github.com/DataGuy-Eterniti/bridger | public |
| Public demo | https://eterniti-bridger.hf.space (see [DEPLOYMENT.md](DEPLOYMENT.md)) | live |
| Scenarios page | https://eterniti-bridger.hf.space/scenarios | live |
| Evaluation | [results/EVALUATION.md](../results/EVALUATION.md) | done (M8) |
| Demo video (≤ 2 min) | <!-- VIDEO -->https://drive.google.com/file/d/1F7KWgFKzBAXhO61dADFjnJrNuuG7PO9u/view<!-- /VIDEO --> | added |
| Pitch deck (≤ 5 slides, PDF) | <!-- DECK -->https://drive.google.com/file/d/1JtbSb_wZethzqHBNrfcDqGTpTNPdLksY/view?usp=sharing<!-- /DECK --> | added |

Judges: open the demo link and click a demo button ("Enter as Ops (demo)", or a KW-IRS, VIO or FRSC officer). No
account or password is needed. Space secret: `OPENROUTER_API_KEY` only (`SANDBOX_SERVICE_TOKEN` optional).

## Claims check

The description claims only what is built and tested. The tests are in [`tests/`](../tests); live runs are in
[`results/`](../results). The vehicle-registration (MVAA) scenario from the planning documents is **not**
mentioned because it was not built (P1).
