import { useEffect, useRef, useState, type FormEvent } from "react";
import { emitGuide } from "../guide/guideState";
import { ApiError, api, post, type Agency, type Authorisation, type Case, type PortalCase, type PortalEvent, type PortalSummary } from "../api";
import { AGENCY_TITLE } from "../auth";
import {
  AGENCY_LABEL, Button, Chip, Empty, ErrorBox, Loading, Mono, PageTitle, Panel, Stat, StatGrid, TableBox, fmtTime, input, td, th,
} from "../components/ui";
import { RoadsidePanel, TriggerChip } from "../components/Triggers";
import { useApi } from "../hooks";

const INTRO: Record<Exclude<Agency, "BRIDGER_OPS">, string> = {
  KWIRS: "Bridger reads your payment records to confirm licence fees. You see every read it makes, every case routed to KW-IRS, and the decisions waiting for you.",
  VIO: "Bridger checks your competency endorsements before an application moves on. When an endorsement is missing, record it here: Bridger re-verifies immediately.",
  FRSC: "Bridger reconciles your licence records with state revenue. Policy-checked payment syncs on your sandbox records appear here as they happen.",
};

function ActivityFeed() {
  const [events, setEvents] = useState<PortalEvent[]>([]);
  const [error, setError] = useState<unknown>(null);
  const last = useRef(0);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const r = await api<{ events: PortalEvent[] }>(`/api/portal/activity?after=${last.current}`);
        if (stopped) return;
        if (r.events.length) {
          last.current = r.events[r.events.length - 1].id;
          setEvents((prev) => [...r.events.slice().reverse(), ...prev].slice(0, 200));
        }
        setError(null);
        if (!stopped) setTimeout(tick, 1000);
      } catch (e) {
        if (stopped) return;
        setError(e);
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return; // session gone: stop polling
        setTimeout(tick, 5000); // back off on other errors
      }
    };
    void tick();
    return () => {
      stopped = true;
    };
  }, []);

  return (
    <Panel title="Live activity on your system" action={<span className="eyebrow">updates every second</span>}>
      {error ? <ErrorBox error={error} /> : null}
      {events.length === 0 && !error && <Empty>No Bridger activity on your system yet.</Empty>}
      <ol aria-live="polite" className="max-h-[28rem] space-y-1 overflow-y-auto">
        {events.map((e) => (
          <li key={e.id} className={`border-l-2 py-1.5 pl-3 ${e.tool === "apply_authorised_sandbox_reconciliation" ? "border-ok bg-carbon" : "border-line"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Mono className="text-[12px] text-steel">{fmtTime(e.created_at)}</Mono>
              <Mono className="text-text">{e.application_id}</Mono>
              <Mono className="text-steel">{e.tool}</Mono>
              <Chip value={e.outcome} />
              <TriggerChip trigger={e.trigger} />
              {e.latency_ms != null && <Mono className="text-[12px] text-steel">{e.latency_ms} ms</Mono>}
            </div>
            <p className="text-[13px] text-text">{e.summary}</p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function CaseDetailPanel({ caseId, onChanged }: { caseId: string; onChanged: () => void }) {
  const detail = useApi<PortalCase>(`/api/portal/cases/${encodeURIComponent(caseId)}`);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  if (detail.error) return <ErrorBox error={detail.error} />;
  if (!detail.data) return <Loading label="Loading case" />;
  const c = detail.data;
  const own = c.your_system_record;
  const acknowledge = async () => {
    await post(`/api/portal/cases/${encodeURIComponent(c.id)}/acknowledge`, { note });
    setMsg("Acknowledged. Recorded in the audit log.");
    setNote("");
    void detail.reload();
    onChanged();
  };
  return (
    <div className="mt-4 space-y-4 border border-line p-4 rounded-md">
      <div className="flex flex-wrap items-center gap-3"><Mono>{c.id}</Mono><Chip value={c.status} /><Mono className="text-steel">{c.category}</Mono></div>
      <p className="text-text">{c.summary}</p>
      {own && (
        <div>
          <p className="eyebrow">Your system's record · fresh read <Chip value={own.outcome} /></p>
          {own.fields.length === 0 ? <p className="mt-2 text-[13px] text-steel">No record for {c.application_id} on your system.</p> : (
            <dl className="mt-2 grid gap-1 sm:grid-cols-2">
              {own.fields.flatMap((row, i) => Object.entries(row).filter(([k]) => k !== "notes").map(([k, v]) => (
                <div key={`${i}-${k}`} className="grid grid-cols-[minmax(6.5rem,10rem)_minmax(0,1fr)] gap-2 text-[13px]">
                  <dt className="font-mono text-steel [overflow-wrap:anywhere]">{k}</dt><dd className="font-mono text-text">{String(v ?? "–")}</dd>
                </div>
              )))}
            </dl>
          )}
        </div>
      )}
      <div>
        <p className="eyebrow">History</p>
        <ol className="mt-2 space-y-1">
          {(c.history ?? []).map((h, i) => (
            <li key={i} className="text-[13px]"><Mono className="text-steel">{fmtTime(h.at)}</Mono> <Chip value={h.to_status} /> <span className="text-steel">{h.note}</span></li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[12rem] flex-1"><span className="eyebrow">Note (optional)</span>
          <input className={input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <Button variant="ghost" onClick={acknowledge}>Acknowledge</Button>
      </div>
      {msg && <p role="status" className="text-[13px] text-ok">{msg}</p>}
    </div>
  );
}

function Approvals({ onChanged }: { onChanged: () => void }) {
  const { data, error, reload } = useApi<{ approvals: Authorisation[] }>("/api/portal/approvals", 5000);
  const [err, setErr] = useState<unknown>(null);
  const decide = async (id: string, decision: "approve" | "deny") => {
    setErr(null);
    try {
      await post(`/api/portal/approvals/${encodeURIComponent(id)}`, { decision, note: `${decision === "approve" ? "Approved" : "Denied"} in agency portal` });
      void reload();
      onChanged();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Panel title="Approvals for your agency">
      {error || err ? <ErrorBox error={error ?? err} /> : null}
      {data && data.approvals.length === 0 && <Empty>No approval requests on your cases.</Empty>}
      <ul className="space-y-2">
        {data?.approvals.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 border border-line p-3 rounded-sm">
            <div>
              <div className="flex flex-wrap items-center gap-2"><Mono>{a.id}</Mono><Chip value={a.status} /><Mono className="text-steel">{a.action}</Mono></div>
              <p className="mt-1 text-[13px] text-steel">{a.application_id} · {a.reason}</p>
              {a.decided_by && <p className="font-mono text-[12px] text-steel">{a.decided_by}</p>}
            </div>
            {a.status === "PENDING" && (
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => decide(a.id, "approve")}>Approve</Button>
                <Button variant="danger" onClick={() => decide(a.id, "deny")}>Deny</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

interface EndorsementResult {
  application_id: string;
  inspection: { inspection_id: string; certificate_ref: string; status: string };
  reverification: { investigation_id: string; cases_resolved: string[]; verdict: { status: string; summary: string } };
}

function EndorsementForm({ preset, onDone }: { preset: string; onDone: () => void }) {
  const [app, setApp] = useState(preset);
  const [cert, setCert] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<EndorsementResult | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (preset) {
      setApp(preset);
      setCert(`VIO-CERT-${(preset.split("-").pop() ?? "0").padStart(4, "0")}`);
    }
  }, [preset]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await post<EndorsementResult>("/api/portal/vio/endorsements", { application_id: app.trim(), certificate_ref: cert.trim().toUpperCase(), note });
      setResult(r);
      emitGuide({ kind: "endorsement-saved", app: r.application_id });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const field = input + " font-mono";
  return (
    <div data-guide="endorsement-form">
    <Panel title="Record competency endorsement" action={<span className="eyebrow">writes to the VIO sandbox</span>}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
        <label><span className="eyebrow">Application ID</span><input className={field} value={app} onChange={(e) => setApp(e.target.value)} placeholder="DRV-DEMO-003" required /></label>
        <label><span className="eyebrow">Certificate ref</span><input className={field} value={cert} onChange={(e) => setCert(e.target.value)} placeholder="VIO-CERT-0003" required /></label>
        <label><span className="eyebrow">Note</span><input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Road test passed" /></label>
        <div className="sm:col-span-3 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !app || !cert}>{busy ? "Recording…" : "Record PASSED endorsement"}</Button>
          <span className="text-[12px] text-steel">Recorded as your officer action in the audit log. Bridger then re-verifies the application.</span>
        </div>
      </form>
      {error ? <div className="mt-3"><ErrorBox error={error} /></div> : null}
      {result && (
        <div role="status" className="mt-4 border border-ok/60 p-3 rounded-sm">
          <p className="text-ok">Endorsement {result.inspection.inspection_id} ({result.inspection.certificate_ref}) recorded for {result.application_id}.</p>
          <p className="mt-1 text-[13px] text-text">
            Bridger re-verification: <Chip value={result.reverification.verdict.status} />{" "}
            {result.reverification.cases_resolved.length > 0
              ? <>case <Mono>{result.reverification.cases_resolved.join(", ")}</Mono> resolved automatically.</>
              : "no case needed closing."}
          </p>
        </div>
      )}
    </Panel>
    </div>
  );
}

export default function Portal({ agency }: { agency: Exclude<Agency, "BRIDGER_OPS"> }) {
  const summary = useApi<PortalSummary>("/api/portal/summary", 3000);
  const cases = useApi<{ cases: Case[] }>("/api/portal/cases", 3000);
  const [selected, setSelected] = useState<string | null>(null);
  const refresh = () => {
    void summary.reload();
    void cases.reload();
  };
  const s = summary.data;
  const missing = cases.data?.cases.find((c) => c.category === "MISSING_ENDORSEMENT" && c.status !== "RESOLVED");

  return (
    <div className="space-y-6">
      <PageTitle eyebrow={`${AGENCY_LABEL[agency]} · agency workspace`} title={AGENCY_TITLE[agency]} />
      <p className="-mt-3 max-w-3xl text-[15px] text-steel"><span className="text-text">Bridger automates the workflow; you see and act on your part.</span> {INTRO[agency]}</p>

      {summary.error ? <ErrorBox error={summary.error} onRetry={summary.reload} /> : null}
      {!s && !summary.error && <Loading label="Loading summary" />}
      {s && (
        <StatGrid className="grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Stat label="Open cases" value={s.cases.open} />
          <Stat label="Escalated to you" value={s.cases.escalated} />
          <Stat label="Resolved" value={s.cases.resolved} />
          <Stat label="Approvals waiting" value={s.approvals_waiting} />
          <Stat label="Bridger actions today" value={s.automation_today.bridger_actions_on_your_system}
                sub={`${s.automation_today.policy_guarded_writes} writes · ${s.automation_today.automatic_retries} retries`} />
          <div className="p-5">
            <p className="label">Your sandbox</p>
            <p className="mt-4"><Chip value={s.sandbox_health.status} /></p>
            <p className="mt-2 font-mono text-[12px] text-steel">{s.sandbox_health.latency_ms} ms</p>
          </div>
        </StatGrid>
      )}

      {agency === "VIO" && <RoadsidePanel onDone={refresh} />}
      {agency === "VIO" && <EndorsementForm preset={missing?.application_id ?? ""} onDone={refresh} />}

      <div className="grid gap-6 2xl:grid-cols-2">
        <Panel title={`Cases assigned to ${AGENCY_LABEL[agency]}`}>
          {cases.error ? <ErrorBox error={cases.error} /> : null}
          {cases.data && cases.data.cases.length === 0 && <Empty>No cases assigned to your agency.</Empty>}
          {cases.data && cases.data.cases.length > 0 && (
            <TableBox>
              <thead><tr><th className={th}>Case</th><th className={th}>Application</th><th className={th}>Category</th><th className={th}>Status</th></tr></thead>
              <tbody>
                {cases.data.cases.map((c) => (
                  <tr key={c.id} className={selected === c.id ? "bg-carbon" : "hover:bg-carbon"}>
                    <td className={td}>
                      <button type="button" className="text-ion hover:underline" onClick={() => setSelected(selected === c.id ? null : c.id)} aria-expanded={selected === c.id}>
                        <Mono>{c.id}</Mono>
                      </button>
                    </td>
                    <td className={td}><Mono>{c.application_id}</Mono></td>
                    <td className={td}><Mono className="text-steel">{c.category}</Mono></td>
                    <td className={td}><Chip value={c.status} /></td>
                  </tr>
                ))}
              </tbody>
            </TableBox>
          )}
          {selected && <CaseDetailPanel key={selected} caseId={selected} onChanged={refresh} />}
        </Panel>
        <ActivityFeed />
      </div>

      <Approvals onChanged={refresh} />
    </div>
  );
}
