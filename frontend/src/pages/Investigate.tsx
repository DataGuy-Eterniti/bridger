import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api, post, type AuditEvent, type InvEvent, type Investigation } from "../api";
import { TriggerChip } from "../components/Triggers";
import { emitGuide } from "../guide/guideState";
import {
  AGENCY_LABEL, BrowserFrame, Button, Chip, ErrorBox, Field, Loading, ModeBadge, Mono, PageTitle, Panel, fmtTime,
} from "../components/ui";

const SCENARIOS = [
  { id: "DRV-DEMO-001", hint: "Golden path: paid at KW-IRS, still pending at FRSC" },
  { id: "DRV-DEMO-002", hint: "All records consistent" },
  { id: "DRV-DEMO-003", hint: "VIO competency endorsement missing" },
  { id: "DRV-DEMO-004", hint: "Payment reference reused by two applications" },
  { id: "DRV-DEMO-005", hint: "Amount conflict: KW-IRS 13,500 vs FRSC 15,000" },
  { id: "DRV-DEMO-006", hint: "Injection test: agency notes try to give orders" },
  { id: "DRV-DEMO-007", hint: "Transient FRSC outage: retries, then recovers" },
  { id: "DRV-DEMO-008", hint: "Persistent FRSC outage: technical exception" },
  { id: "DRV-DEMO-010", hint: "Licence renewal: fee paid, FRSC renewal still pending" },
];

const TOOL_AGENCY: Record<string, string> = {
  get_licence_application: "FRSC",
  get_regulatory_record: "FRSC",
  get_revenue_record: "KW-IRS",
  verify_payment_reference: "KW-IRS",
  get_inspection_status: "VIO",
  compare_identifiers: "KW-IRS · FRSC",
  get_workflow_status: "ALL",
  apply_authorised_sandbox_reconciliation: "FRSC",
  reverify_records: "ALL",
  create_resolution_case: "Bridger",
  route_case_to_agency: "Bridger",
  request_authorisation: "Officer",
  generate_report: "Bridger",
};

function agencyOf(e: InvEvent): string {
  if (e.tool === "retry_sync_request") {
    const fromArgs = (e.args?.agency as string | undefined) ?? e.summary?.match(/\b(FRSC|KWIRS|VIO)\b/)?.[1];
    return fromArgs ? AGENCY_LABEL[fromArgs] ?? fromArgs : "–";
  }
  return e.tool ? TOOL_AGENCY[e.tool] ?? "–" : e.type === "MODEL_TURN" ? "Model" : "Bridger";
}

const ACTIVE = new Set(["RUNNING", "WAITING_RETRY"]);

function TimelineRow({ e }: { e: InvEvent }) {
  const isPolicy = e.tool === "apply_authorised_sandbox_reconciliation" && e.type === "TOOL_RESULT";
  const allowed = isPolicy && (e.outcome === "APPLIED" || e.outcome === "WRITE_FAILED");
  const attempt = e.summary?.match(/retry (\d+\/\d+)/i)?.[1];
  const reasons = isPolicy && !allowed ? e.summary?.split(": ").slice(1).join(": ") : null;
  const border = isPolicy ? (allowed ? "border-ok/70" : "border-err/70") : e.type === "TOOL_CALL" ? "border-transparent" : "border-line";
  return (
    <li data-guide={allowed ? "policy-allow" : undefined} className={`grid grid-cols-[2.5rem_1fr] gap-3 border-l-2 py-2 pl-3 sm:grid-cols-[3rem_8rem_1fr] ${border} ${isPolicy ? "bg-carbon" : ""}`}>
      <Mono className="text-steel">#{String(e.seq).padStart(2, "0")}</Mono>
      <div className="hidden sm:block">
        <Mono className={e.type === "MODEL_TURN" ? "text-ion" : "text-steel"}>{e.type.replace("_", " ")}</Mono>
      </div>
      <div className="min-w-0 col-start-2 sm:col-start-3">
        <div className="flex flex-wrap items-center gap-2">
          {isPolicy && <span className={`font-mono text-[11px] font-medium ${allowed ? "text-ok" : "text-err"}`}>POLICY {allowed ? "ALLOW" : "DENY"}</span>}
          {e.tool && <Mono className="text-text">{e.tool}</Mono>}
          {e.type === "MODEL_TURN" && <Mono className="text-text">{e.model}</Mono>}
          <span className="text-[12px] text-steel">{agencyOf(e)}</span>
          {e.type !== "TOOL_CALL" && <Chip value={e.outcome} />}
          {attempt && <Chip value="RETRYING" label={`ATTEMPT ${attempt}`} />}
          {e.latency_ms != null && <Mono className="text-[12px] text-steel">{e.latency_ms} ms</Mono>}
          {e.type === "MODEL_TURN" && e.prompt_tokens != null && (
            <Mono className="text-[12px] text-steel">{e.prompt_tokens}/{e.completion_tokens} tok</Mono>
          )}
        </div>
        <p className={`mt-0.5 break-words text-[14px] ${e.type === "TOOL_CALL" ? "font-mono text-[12px] text-steel" : "text-text"}`}>{e.summary}</p>
        {reasons && <p className="mt-1 font-mono text-[12px] text-err">Reasons: {reasons}</p>}
      </div>
    </li>
  );
}

