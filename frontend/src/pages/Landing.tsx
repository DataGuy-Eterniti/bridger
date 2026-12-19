import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import GridNet from "../components/GridNet";
import HeroEvents from "../components/HeroEvents";
import { Icon } from "../components/icons";
import LoopVideo from "../components/LoopVideo";
import Orbit from "../components/Orbit";
import {
  BUTTON, BrowserFrame, Chip, ErrorBox, Kicker, Loading, Mono, Pill, SandboxBadge, Section, TwoTone, buttonBase,
} from "../components/ui";
import { PORTAL_PATH, useAuth } from "../auth";
import { DemoButtons, useDemoAccounts } from "../components/DemoAccess";
import { useApi } from "../hooks";
import { useCountUp, useSeenOnce } from "../motion";

interface PublicStats {
  investigations: number;
  ai_investigations: number;
  deterministic_investigations: number;
  autonomous_resolutions: number;
  cases_resolved: number;
  cases_escalated: number;
  policy_allow: number;
  policy_deny: number;
  retry_attempts: number;
  security_rejections: number;
  agencies: { agency: string; status: "UP" | "UNAVAILABLE" }[];
}

const TOTAL = 6;

function SectionHead({ index, kicker, title, lead, children }: { index: number; kicker: string; title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-6 border-b border-grid px-4 py-10 sm:px-8">
      <div className="max-w-2xl">
        <Kicker index={index} total={TOTAL}>{kicker}</Kicker>
        <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-text sm:text-[40px]">{title}</h2>
        {lead && <p className="mt-4 text-[16px] text-steel">{lead}</p>}
      </div>
      {children}
    </div>
  );
}

// Illustration only: real tool names, no numbers. The live, real timeline is on /investigate.
const SAMPLE = [
  { tool: "get_licence_application", agency: "FRSC", outcome: "OK", text: "Stage PAYMENT_VERIFICATION, payment PENDING" },
  { tool: "compare_identifiers", agency: "KW-IRS · FRSC", outcome: "PENDING_SYNC", text: "Exact reference, amount and application match" },
  { tool: "apply_authorised_sandbox_reconciliation", agency: "FRSC", outcome: "ALLOW", text: "Policy engine: all checks passed" },
  { tool: "reverify_records", agency: "All", outcome: "CONFIRMED", text: "Fresh reads agree on both sides" },
  { tool: "generate_report", agency: "Bridger", outcome: "RESOLVED", text: "Case closed after re-verification" },
];

const PROBLEMS = [
  { lead: "Each step is digital. The journey is not.", text: "Payment, VIO endorsement and FRSC capture are separate steps handled by separate agencies.",
    source: "Kwara State driver's licence procedures", href: "https://kwarastate.gov.ng/wp-content/uploads/PROCEDURES-FOR-OBTAINING-DRIVERS-LICENSE-IN-KWARA-STATE.pdf" },
  { lead: "Portals can disagree about the same record.", text: "An investigation found government portals returning conflicting results for the same vehicles.",
    source: "FIJ: Registered, Unassigned, Invalid", href: "https://fij.ng/article/registered-unassigned-invalid-investigating-frscs-unreliable-number-plate-verification-portal/" },
  { lead: "Delays reach the legislature.", text: "The House of Representatives moved to address prolonged licence-issuance backlogs.",
    source: "Premium Times, October 2025", href: "https://www.premiumtimesng.com/news/more-news/830019-reps-move-to-end-prolonged-delays-in-drivers-licence-issuance-commence-investigation.html" },
];

const CYCLE = [
  ["Observe.", "Start from one record and read what it says."],
  ["Plan.", "Choose the next agency to ask, based on the evidence so far."],
  ["Act.", "Call real tools against each agency's API."],
  ["Evaluate.", "Exact, deterministic matching decides what agrees."],
  ["Adapt.", "Outages queue a bounded retry instead of a guess."],
  ["Resolve or escalate.", "Fix what policy allows; route the rest to the agency that must act."],
  ["Re-verify.", "Fresh reads before any case is closed."],
  ["Record.", "Every step lands in an append-only audit log."],
];

const ACTIONS: { label: string; icon: () => ReactNode; text: string }[] = [
  { label: "Investigate", icon: Icon.Investigate, text: "AI chooses the next read" },
  { label: "Compare", icon: Icon.Compare, text: "Exact ref, amount, application" },
  { label: "Verify", icon: Icon.Verify, text: "Policy engine, not the model" },
  { label: "Retry", icon: Icon.Retry, text: "2 / 4 / 8 s, max 3" },
  { label: "Escalate", icon: Icon.Escalate, text: "Route to the owning agency" },
  { label: "Re-verify", icon: Icon.Reverify, text: "Fresh reads before closing" },
  { label: "Resolve", icon: Icon.Resolve, text: "Only the permitted sandbox sync" },
  { label: "Audit", icon: Icon.Audit, text: "Append-only, every action" },
];

