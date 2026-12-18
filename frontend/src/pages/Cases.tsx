import { useState } from "react";
import { Link } from "react-router-dom";
import type { Case } from "../api";
import { AGENCY_LABEL, Chip, Empty, ErrorBox, Loading, Mono, PageTitle, TableBox, fmtTime, td, th } from "../components/ui";
import { useApi } from "../hooks";

const STATUSES = ["", "OPEN", "AUTO_RESOLVING", "ESCALATED", "RESOLVED"];

export default function Cases() {
  const [status, setStatus] = useState("");
  const { data, error, loading, reload } = useApi<{ cases: Case[] }>(
    `/api/cases${status ? `?status=${status}` : ""}`, 5000);

  return (
    <div>
      <PageTitle eyebrow="Reconciliation centre" title="Cases">
        <label className="flex items-center gap-2">
          <span className="eyebrow">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}
                  className="border border-line bg-carbon px-2 py-1.5 font-mono text-[13px] text-text rounded-sm">
            {STATUSES.map((s) => <option key={s} value={s}>{s || "All"}</option>)}
          </select>
        </label>
      </PageTitle>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !data ? <Loading label="Loading cases" /> : null}
      {data && data.cases.length === 0 && <Empty>{status ? `No ${status.toLowerCase().replace("_", " ")} cases right now.` : "No cases yet: start an investigation and they will appear here."}</Empty>}
      {data && data.cases.length > 0 && (
        <TableBox>
          <thead>
            <tr>
              <th className={th}>Case</th><th className={th}>Application</th><th className={th}>Category</th>
              <th className={th}>Assigned</th><th className={th}>Status</th><th className={th}>Summary</th>
              <th className={th}>Opened</th>
            </tr>
          </thead>
          <tbody>
            {data.cases.map((c) => (
              <tr key={c.id} className="hover:bg-carbon">
                <td className={td}><Link to={`/cases/${c.id}`} className="text-ion hover:underline"><Mono>{c.id}</Mono></Link></td>
                <td className={td}><Mono>{c.application_id}</Mono></td>
                <td className={td}><Mono className="text-steel">{c.category}</Mono></td>
                <td className={td}>{AGENCY_LABEL[c.assigned_agency] ?? c.assigned_agency}</td>
                <td className={td}><Chip value={c.status} /></td>
                <td className={`${td} max-w-md text-steel`}>{c.summary}</td>
                <td className={td}><Mono className="text-steel">{fmtTime(c.created_at)}</Mono></td>
              </tr>
            ))}
          </tbody>
        </TableBox>
      )}
    </div>
  );
}
