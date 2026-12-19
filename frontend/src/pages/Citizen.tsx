import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError, type CitizenView } from "../api";
import { CitizenReport } from "../components/Triggers";
import { Button, Chip, ErrorBox, Loading, Mono, PageTitle, Panel, input } from "../components/ui";

const STEPS = [
  { key: "PAYMENT_VERIFICATION", label: "Payment confirmed", who: "KW-IRS · FRSC" },
  { key: "COMPETENCY_CHECK", label: "Driving competency", who: "VIO" },
  { key: "BIOMETRIC_CAPTURE", label: "Biometric capture", who: "FRSC" },
  { key: "PRODUCTION", label: "Licence production", who: "FRSC" },
];

function stepIndex(stage: string): number {
  const i = STEPS.findIndex((s) => stage.toUpperCase().startsWith(s.key));
  return i === -1 ? 0 : i;
}

function Stepper({ stage, blocked }: { stage: string; blocked: boolean }) {
  const current = stepIndex(stage);
  return (
    <ol className="grid gap-2 sm:grid-cols-4" aria-label="Application progress">
      {STEPS.map((s, i) => {
        const state = i < current ? "done" : i === current ? (blocked ? "blocked" : "current") : "todo";
        const cls = {
          done: "border-ok/60 text-ok",
          current: "border-ion text-ion",
          blocked: "border-warn/70 text-warn",
          todo: "border-line text-steel",
        }[state];
        const label = { done: "Done", current: "In progress", blocked: "Waiting", todo: "Next" }[state];
        return (
          <li key={s.key} className={`border-t-2 pt-2 ${cls}`} aria-current={i === current ? "step" : undefined}>
            <p className="text-[14px] font-medium">{s.label}</p>
            <p className="font-mono text-[11px] text-steel">{s.who} · {label}</p>
          </li>
        );
      })}
    </ol>
  );
}

export default function Citizen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState(id ?? "DRV-DEMO-001");
  const [view, setView] = useState<CitizenView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    api<CitizenView>(`/api/citizen/applications/${encodeURIComponent(id)}`)
      .then(setView)
      .catch((e) => { setView(null); setError(e); })
      .finally(() => setLoading(false));
  }, [id]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = query.trim().toUpperCase();
    if (clean) navigate(`/track/${encodeURIComponent(clean)}`);
  };

  return (
    <div className="max-w-3xl">
      <PageTitle eyebrow="Citizen tracker" title="Track your licence application" />
      <form onSubmit={submit} data-guide="track-search" className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[14rem]">
          <span className="eyebrow">Application ID</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="DRV-DEMO-001" autoComplete="off"
                 className={input + " font-mono"} />
        </label>
        <Button type="submit">Check status</Button>
      </form>
      <p className="mt-2 text-[13px] text-steel">Demo IDs DRV-DEMO-001 to DRV-DEMO-008. Synthetic records only.</p>

      <div className="mt-6">
        {loading && <Loading label="Checking" />}
        {error instanceof ApiError && error.status === 404 ? (
          <p className="border border-dashed border-steel px-4 py-3 text-steel rounded-md">We could not find that application.</p>
        ) : error ? <ErrorBox error={error} /> : null}
        {view && !loading && (
          <Panel title={<span>Application <Mono className="normal-case tracking-normal">{view.application_id}</Mono></span>}>
            <Stepper stage={view.stage} blocked={Boolean(view.blocking_step)} />
            <p className="mt-6 text-lg text-text">{view.message}</p>
            <dl className="mt-6 grid gap-4 sm:grid-cols-3">
              <div><dt className="eyebrow">Current stage</dt><dd className="mt-1 text-text">{view.stage}</dd></div>
              <div><dt className="eyebrow">Waiting on</dt><dd className="mt-1 text-text">{view.blocking_step ?? "Nobody: no blocker"}</dd></div>
              <div>
                <dt className="eyebrow">Case</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-2">
                  {view.case ? <><Mono>{view.case.id}</Mono><Chip value={view.case.status} /></> : <span className="text-steel">No case</span>}
                </dd>
              </div>
            </dl>
            <div className="mt-6"><CitizenReport applicationId={view.application_id} /></div>
            <p className="mt-6 text-[12px] text-steel">
              Bridger does not issue licences or take payments. Statutory decisions stay with the licensing authorities.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