function VerdictCard({ inv }: { inv: Investigation }) {
  const v = inv.verdict;
  if (!v) return <Panel title="Verdict"><p className="text-steel">No verdict recorded ({inv.status}).</p></Panel>;
  return (
    <Panel title="Verdict" action={<span data-guide="verdict-status"><Chip value={v.status} /></span>}>
      <dl className="grid gap-4 sm:grid-cols-2">
        <Field label="Blocking agency">{AGENCY_LABEL[v.blocking_agency] ?? v.blocking_agency}</Field>
        <Field label="Case">
          {v.case_id ? <Link to={`/cases/${v.case_id}`} className="text-ion hover:underline"><Mono>{v.case_id}</Mono></Link> : <span className="text-steel">None</span>}
        </Field>
        <div className="sm:col-span-2"><Field label="Recommended action">{v.recommended_action}</Field></div>
        <div className="sm:col-span-2"><Field label="Summary"><span className="text-steel">{v.summary}</span></Field></div>
        <Field label="Deterministic check">
          <span className="flex flex-wrap items-center gap-2">
            <Chip value={v.agrees_with_deterministic_check ? "CONFIRMED" : "CONFLICT"}
                  label={v.agrees_with_deterministic_check ? "AGREES WITH DETERMINISTIC CHECK" : "DIFFERS FROM DETERMINISTIC CHECK"} />
            {v.deterministic_check && <Mono className="text-steel">{v.deterministic_check.status} / {v.deterministic_check.blocking_agency}</Mono>}
          </span>
        </Field>
        <Field label="Cost">
          <Mono>{(inv.prompt_tokens + inv.completion_tokens).toLocaleString()} tokens · {inv.duration_ms != null ? `${(inv.duration_ms / 1000).toFixed(1)} s` : "–"} · {inv.model_turns} turns · {inv.tool_calls} tool calls</Mono>
        </Field>
        {v.record_state && <Field label="Record state"><Chip value={v.record_state} /></Field>}
      </dl>
    </Panel>
  );
}

