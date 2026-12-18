import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, post, type AgencyHealth, type Case, type Metrics } from "../api";
import {
  AGENCY_LABEL, Button, Chip, Empty, ErrorBox, Kicker, Loading, Mono, Panel, Stat, StatGrid, TableBox, fmtTime, td, th,
} from "../components/ui";
import GridNet from "../components/GridNet";
import { TriggerChip } from "../components/Triggers";
import { useApi } from "../hooks";

const AGENCY_ROLE: Record<string, string> = {
  KWIRS: "State revenue · payments",
  VIO: "Vehicle inspection · competency",
  FRSC: "Federal licensing · applications",
};

function ResetDemo({ onDone }: { onDone: () => void }) {
  const [stage, setStage] = useState<"idle" | "confirm" | "busy">("idle");
  const [message, setMessage] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);

  const reset = async () => {
    setStage("busy");
    setMessage(null);
    try {
      await post("/api/demo/reset");
      setMessage({ tone: "ok", text: "Demo reset: sandbox reseeded, Bridger cases and audit cleared. LLM usage counter kept." });
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setMessage({ tone: "warn", text: `Reset is limited to once every 10 seconds. Try again in ${e.retryAfter ?? 10} s.` });
      } else {
        setMessage({ tone: "err", text: e instanceof Error ? e.message : "Reset failed." });
      }
    } finally {
      setStage("idle");
    }
  };

  return (
    <div className="flex flex-col items-end gap-2">
      {stage === "confirm" ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" onClick={reset}>Confirm reset</Button>
          <Button variant="ghost" onClick={() => setStage("idle")}>Cancel</Button>
        </div>
      ) : (
        <Button variant="ghost" onClick={() => setStage("confirm")} disabled={stage === "busy"}>
          {stage === "busy" ? "Resetting…" : "Reset demo"}
        </Button>
      )}
      {message && (
        <p role="status" className={`max-w-md text-right text-[13px] ${{ ok: "text-ok", warn: "text-warn", err: "text-err" }[message.tone]}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

interface MonitorState {
  enabled: boolean;
  interval_s: number;
  stale_hours: number;
  max_per_scan: number;
  last_scan: null | { at: string; stalled?: number; started: { application_id: string; investigation_id: string }[];
                      skipped: Record<string, string>; error?: string };
}

function MonitorPanel({ triggers, onScan }: { triggers: Record<string, number>; onScan: () => void }) {
  const state = useApi<MonitorState>("/api/monitor", 10000);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await state.reload();
      onScan();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const s = state.data;
  const last = s?.last_scan;
  return (
    <Panel title="Investigation triggers" action={
      s && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow">Auto-monitor</span>
          <button type="button" role="switch" aria-checked={s.enabled} aria-label="Auto-monitor stalled workflows"
                  disabled={busy} onClick={() => act(() => post("/api/monitor", { enabled: !s.enabled }))}
                  className={`relative h-6 w-11 rounded-full border transition-colors ${s.enabled ? "border-ionfill bg-ionfill" : "border-line bg-carbon"}`}>
            <span className={`absolute top-0.5 size-[18px] rounded-full bg-surface shadow transition-all ${s.enabled ? "left-[22px]" : "left-0.5"}`} />
          </button>
          <span className="font-mono text-[12px] text-steel">{s.enabled ? "ON" : "OFF"}</span>
          <Button variant="ghost" disabled={busy} onClick={() => act(() => post("/api/monitor/scan"))}>Scan now</Button>
        </div>
      )
    }>
      {err ? <div className="mb-3"><ErrorBox error={err} /></div> : null}
      <div className="flex flex-wrap gap-2">
        {["OPS_MANUAL", "VIO_ROADSIDE", "CITIZEN_REPORT", "MONITOR", "AGENCY_ACTION"].map((t) => (
          <span key={t} className="inline-flex items-center gap-2 rounded-md border border-line px-2 py-1">
            <TriggerChip trigger={t} /><Mono>{triggers[t] ?? 0}</Mono>
          </span>
        ))}
      </div>
      <p className="mt-3 text-[14px] text-steel">
        <span className="text-text">Investigations start when people hit a problem:</span> an Ops officer, a VIO roadside
        check, a citizen report, or the monitor (every {s?.interval_s ?? 60} s when on: FRSC records stalled for more than
        {" "}{s?.stale_hours ?? 24} h, at most {s?.max_per_scan ?? 3} per scan, never one that already has an open case).
      </p>
      {last && (
        <p className="mt-2 font-mono text-[12px] text-steel">
          Last scan {fmtTime(last.at)}: {last.error ? last.error : `${last.stalled ?? 0} stalled, started ${last.started.map((x) => x.application_id).join(", ") || "none"}`}
          {Object.keys(last.skipped ?? {}).length > 0 && ` · skipped ${Object.entries(last.skipped).map(([a, r]) => `${a} (${r})`).join(", ")}`}
        </p>
      )}
    </Panel>
  );
}

export default function Overview() {
  const metrics = useApi<Metrics>("/api/metrics", 5000);
  const health = useApi<{ agencies: AgencyHealth[] }>("/api/agencies/health", 5000);
  const cases = useApi<{ cases: Case[] }>("/api/cases", 5000);
  const m = metrics.data;
  const refresh = () => {
    void metrics.reload();
    void health.reload();
    void cases.reload();
  };

  return (
    <div className="space-y-6">
      <section className="relative -mx-4 -mt-8 flex flex-wrap items-end justify-between gap-6 px-4 pb-2 pt-8 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        <GridNet id="ops-header" faint />
        <div className="relative">
          <Kicker index="OPS">Operations overview</Kicker>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-text sm:text-[44px] sm:leading-[1.05]">Licence workflow coordination</h1>
          <p className="mt-3 max-w-2xl text-[15px] text-steel">
            <span className="text-text">Bridger investigates disagreements between KW-IRS, VIO and FRSC.</span> It resolves the
            routine ones it is authorised to fix, recovers from outages and routes everything else. Every number below is
            counted from the live database.
          </p>
        </div>
        <div className="relative"><ResetDemo onDone={refresh} /></div>
      </section>

      {metrics.error ? <ErrorBox error={metrics.error} onRetry={metrics.reload} /> : null}
      {metrics.loading && !m ? <Loading label="Loading metrics" /> : null}
      {m && (
        <StatGrid className="grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Stat label="Investigations" value={m.investigations_total}
                sub={`${m.investigations_by_mode.LLM ?? 0} AI · ${m.investigations_by_mode.DETERMINISTIC_FALLBACK ?? 0} deterministic`} />
          <Stat label="Auto-resolved" value={m.autonomous_resolutions} sub={`policy ALLOW ${m.policy_allow} · DENY ${m.policy_deny}`} />
          <Stat label="Open cases" value={m.cases_open} sub={`${m.pending_authorisations} awaiting officer`} />
          <Stat label="Escalated" value={m.cases_escalated} sub={`${m.cases_resolved} resolved in total`} />
          <Stat label="LLM runs" value={<>{m.llm_investigations_used}<span className="text-steel text-2xl"> / {m.llm_investigations_cap}</span></>}
                sub="public-demo cap" />
          <Stat label="Tokens (all time)" value={m.llm_tokens_all_time.toLocaleString()}
                sub={m.llm_cost_usd_all_time != null ? `$${m.llm_cost_usd_all_time.toFixed(4)} · budget ${m.token_budget.toLocaleString()}` : `budget ${m.token_budget.toLocaleString()}`} />
        </StatGrid>
      )}

      <MonitorPanel triggers={m?.investigations_by_trigger ?? {}} onScan={refresh} />

      <Panel title="Agency connectors" action={<span className="eyebrow">simulated sandboxes · reached over HTTP</span>}>
        {health.error ? <ErrorBox error={health.error} onRetry={health.reload} /> : null}
        {health.loading && !health.data ? <Loading label="Probing agencies" /> : null}
        {health.data && (
          <ul className="cells grid-cols-1 border border-grid sm:grid-cols-3">
            {health.data.agencies.map((a) => (
              <li key={a.agency} className={`p-5 ${a.status === "UP" ? "" : "outline outline-1 -outline-offset-1 outline-dashed outline-steel"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-semibold tracking-tight text-text">{AGENCY_LABEL[a.agency]}</span>
                  <Chip value={a.status} />
                </div>
                <p className="mt-1 text-[13px] text-steel">{AGENCY_ROLE[a.agency]}</p>
                <p className="mt-3 font-mono text-[12px] text-steel">
                  {a.latency_ms} ms · {a.pending_retry_jobs} retry job{a.pending_retry_jobs === 1 ? "" : "s"} queued
                  {a.degraded ? " · degraded" : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Recent cases" action={<Link to="/cases" className="font-mono text-[12px] text-ion hover:underline">All cases →</Link>}>
        {cases.error ? <ErrorBox error={cases.error} onRetry={cases.reload} /> : null}
        {cases.loading && !cases.data ? <Loading label="Loading cases" /> : null}
        {cases.data && cases.data.cases.length === 0 && (
          <Empty>No cases yet: start an investigation and Bridger will open, resolve or escalate cases here.</Empty>
        )}
        {cases.data && cases.data.cases.length > 0 && (
          <TableBox>
            <thead>
              <tr><th className={th}>Case</th><th className={th}>Application</th><th className={th}>Category</th>
                <th className={th}>Assigned</th><th className={th}>Status</th><th className={th}>Updated</th></tr>
            </thead>
            <tbody>
              {cases.data.cases.slice(0, 8).map((c) => (
                <tr key={c.id} className="hover:bg-carbon">
                  <td className={td}><Link to={`/cases/${c.id}`} className="text-ion hover:underline"><Mono>{c.id}</Mono></Link></td>
                  <td className={td}><Mono>{c.application_id}</Mono></td>
                  <td className={td}><Mono className="text-steel">{c.category}</Mono></td>
                  <td className={td}>{AGENCY_LABEL[c.assigned_agency] ?? c.assigned_agency}</td>
                  <td className={td}><Chip value={c.status} /></td>
                  <td className={td}><Mono className="text-steel">{fmtTime(c.updated_at ?? c.created_at)}</Mono></td>
                </tr>
              ))}
            </tbody>
          </TableBox>
        )}
      </Panel>
    </div>
  );
}