const RULES = [
  ["KW-IRS confirms the payment.", "Read in this investigation, less than five minutes old."],
  ["Reference, amount and application match exactly.", "No fuzzy matching, no identity merges."],
  ["FRSC still shows the payment as pending.", "Anything else is a conflict, never a write."],
  ["No duplicate reference, no open conflict case.", "Either one sends the case to a human."],
  ["The model cannot grant itself permission.", "Its words never reach the policy check; only the application id does."],
];

const PORTALS = [
  { title: "KW-IRS", kicker: "Revenue", text: "See every read Bridger makes on payment records, and the cases routed to revenue.", to: "/portal/kwirs", icon: Icon.Revenue },
  { title: "VIO", kicker: "Competency", text: "Record a missing endorsement and watch Bridger re-verify and close the case.", to: "/portal/vio", icon: Icon.Inspection },
  { title: "FRSC", kicker: "Licensing", text: "Follow policy-checked payment syncs on licence records as they happen.", to: "/portal/frsc", icon: Icon.Licence },
  { title: "Operations", kicker: "Coordinator", text: "Run investigations, watch the agent's tool calls live, and audit every decision.", to: "/ops", icon: Icon.Operations },
  { title: "Citizens", kicker: "Public", text: "Check an application's stage and who it is waiting on. No account needed.", to: "/track", icon: Icon.Citizen },
];

