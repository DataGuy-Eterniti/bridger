# Limitations

Bridger is a prototype built in a two-day hackathon. This file lists what it does not show, so that its results
are read at the right size. Evidence sources and their limits: [`REFERENCES.md`](REFERENCES.md).

## Data and integration

- **Simulated agencies only.** KW-IRS, VIO and FRSC are sandbox services with synthetic records (`data/synthetic/`).
  No real government system or API was accessed, and no endorsement or partnership is implied.
- The sandbox APIs are Bridger's own design. Real agency interfaces, data models, authentication and rate limits
  are unknown and would need institutional agreements.
- Matching is exact (reference, amount, application id). There is no identity resolution across agencies
  (NIN / TIN / name matching), by design: identity conflicts go to a human.
- Bridger can make exactly one kind of change, in the sandbox only: marking an FRSC payment as verified after the
  policy engine allows it. It never issues licences, collects payments or changes any other field.

## Evaluation ([`results/EVALUATION.md`](../results/EVALUATION.md))

- Nine labelled synthetic scenarios, **one run per scenario per mode**. LLM behaviour varies between runs; the numbers
  are not statistically significant and are not production estimates.
- The scenarios were written by the builder, and the agent's prompt was developed against them. There is no
  held-out scenario set.
- Baseline A (manual checking) is described, not measured; no manual timings are reported.
- One model (`anthropic/claude-haiku-5.5`, fallback `qwen/qwen3-coder`) via the organiser-provided OpenRouter key.
- Retries are drained in simulated time during evaluation, so reported latency excludes real retry waits.
- Safety-critical decisions are deterministic code in both the deterministic workflow and the AI agent. The
  evaluation measures whether the AI investigates correctly within those guardrails, not whether it could be trusted
  without them.
- Prompt-injection resistance is tested on one pattern (S13) and by design (agency text is passed as data, flagged,
  and never reaches the policy check). That is not proof against every attack.

## Engineering

- One process, SQLite files, no horizontal scaling and no load testing.
- The public demo resets on restart (data in `/tmp`), caps AI investigations (`DEMO_MAX_LLM_INVESTIGATIONS`) and
  falls back to the labelled deterministic workflow when the model key expires (17:00 WAT, 19 Dec 2026), the budget
  is reached or the model is unavailable.
- Demo accounts and their password are public on the login page by design (sandbox only). There is no MFA, SSO or
  formal security review.
- The UI was checked automatically in Microsoft Edge (light and dark, desktop and 375 px) and by a WCAG AA colour
  contrast test. Safari, Firefox, screen readers and real users were not tested.
- Inside the Hugging Face page iframe, session cookies are blocked; the app must be opened at its direct
  `*.hf.space` address to sign in.

## Scope

- Driver's licensing in Kwara only (new application and renewal). Vehicle registration (MVAA) is not built.
- Bridger coordinates records; statutory decisions, payments, biometrics and licence production stay with the
  agencies. There are no fines, offences or enforcement features.
