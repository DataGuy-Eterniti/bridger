import { useMemo, useState } from "react";
import type { AuditEvent } from "../api";
import { Chip, Empty, ErrorBox, Loading, Mono, PageTitle, TableBox, fmtTime, td, th } from "../components/ui";
import { TriggerChip } from "../components/Triggers";
import { useApi } from "../hooks";

export default function Audit() {
  const { data, error, loading, reload } = useApi<{ audit_events: AuditEvent[] }>("/api/audit?limit=1000", 5000);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [text, setText] = useState("");

  const events = data?.audit_events ?? [];
  const actions = useMemo(() => [...new Set(events.map((e) => e.action))].sort(), [events]);
  const actors = useMemo(() => [...new Set(events.map((e) => e.actor))].sort(), [events]);
  const filtered = events
    .filter((e) => (!action || e.action === action) && (!actor || e.actor === actor))
    .filter((e) => !text || JSON.stringify(e).toLowerCase().includes(text.toLowerCase()))
    .slice()
    .reverse();

  const select = "border border-line bg-carbon px-2 py-1.5 font-mono text-[13px] text-text rounded-sm";
  return (
    <div>
      <PageTitle eyebrow="Append-only" title="Audit trail" />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label><span className="eyebrow block">Action</span>
          <select className={select} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All</option>{actions.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label><span className="eyebrow block">Actor</span>
          <select className={select} value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">All</option>{actors.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label className="min-w-[12rem] flex-1"><span className="eyebrow block">Search</span>
          <input className={`${select} w-full`} value={text} onChange={(e) => setText(e.target.value)} placeholder="DRV-DEMO-001, DENY, case id…" />
        </label>
        <Mono className="text-steel">{filtered.length} of {events.length}</Mono>
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !data ? <Loading label="Loading audit" /> : null}
      {data && filtered.length === 0 && <Empty>No audit events{events.length ? " match these filters" : " yet"}.</Empty>}
      {filtered.length > 0 && (
        <TableBox>
          <thead>
            <tr><th className={th}>#</th><th className={th}>Time</th><th className={th}>Actor</th><th className={th}>Action</th>
              <th className={th}>Resource</th><th className={th}>Outcome</th><th className={th}>Trigger</th><th className={th}>Policy reasons / detail</th></tr>
          </thead>
          <tbody>
            {filtered.map((e) => (
              <tr key={e.id}>
                <td className={td}><Mono className="text-steel">{e.id}</Mono></td>
                <td className={td}><Mono className="text-steel">{fmtTime(e.created_at)}</Mono></td>
                <td className={td}><Mono>{e.actor}</Mono></td>
                <td className={td}><Mono>{e.action}</Mono></td>
                <td className={td}><Mono className="text-steel">{e.resource}</Mono></td>
                <td className={td}><Chip value={e.outcome} /></td>
                <td className={td}><TriggerChip trigger={e.trigger} /></td>
                <td className={`${td} text-[13px]`}>
                  {e.policy_reasons?.length ? <p className="font-mono text-[12px] text-err">{e.policy_reasons.join(", ")}</p> : null}
                  <span className="text-steel">{e.detail}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </TableBox>
      )}
    </div>
  );
}
