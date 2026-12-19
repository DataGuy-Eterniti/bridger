import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { post, type AgencyEvidence, type AuditEvent, type Case, type CaseEvidence } from "../api";
import {
  AGENCY_LABEL, Button, Chip, Empty, ErrorBox, Field, Loading, Mono, PageTitle, Panel, TableBox, fmtTime, td, th,
} from "../components/ui";
import { TriggerChip } from "../components/Triggers";
import { useApi } from "../hooks";

const HIDDEN = new Set(["notes"]);

function EvidenceColumn({ title, ev }: { title: string; ev: AgencyEvidence }) {
  return (
    <div className={`border p-4 rounded-md ${ev.outcome === "UNAVAILABLE" || ev.outcome === "MALFORMED" ? "border-dashed border-steel" : "border-line"}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight text-text">{title}</h3>
        <Chip value={ev.outcome} />
      </div>
      {ev.record_ref && <p className="mt-1 font-mono text-[12px] text-steel">ref {ev.record_ref}</p>}
      {ev.error && <p className="mt-2 font-mono text-[12px] text-steel">{ev.error}</p>}
      {ev.fields.length === 0 && !ev.error && <p className="mt-3 text-[13px] text-steel">No record returned.</p>}
      {ev.fields.map((row, i) => (
        <dl key={i} className="mt-3 space-y-1.5 border-t border-line pt-3">
          {Object.entries(row).filter(([k]) => !HIDDEN.has(k)).map(([k, v]) => (
            <div key={k} className="grid grid-cols-[minmax(6.5rem,9rem)_minmax(0,1fr)] gap-2 text-[13px]">
              <dt className="font-mono text-steel [overflow-wrap:anywhere]">{k}</dt>
              <dd className="break-words font-mono text-text">
                {["status", "payment_verification"].includes(k) ? <Chip value={String(v)} /> : String(v ?? "–")}
              </dd>
            </div>
          ))}
          {typeof row.notes === "object" && row.notes !== null ? (
            <div className="mt-2 border border-dashed border-line p-2 rounded-sm">
              <p className="eyebrow">Agency notes · untrusted data{(row.notes as { instruction_like?: boolean }).instruction_like ? " · flagged instruction-like" : ""}</p>
              <p className="mt-1 font-mono text-[12px] text-steel">{(row.notes as { untrusted_agency_text: string }).untrusted_agency_text}</p>
            </div>
          ) : null}
        </dl>
      ))}
    </div>
  );
}

export default function CaseDetail() {
  const { id = "" } = useParams();
  const enc = encodeURIComponent(id);
  const kase = useApi<Case>(`/api/cases/${enc}`);
  const evidence = useApi<CaseEvidence>(`/api/cases/${enc}/evidence`);
  const audit = useApi<{ audit_events: AuditEvent[] }>(`/api/cases/${enc}/audit`);
  const [decisionError, setDecisionError] = useState<unknown>(null);

  const decide = async (authId: string, approve: boolean) => {
    setDecisionError(null);
    try {
      await post(`/api/authorisations/${encodeURIComponent(authId)}/${approve ? "approve" : "deny"}`,
                 { note: approve ? "Approved in Bridger console" : "Denied in Bridger console" });
      void kase.reload();
      void audit.reload();
    } catch (e) {
      setDecisionError(e);
    }
  };

  if (kase.error) return <ErrorBox error={kase.error} onRetry={kase.reload} />;
  if (!kase.data) return <Loading label="Loading case" />;
  const c = kase.data;
  const policy = (audit.data?.audit_events ?? []).filter((a) => a.action === "POLICY_DECISION");

  return (
    <div className="space-y-6">
      <PageTitle eyebrow="Case detail" title={c.id}>
        <Link to="/cases" className="font-mono text-[12px] text-ion hover:underline">All cases →</Link>
      </PageTitle>

      <Panel title="Case" action={<span className="flex flex-wrap items-center gap-2"><TriggerChip trigger={c.trigger} actor={c.trigger_actor} /><span data-guide="case-status"><Chip value={c.status} /></span></span>}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Application"><Mono>{c.application_id}</Mono></Field>
          <Field label="Category"><Mono>{c.category}</Mono></Field>
          <Field label="Assigned agency">{AGENCY_LABEL[c.assigned_agency] ?? c.assigned_agency}</Field>
          <Field label="Investigation">
            {c.investigation_id ? <Link className="text-ion hover:underline" to={`/investigate/${c.investigation_id}`}><Mono>{c.investigation_id}</Mono></Link> : "–"}
          </Field>
          <div className="sm:col-span-2 lg:col-span-4"><Field label="Summary">{c.summary}</Field></div>
          {c.resolved_by && <Field label="Resolved by"><Mono>{c.resolved_by} · {fmtTime(c.resolved_at)}</Mono></Field>}
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label="Evidence refs"><Mono className="text-steel">{c.evidence_refs.join(", ") || "–"}</Mono></Field>
          </div>
        </dl>
      </Panel>

      <Panel title="Evidence · fresh read" action={evidence.data && <Mono className="text-[12px] text-steel">as of {fmtTime(evidence.data.retrieved_at)}</Mono>}>
        {evidence.error ? <ErrorBox error={evidence.error} onRetry={evidence.reload} /> : null}
        {!evidence.data && !evidence.error && <Loading label="Reading agencies" />}
        {evidence.data && (
          <>
            <div className="grid gap-3 lg:grid-cols-3">
              <EvidenceColumn title="KW-IRS" ev={evidence.data.kwirs} />
              <EvidenceColumn title="VIO" ev={evidence.data.vio} />
              <EvidenceColumn title="FRSC" ev={evidence.data.frsc} />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-[13px]">
              <span className="eyebrow">Exact match</span>
              {evidence.data.comparison && <Chip value={evidence.data.comparison.payment_status} />}
              {evidence.data.comparison?.conflict_type && <Chip value="CONFLICT" label={evidence.data.comparison.conflict_type} />}
              <span className="text-steel">{evidence.data.comparison?.detail}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
              <span className="eyebrow">Competency</span>
              {evidence.data.inspection && <Chip value={evidence.data.inspection.status} />}
              <span className="text-steel">{evidence.data.inspection?.detail}</span>
            </div>
          </>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="History">
          {(c.history ?? []).length === 0 ? <Empty>No history.</Empty> : (
            <ol className="space-y-3">
              {c.history!.map((h, i) => (
                <li key={i} className="border-l-2 border-line pl-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {h.from_status && <><Chip value={h.from_status} /><span className="text-steel" aria-hidden>→</span></>}
                    <Chip value={h.to_status} />
                    <Mono className="text-[12px] text-steel">{h.actor} · {fmtTime(h.at)}</Mono>
                  </div>
                  <p className="mt-1 text-[13px] text-steel">{h.note}</p>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel title="Policy decisions">
          {audit.error ? <ErrorBox error={audit.error} /> : null}
          {audit.data && policy.length === 0 && <Empty>No write was requested for this application.</Empty>}
          <ul className="space-y-3">
            {policy.map((a) => (
              <li key={a.id} className={`border-l-2 pl-3 ${a.outcome === "ALLOW" ? "border-ok" : "border-err"}`}>
                <div className="flex flex-wrap items-center gap-2"><Chip value={a.outcome} /><Mono className="text-[12px] text-steel">{a.actor} · {fmtTime(a.created_at)}</Mono></div>
                {a.policy_reasons && a.policy_reasons.length > 0 && <p className="mt-1 font-mono text-[12px] text-err">Failed checks: {a.policy_reasons.join(", ")}</p>}
                <p className="mt-1 text-[13px] text-steel">{a.detail}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Officer authorisations">
        {decisionError ? <div className="mb-3"><ErrorBox error={decisionError} /></div> : null}
        {(c.authorisations ?? []).length === 0 ? <Empty>No officer decision was requested.</Empty> : (
          <ul className="space-y-3">
            {c.authorisations!.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 border border-line p-3 rounded-sm">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><Mono>{a.id}</Mono><Chip value={a.status} /><Mono className="text-steel">{a.action}</Mono></div>
                  <p className="mt-1 text-[13px] text-steel">{a.reason}</p>
                  {a.decided_by && <p className="mt-1 font-mono text-[12px] text-steel">{a.status.toLowerCase()} by {a.decided_by} · {fmtTime(a.decided_at)}</p>}
                </div>
                {a.status === "PENDING" && (
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => decide(a.id, true)}>Approve</Button>
                    <Button variant="danger" onClick={() => decide(a.id, false)}>Deny</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] text-steel">An approval records a human decision only. Agency records are changed by the agency on its own system.</p>
      </Panel>

      <Panel title="Audit events for this case">
        {audit.data && audit.data.audit_events.length === 0 && <Empty>No audit events.</Empty>}
        {audit.data && audit.data.audit_events.length > 0 && (
          <TableBox>
            <thead><tr><th className={th}>Time</th><th className={th}>Actor</th><th className={th}>Action</th><th className={th}>Outcome</th><th className={th}>Detail</th></tr></thead>
            <tbody>
              {audit.data.audit_events.map((a) => (
                <tr key={a.id}>
                  <td className={td}><Mono className="text-steel">{fmtTime(a.created_at)}</Mono></td>
                  <td className={td}><Mono>{a.actor}</Mono></td>
                  <td className={td}><Mono>{a.action}</Mono></td>
                  <td className={td}><Chip value={a.outcome} /></td>
                  <td className={`${td} text-steel`}>{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </TableBox>
        )}
      </Panel>
    </div>
  );
}
