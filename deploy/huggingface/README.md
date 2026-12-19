---
title: Bridger
colorFrom: gray
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
short_description: Agentic Governance System for Public Service
---

# Bridger

**Agentic Governance System for Public Service.**

Bridger is an AI coordination layer for government services. When revenue, inspection and licensing records disagree
(state revenue KW-IRS, the Vehicle Inspection Office and the FRSC), Bridger investigates over each agency's API,
resolves the routine cases a deterministic policy engine permits, recovers from outages with a persistent retry queue,
and routes everything else to the agency that must act, with a full append-only audit trail.

**All agencies in this demo are simulated sandboxes with synthetic data.** No real government system is accessed and
no endorsement is implied.

- Open the app in a full window (sign-in does not work inside the embedded frame on this page).
- Click a demo button ("Enter as Ops (demo)", or a KW-IRS, VIO or FRSC officer): no account or password needed. Or
  track an application without signing in at `/track`.
- AI investigations use an organiser-provided OpenRouter key; when it is unavailable, Bridger runs a clearly labelled
  deterministic fallback.

Built for the Kwara AI Summit 2.0 hackathon by Adeniji Elijah Adetomiwa (@DataGuy-Eterniti).
Source code, documentation and AI-usage disclosure: https://github.com/DataGuy-Eterniti/bridger