const FAQ = [
  ["Is Bridger connected to real government systems?", "No. KW-IRS, VIO and FRSC are simulated sandboxes with synthetic records. Bridger talks to them over HTTP exactly as it would to real agency APIs, but no real system was accessed and no endorsement is implied."],
  ["Does Bridger issue licences or collect payments?", "No. It coordinates records between agencies. Statutory decisions, payments, biometrics and licence production stay with the authorities."],
  ["What does the AI actually decide?", "Which agency to ask next and how to read the evidence. Matching, permissions and the one allowed write are deterministic code. The model's verdict is stored next to the deterministic check, and disagreements are flagged."],
  ["Can the AI change agency records?", "Only one thing, in the sandbox: marking an FRSC payment as verified, and only after the policy engine confirms every rule from fresh evidence. Everything else is routed to the agency that owns the record."],
  ["What happens when an agency system is down?", "Its status becomes unknown, never invalid. Bridger queues a bounded retry and resumes automatically; if the agency stays down, it opens a technical case."],
  ["What if the AI model is unavailable?", "Bridger switches to a clearly labelled deterministic fallback that runs the same tools in a fixed order. It is never presented as AI output."],
];

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <ul>
      {FAQ.map(([q, a], i) => (
        <li key={q} className="border-b border-grid last:border-b-0">
          <h3>
            <button type="button" aria-expanded={open === i} aria-controls={`faq-${i}`} onClick={() => setOpen(open === i ? null : i)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-5 text-left text-[16px] text-text hover:text-ion sm:px-8">
              {q}
              <span className={`shrink-0 text-steel transition-transform ${open === i ? "rotate-180" : ""}`}><Icon.Chevron /></span>
            </button>
          </h3>
          <div id={`faq-${i}`} role="region" hidden={open !== i} className="px-4 pb-6 text-[15px] leading-relaxed text-steel sm:px-8">{a}</div>
        </li>
      ))}
    </ul>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Big live number: counts up from 0 the first time the results grid is on screen (final value under reduced motion). */
function CountUp({ value, start }: { value: number; start: boolean }) {
  return <>{useCountUp(value, start).toLocaleString()}</>;
}

function LiveResults({ data, error, loading, reload }: { data: PublicStats | null; error: unknown; loading: boolean; reload: () => void }) {
  const [ref, seen] = useSeenOnce<HTMLDivElement>();
  if (error) return <div className="p-6"><ErrorBox error={error} onRetry={reload} /></div>;
  if (loading && !data) return <div className="p-6"><Loading label="Counting" /></div>;
  if (!data) return null;
  const cells: [string, number, string][] = [
    ["Investigations", data.investigations, `${data.ai_investigations} AI · ${data.deterministic_investigations} deterministic`],
    ["Resolved automatically", data.autonomous_resolutions, `${plural(data.cases_resolved, "case", "cases")} resolved in total`],
    ["Escalated to an agency", data.cases_escalated, "routed with evidence"],
    ["Policy decisions", data.policy_allow + data.policy_deny, `${data.policy_allow} allowed · ${data.policy_deny} denied`],
    ["Automatic retries", data.retry_attempts, "bounded, never a guess"],
    ["Blocked requests", data.security_rejections, "refused and audited"],
  ];
  return (
    <div ref={ref} className="cells grid-cols-2 lg:grid-cols-3">
      {cells.map(([label, value, sub]) => (
        <div key={label} className="p-6">
          <p className="label">{label}</p>
          <p className="mt-3 text-[48px] font-light leading-none tracking-tight tabular-nums text-text"><CountUp value={value} start={seen} /></p>
          <p className="mt-2 font-mono text-[12px] text-steel">{sub}</p>
        </div>
      ))}
    </div>
  );
}

export default function Landing() {
  const location = useLocation();
  const stats = useApi<PublicStats>("/api/public/stats", 10000);
  const { user } = useAuth();
  const demo = useDemoAccounts();
  const statuses = Object.fromEntries((stats.data?.agencies ?? []).map((a) => [a.agency, a.status]));

  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [location.hash]);

  return (
    <>
      {/* Hero */}
      <Section crosshair={false} className="overflow-hidden px-4 pb-16 pt-14 text-center sm:px-8 sm:pt-20">
        <GridNet id="hero" />
        <HeroEvents />
        <div className="relative z-10">
        <div className="flex justify-center"><Pill>Kwara AI Summit 2.0 · Govern track</Pill></div>
        <h1 className="mx-auto mt-8 max-w-4xl text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-text sm:text-[56px] lg:text-[72px]">
          Agentic Governance System for <span className="text-ion">Public Service</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-[17px] leading-relaxed text-steel">
          <span className="text-text">When revenue, inspection and licensing records disagree, Bridger investigates.</span>{" "}
          It fixes the routine cases it is authorised to fix, recovers from outages, and routes everything else to the agency that must act.
        </p>
        {demo?.demo_login && !user ? (
          <div className="mx-auto mt-8 max-w-[560px]">
            <p className="label">One-click demo access · no password</p>
            <DemoButtons className="mt-3" />
            <div className="mt-3 flex justify-center">
              <Link to="/track" className="inline-flex items-center gap-1 text-[14px] text-ion hover:underline">Track an application, no sign-in <Icon.Arrow /></Link>
            </div>
          </div>
        ) : (
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to={user ? PORTAL_PATH[user.agency] : "/login"} className={`${buttonBase} ${BUTTON.primary}`}>
              {user ? "Open your workspace" : "Try the live demo"} <Icon.Arrow />
            </Link>
            <Link to="/track" className={`${buttonBase} ${BUTTON.ghost}`}>Track an application</Link>
          </div>
        )}
        <div className="mt-6 flex justify-center"><SandboxBadge /></div>

        <div className="mx-auto mt-14 max-w-3xl text-left">
          <BrowserFrame url="bridger · investigation · DRV-DEMO-001" right={<span className="label">illustration</span>}>
            <ol className="divide-y divide-grid">
              {SAMPLE.map((s, i) => (
                <li key={s.tool} className="grid grid-cols-[2rem_1fr] gap-3 px-4 py-3 sm:grid-cols-[2.5rem_1fr_auto]">
                  <Mono className="text-steel">{String(i + 1).padStart(2, "0")}</Mono>
                  <div className="min-w-0">
                    <Mono className="break-all text-text">{s.tool}</Mono> <span className="text-[12px] text-steel">{s.agency}</span>
                    <p className="text-[13px] text-steel">{s.text}</p>
                  </div>
                  <span className="col-start-2 sm:col-start-3"><Chip value={s.outcome} /></span>
                </li>
              ))}
            </ol>
          </BrowserFrame>
          <p className="mt-3 text-center text-[12px] text-steel">Illustration of the golden path. The live timeline runs in the Operations workspace.</p>
        </div>
        </div>
      </Section>

      {/* 01 Problem */}
      <Section id="problem" reveal>
        <SectionHead index={1} kicker="The problem" title={<>Digital agencies, <span className="text-steel">disconnected journeys.</span></>} />
        <div className="cells grid-cols-1 md:grid-cols-3">
          {PROBLEMS.map((p) => (
            <div key={p.source} className="flex flex-col justify-between gap-6 p-6 sm:p-8">
              <TwoTone lead={p.lead}>{p.text}</TwoTone>
              <a href={p.href} target="_blank" rel="noreferrer" className="font-mono text-[12px] text-ion hover:underline">{p.source} ↗</a>
            </div>
          ))}
        </div>
        <p className="border-t border-grid px-4 py-4 text-[13px] text-steel sm:px-8">
          These sources motivate the project. They are not evidence of current nationwide failure rates, and FRSC has since reported reforms.
        </p>
      </Section>

      {/* 02 How it works */}
      <Section id="how" reveal>
        <SectionHead index={2} kicker="How Bridger works" title={<>One agent between three agencies, <span className="text-steel">reaching each over its own API.</span></>} />
        <div className="cells grid-cols-1 lg:grid-cols-2">
          <div className="flex items-center justify-center p-6 sm:p-10">
            <LoopVideo fallback={<Orbit statuses={statuses} />} />
          </div>
          <ol className="p-6 sm:p-10">
            {CYCLE.map(([lead, text], i) => (
              <li key={lead} className="grid grid-cols-[2.5rem_1fr] gap-2 border-b border-grid py-3 last:border-b-0">
                <Mono className="text-ion">{String(i + 1).padStart(2, "0")}</Mono>
                <TwoTone lead={lead}>{text}</TwoTone>
              </li>
            ))}
          </ol>
        </div>
      </Section>

      {/* 03 Portals */}
      <Section id="portals" reveal>
        <SectionHead index={3} kicker="Three agencies, one workflow" title={<>Bridger automates the workflow. <span className="text-steel">Each agency watches its part.</span></>}>
          <Link to="/login" className={`${buttonBase} ${BUTTON.ghost}`}>Sign in to a workspace</Link>
        </SectionHead>
        <ul className="cells grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
          {PORTALS.map((p) => (
            <li key={p.title}>
              <Link to={p.to} className="group flex h-full flex-col gap-4 p-6 hover:bg-carbon">
                <span className="text-steel group-hover:text-ion"><p.icon /></span>
                <span className="label">{p.kicker}</span>
                <span className="text-[20px] font-semibold tracking-tight text-text">{p.title}</span>
                <span className="text-[14px] text-steel">{p.text}</span>
                <span className="mt-auto inline-flex items-center gap-1 font-mono text-[12px] text-ion">Open <Icon.Arrow /></span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="cells grid-cols-1 border-t border-grid">
          <div className="flex flex-wrap items-start gap-4 p-6 sm:p-8">
            <span className="text-ion"><Icon.Escalate /></span>
            <TwoTone lead="Triggered by the people who hit the problem." className="max-w-3xl">
              A VIO officer verifying a licence at the roadside, a citizen reporting that a paid fee still shows pending,
              or a monitor spotting a stalled record can start the same investigation, under the same policy and audit.
            </TwoTone>
          </div>
        </div>
      </Section>

      {/* 04 Safety */}
      <Section id="safety" reveal>
        <SectionHead index={4} kicker="Safety by design" title={<>Automate the process. <span className="text-steel">Preserve the authority.</span></>}
                     lead="The language model chooses where to look. Deterministic code decides what is true and what may change." />
        <div className="cells grid-cols-1 lg:grid-cols-[1.2fr_1fr]">
          <ul className="cells grid-cols-2 sm:grid-cols-4">
            {ACTIONS.map((a) => (
              <li key={a.label} className="flex flex-col gap-3 p-5">
                <span className="text-ion"><a.icon /></span>
                <span className="text-[15px] font-medium text-text">{a.label}</span>
                <span className="text-[12px] text-steel">{a.text}</span>
              </li>
            ))}
          </ul>
          <div className="p-6 sm:p-8">
            <p className="label">The one permitted write: payment sync, allowed only if</p>
            <ol className="mt-4 space-y-4">
              {RULES.map(([lead, text], i) => (
                <li key={lead} className="grid grid-cols-[2rem_1fr] gap-2">
                  <Mono className="text-ion">{String(i + 1).padStart(2, "0")}</Mono>
                  <TwoTone lead={lead}>{text}</TwoTone>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </Section>

      {/* 05 Results */}
      <Section id="results" reveal>
        <SectionHead index={5} kicker="Live results" title={<>Counted, <span className="text-steel">not claimed.</span></>}
                     lead="Every number below comes from Bridger's database right now. Sandbox data only; a demo reset sets them back to zero." />
        <LiveResults data={stats.data} error={stats.error} loading={stats.loading} reload={() => void stats.reload()} />
      </Section>

      {/* 06 FAQ */}
      <Section id="faq" reveal>
        <SectionHead index={6} kicker="FAQ" title="Frequently asked questions" />
        <Faq />
      </Section>
    </>
  );
}
