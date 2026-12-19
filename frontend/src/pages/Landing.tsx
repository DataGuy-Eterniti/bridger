import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import GridNet from "../components/GridNet";
import HeroEvents from "../components/HeroEvents";
import { Icon } from "../components/icons";
import LandingPlayer, { PlayerBoundary } from "../components/LandingPlayer";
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

const TOTAL = 5;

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

/** Triggers that exist in code (backend: investigations.trigger + the recovery worker). */
const TRIGGERS: [string, string][] = [
  ["An operations officer", "starts a check from Investigate."],
  ["A VIO officer at the roadside", "checks a licence; Bridger looks into it."],
  ["A citizen", "reports on the tracker that their status looks wrong."],
  ["An agency acts", "for example VIO records a missing endorsement, and Bridger checks again."],
  ["An agency comes back", "after an outage, and Bridger resumes the check it paused."],
  ["The stalled-application monitor", "(switched on by Ops) picks up applications stuck for over a day."],
];

const SAFETY_LINES = [
  "Only one kind of change, and only after the safety rules say yes.",
  "Text in agency records is treated as information, never as orders.",
  "If the AI is unavailable, a labelled backup takes over.",
];

const PORTALS = [
  { title: "KW-IRS", kicker: "Revenue", text: "See every read Bridger makes on payment records, and the cases routed to revenue.", to: "/portal/kwirs", icon: Icon.Revenue },
  { title: "VIO", kicker: "Competency", text: "Record a missing endorsement and watch Bridger re-verify and close the case.", to: "/portal/vio", icon: Icon.Inspection },
  { title: "FRSC", kicker: "Licensing", text: "Follow policy-checked payment syncs on licence records as they happen.", to: "/portal/frsc", icon: Icon.Licence },
  { title: "Operations", kicker: "Coordinator", text: "Run investigations, watch the agent's tool calls live, and audit every decision.", to: "/ops", icon: Icon.Operations },
  { title: "Citizens", kicker: "Public", text: "Check an application's stage and who it is waiting on. No account needed.", to: "/track", icon: Icon.Citizen },
];

const FAQ = [
  ["Is Bridger connected to real government systems?", "No. KW-IRS, VIO and FRSC here are practice copies filled with made-up records. Bridger talks to them the same way it would talk to the real ones."],
  ["Does Bridger issue licences or collect payments?", "No. It only lines up records between agencies. Payments, tests, photos and licences stay with the agencies."],
  ["What does the AI actually decide?", "Which agency to ask next and what the answers mean. Fixed rules written in code check the facts, and Bridger flags any time the AI disagrees with them."],
  ["Can the AI change agency records?", "Only one thing: marking an FRSC payment as verified, and only after every safety rule passes on fresh records. Anything else goes to the agency that owns it."],
  ["What happens when an agency system is down?", "Bridger treats the record as unknown, not wrong. It tries again a few times on its own, then opens a case for a person if the system stays down."],
  ["What if the AI model is unavailable?", "Bridger runs the same checks in a fixed order without the AI, and labels the result clearly so it is never mistaken for AI work."],
];

/** Two-column list (one column under 768 px): lime check circle, bold question, short plain answer. */
function Faq() {
  return (
    <ul className="grid gap-x-10 gap-y-8 px-4 py-8 sm:px-8 md:grid-cols-2" data-faq>
      {FAQ.map(([q, a]) => (
        <li key={q} className="grid grid-cols-[1.75rem_1fr] gap-3">
          <span aria-hidden className="mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-ionfill text-onion ring-1 ring-ion/40">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </span>
          <div>
            <h3 className="text-[16px] font-semibold leading-snug text-text">{q}</h3>
            <p className="mt-1.5 text-[15px] leading-relaxed text-steel">{a}</p>
          </div>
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

      {/* 02 See Bridger work (the Scenarios board + player; the loop video only if the player fails) */}
      <Section id="how" reveal>
        <SectionHead index={2} kicker="How Bridger works" title="See Bridger work"
                     lead={<>Paid at KW-IRS. Still &ldquo;pending&rdquo; at FRSC. Bridger finds out why and fixes it, or sends it to the agency that must act.</>} />
        <PlayerBoundary fallback={<div className="flex items-center justify-center p-6 sm:p-10"><LoopVideo fallback={<Orbit statuses={statuses} />} /></div>}>
          <LandingPlayer />
        </PlayerBoundary>
        <ul id="safety" className="cells scroll-mt-24 grid-cols-1 border-t border-grid md:grid-cols-3" aria-label="Safety">
          {SAFETY_LINES.map((line) => (
            <li key={line} className="flex items-start gap-3 p-5 sm:p-6">
              <span className="mt-0.5 text-ion"><Icon.Verify /></span>
              <span className="text-[15px] text-text">{line}</span>
            </li>
          ))}
        </ul>
        <div className="border-t border-grid p-5 sm:p-8" data-triggers>
          <p className="label">What starts Bridger</p>
          <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {TRIGGERS.map(([lead, text]) => (
              <li key={lead} className="text-[14px] text-steel"><span className="text-text">{lead}</span> {text}</li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] text-muted">Next: check every new payment automatically, nightly sweep.</p>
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

      {/* 05 Results */}
      <Section id="results" reveal>
        <SectionHead index={4} kicker="Live results" title={<>Counted, <span className="text-steel">not claimed.</span></>}
                     lead="Every number below comes from Bridger's database right now. Sandbox data only; a demo reset sets them back to zero." />
        <LiveResults data={stats.data} error={stats.error} loading={stats.loading} reload={() => void stats.reload()} />
      </Section>

      {/* 06 FAQ */}
      <Section id="faq" reveal>
        <SectionHead index={5} kicker="FAQ" title="Frequently asked questions" />
        <Faq />
      </Section>
    </>
  );
}