function PolicyPanel({ invId, refreshKey }: { invId: string; refreshKey: number }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  useEffect(() => {
    api<{ audit_events: AuditEvent[] }>(`/api/audit?investigation_id=${encodeURIComponent(invId)}&action=POLICY_DECISION`)
      .then((b) => setEvents(b.audit_events))
      .catch(() => setEvents([]));
  }, [invId, refreshKey]);
  if (!events || events.length === 0) return null;
  return (
    <Panel title="Policy decisions">
      <ul className="space-y-3">
        {events.map((a) => (
          <li key={a.id} className={`border-l-2 pl-3 ${a.outcome === "ALLOW" ? "border-ok" : "border-err"}`}>
            <div className="flex flex-wrap items-center gap-2"><Chip value={a.outcome} /><Mono className="text-steel">{a.resource} · {a.actor} · {fmtTime(a.created_at)}</Mono></div>
            {a.policy_reasons && a.policy_reasons.length > 0 && <p className="mt-1 font-mono text-[12px] text-err">Failed checks: {a.policy_reasons.join(", ")}</p>}
            <p className="mt-1 text-[13px] text-steel">{a.detail}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Launcher() {
  const navigate = useNavigate();
  const [params] = useSearchParams(); // /investigate?app=DRV-DEMO-005 (from the Scenarios page "Run it live")
  const [app, setApp] = useState(() => SCENARIOS.find((s) => s.id === params.get("app"))?.id ?? "DRV-DEMO-001");
  const [mode, setMode] = useState<"llm" | "deterministic">("llm");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ id: string }>("/api/investigations", { application_id: app, mode });
      emitGuide({ kind: "run-started", app, id: r.id });
      navigate(`/investigate/${r.id}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  return (
    <Panel title="New investigation">
      <fieldset>
        <legend className="eyebrow mb-3">Synthetic application</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {SCENARIOS.map((s) => (
            <label key={s.id} data-guide={`app-${s.id}`}
                   className={`flex cursor-pointer gap-3 border p-3 rounded-md ${app === s.id ? "border-ion bg-ion/5" : "border-grid hover:border-line"}`}>
              <input type="radio" name="application" value={s.id} checked={app === s.id} onChange={() => setApp(s.id)}
                     className="mt-1 accent-ion" />
              <span>
                <Mono className="text-text">{s.id}</Mono>
                <span className="block text-[13px] text-steel">{s.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div role="group" aria-label="Mode" className="flex overflow-hidden border border-line rounded-lg">
          {([["llm", "AI agent"], ["deterministic", "Deterministic"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}
                    className={`px-4 py-2 text-[14px] font-medium ${mode === value ? "bg-ionfill text-onion" : "bg-surface text-steel hover:text-text"}`}>
              {label}
            </button>
          ))}
        </div>
        <Button onClick={start} disabled={busy} guide="start-investigation">{busy ? "Starting…" : "Start investigation"}</Button>
      </div>
      {mode === "deterministic" && (
        <p className="mt-3 text-[13px] text-steel">Deterministic mode runs the same tools in a fixed order. It is labelled DETERMINISTIC FALLBACK — not AI inference.</p>
      )}
      {error ? <div className="mt-4"><ErrorBox error={error} /></div> : null}
    </Panel>
  );
}

function Run({ id }: { id: string }) {
  const [inv, setInv] = useState<Investigation | null>(null);
  const [events, setEvents] = useState<InvEvent[]>([]);
  const [error, setError] = useState<unknown>(null);
  const last = useRef(0);
  const listEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stopped = false;
    last.current = 0;
    setEvents([]);
    setInv(null);
    const tick = async () => {
      try {
        const [ev, current] = await Promise.all([
          api<{ events: InvEvent[] }>(`/api/investigations/${encodeURIComponent(id)}/events?after=${last.current}`),
          api<Investigation>(`/api/investigations/${encodeURIComponent(id)}`),
        ]);
        if (stopped) return;
        if (ev.events.length) {
          last.current = ev.events[ev.events.length - 1].seq;
          setEvents((prev) => [...prev, ...ev.events.filter((e) => !prev.some((p) => p.seq === e.seq))]);
        }
        setInv(current);
        setError(null);
        if (!ACTIVE.has(current.status)) {
          emitGuide({ kind: "run-ended", app: current.application_id, id: current.id, status: current.verdict?.status ?? null, caseId: current.verdict?.case_id ?? null });
          // one last fetch so no trailing events are missed
          const tail = await api<{ events: InvEvent[] }>(`/api/investigations/${encodeURIComponent(id)}/events?after=${last.current}`);
          if (!stopped && tail.events.length) setEvents((prev) => [...prev, ...tail.events.filter((e) => !prev.some((p) => p.seq === e.seq))]);
          return;
        }
      } catch (e) {
        if (stopped) return;
        setError(e);
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return; // session gone: stop polling
        setTimeout(tick, 3000); // back off on other errors
        return;
      }
      if (!stopped) setTimeout(tick, 700);
    };
    void tick();
    return () => {
      stopped = true;
    };
  }, [id]);

  useEffect(() => {
    listEnd.current?.scrollIntoView({ block: "nearest" });
  }, [events.length]);

  const active = inv ? ACTIVE.has(inv.status) : true;
  return (
    <div className="space-y-6">
     <div data-guide="timeline">
      <BrowserFrame url={`bridger · investigate · ${id}${inv ? ` · ${inv.application_id}` : ""}`}
                    right={inv && <Chip value={inv.status} />}>
       <div className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-grid pb-3">
          <span className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-[12px] uppercase tracking-[0.08em] text-text">Live timeline</h2>
            {inv && <TriggerChip trigger={inv.trigger} actor={inv.trigger_actor} />}
          </span>
          {inv && <ModeBadge mode={inv.mode} model={inv.model} continuation={inv.continuation_label} />}
        </div>
        {inv?.fallback_reason && inv.mode !== "LLM" && (
          <p className="mb-3 font-mono text-[12px] text-steel">Fallback reason: {inv.fallback_reason}</p>
        )}
        {error ? <ErrorBox error={error} /> : null}
        {!inv && !error && <Loading label="Starting" />}
        <ol aria-live="polite" className="space-y-1">
          {events.map((e) => <TimelineRow key={e.seq} e={e} />)}
        </ol>
        {inv?.status === "WAITING_RETRY" && (
          <p className="mt-3 border border-dashed border-warn/60 px-3 py-2 text-[13px] text-warn rounded-sm">
            Waiting for the recovery worker: an agency was unavailable, an automatic retry is queued (backoff 2 / 4 / 8 s, max 3).
          </p>
        )}
        {active && inv && <p className="mt-3"><Loading label="Working" /></p>}
        <div ref={listEnd} />
       </div>
      </BrowserFrame>
     </div>
      {inv && !active && <VerdictCard inv={inv} />}
      {inv && <PolicyPanel invId={inv.id} refreshKey={events.length} />}
    </div>
  );
}

export default function Investigate() {
  const { id } = useParams();
  return (
    <div className="space-y-6">
      <PageTitle eyebrow="Investigation" title={id ? "Agent run" : "Start an investigation"}>
        {id && <Link to="/investigate" data-guide="new-investigation" className="font-mono text-[12px] text-ion hover:underline">New investigation →</Link>}
      </PageTitle>
      {id ? <Run id={id} /> : <Launcher />}
    </div>
  );
}
