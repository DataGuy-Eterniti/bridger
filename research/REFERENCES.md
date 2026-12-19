# Research and evidence register

Sources behind Bridger's problem statement (from the build handoff, §3). Each entry states what it supports and,
just as important, what it does **not** show. They motivate the project; they are not evidence of current nationwide
failure rates, and several describe a moment in time that later reforms may have changed.

These links were identified and reviewed by the participant during planning. They were copied here from the handoff
and were **not re-fetched or re-verified** during the build; check each against the original before quoting it in
public material.

| ID | Source | Supports | Limits |
|---|---|---|---|
| E01 | [FRSC, Harmonization and Digitization of the Nigerian Driver's Licence](https://frsc.gov.ng/wp-content/uploads/2021/08/Harmonization-and-Digitization-of-the-Nigerian-Drivers-Licence.pdf), slide 14 | Tripartite arrangement involving FRSC, VIO and state revenue / MVAA, historically coordinated under the JTB | Historical framework, not proof of today's complete production architecture |
| E02 | [Kwara State, procedures for obtaining a driver's licence](https://kwarastate.gov.ng/wp-content/uploads/PROCEDURES-FOR-OBTAINING-DRIVERS-LICENSE-IN-KWARA-STATE.pdf) | Payment, state revenue and VIO endorsements, FRSC capture and licence collection are distinct workflow steps | Published procedure may have been updated by later reforms; do not reuse old fees or timelines |
| E03 | [FIJ investigation: Registered, Unassigned, Invalid](https://fij.ng/article/registered-unassigned-invalid-investigating-frscs-unreliable-number-plate-verification-portal/) | Vehicles classified invalid by the FRSC portal but valid on the MVAA portal: independent evidence that verification outcomes can conflict | The sample is not national prevalence; not all sample vehicles were invalid; different portal semantics also matter |
| E04 | [EIRS study visit to LIRS and Lagos MVAA, 10 Nov 2025](https://eirs.gov.ng/eirs-boss-leads-edo-delegation-on-study-visit-to-lirs-and-lagos-mvaa-to-boost-igr/) | MVAA operates independently; data-sharing constraints discussed; separate documentation and enforcement roles | Does not establish the absence of all integrations or any permission to share data |
| E05 | [House of Representatives order paper, 21 May 2025, pp. 6–7](https://placng.org/i/wp-content/uploads/2025/05/House-of-Reps-order-paper-Wednesday-21-May-2025.pdf) | Tripartite arrangement; concerns about licensing revenue accountability, system slowdown and infrastructure / vendor obligations | A parliamentary motion, not a completed causal audit; allegations are not established findings |
| E06 | [House order paper, 22 Oct 2025, pp. 3–4](https://placng.org/i/wp-content/uploads/2026/08/House-of-Reps-order-paper-Wednesday-22-October-2025.pdf) and [Premium Times, 22 Oct 2025](https://www.premiumtimesng.com/news/more-news/830019-reps-move-to-end-prolonged-delays-in-drivers-licence-issuance-commence-investigation.html) | The House called for prolonged licence-processing backlogs to be addressed and their root causes investigated | A documented historical issue, not proof of a present-day backlog. The order-paper URL is reproduced exactly as in the handoff; check that it resolves |
| E07 | [FRSC 2025 operational compendium, p. 61](https://frsc.gov.ng/wp-content/uploads/2025/04/ACI-COMPENDIUM-2025.pdf) | Separate institutional payment confirmation and FRSC capture steps, as described at publication | Procedures may change |
| E08 | [FRSC digital licence portal FAQ](https://nigeriadriverslicence.frsc.gov.ng/faq) | An online application and payment system already exists | Bridger must complement it, not duplicate it |
| E09 | [News Agency of Nigeria, 12 Mar 2026: FRSC technological reforms](https://nannews.ng/technological-reforms-reducing-driver-licensing-fraud-frsc/) | FRSC reports contactless biometrics and improved production / distribution | Shows reforms are under way; not measured nationwide coverage of every workflow |
| E10 | [KW-IRS FAQ](https://kwirs.com/faq), [offices](https://selfservice.kwirs.com/contact_locations), [payment service](https://kwirs.com/services/make-a-payment) | Online payment / verification and licensing-office arrangements already exist | Does not establish webhook architecture, cross-agency APIs, or any data-sharing or identity-matching failure |

## Guardrails used when writing about the problem

- No internal agency API was inspected or authorised. There is no government endorsement or partnership.
- No national revenue loss, discrepancy rate, turnaround improvement or market size has been verified, and none is
  claimed.
- There is no proof that all agencies' databases are disconnected.
- Webhook behaviour, batch frequency, shared backend access, vendor incompatibility, outage frequency and widespread
  NIN/TIN mismatches are unverified. Bridger models them as **engineering scenarios**, not established findings.
- The historical JTB role is not an MVP data integration.

## Where the sources are used

- README "The problem" and the landing page problem section: E02, E03, E06 (each with its limit stated beside it).
- Scenario design (S03 missing endorsement, S07/S08 conflicts, S04/S05 outages): E01, E02, E07 for the workflow
  shape; the failure modes themselves are engineering scenarios (see guardrails).
- Evaluation and its limits: [`results/EVALUATION.md`](../results/EVALUATION.md), [`LIMITATIONS.md`](LIMITATIONS.md).
