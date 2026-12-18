import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, post } from "../api";
import { Button, Chip, ErrorBox, Loading, Mono, Panel, input } from "./ui";

// ------------------------------------------------------------------ trigger chip

export const TRIGGER_LABEL: Record<string, string> = {
  OPS_MANUAL: "Ops manual",
  VIO_ROADSIDE: "VIO roadside",
  CITIZEN_REPORT: "Citizen report",
  MONITOR: "Triggered by monitor",
  AGENCY_ACTION: "Agency action",
};

/** Who/what started an investigation. Ion outline (not a status colour), always a text label. */
export function TriggerChip({ trigger, actor }: { trigger?: string | null; actor?: string | null }) {
  if (!trigger) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-ion/50 px-1.5 py-0.5 font-mono text-[11px] leading-4 text-ion whitespace-nowrap"
          title={actor ? `Started by ${actor}` : undefined}>
      <span aria-hidden>↳</span>
      {TRIGGER_LABEL[trigger] ?? trigger}
      {actor && trigger !== "MONITOR" && <span className="text-steel">· {actor}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ polling helper

function usePoll<T>(path: string | null, done: (v: T) => boolean, everyMs = 1000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const stop = useRef(false);
  useEffect(() => {
    if (!path) return;
    stop.current = false;
    setData(null);
    setError(null);
    const tick = async () => {
      try {
        const v = await api<T>(path);
        if (stop.current) return;
        setData(v);
        if (!done(v)) setTimeout(tick, everyMs);
      } catch (e) {
        if (stop.current) return;
        setError(e);
        if (!(e instanceof ApiError && (e.status === 401 || e.status === 403 || e.status === 404))) setTimeout(tick, everyMs * 3);
      }
    };
    void tick();
    return () => {
      stop.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  return { data, error };
}

// ------------------------------------------------------------------ VIO roadside verification (Trigger A)

interface RoadsideView {
  request_id: string;
  application_id: string;
  status: string;
  done: boolean;
  trigger: string;
  mode: string;
  progress: { step: number; label: string; outcome: string | null }[];
  result: null | {
    renewal_payment_confirmed: boolean;
    records_agree_across_agencies: boolean;
    licence: { licence_number?: string | null; licence_status: string | null; licence_expiry?: string | null; source: string };
    case: { id: string; status: string } | null;
    time_taken_ms: number | null;
  };
}

function YesNo({ value }: { value: boolean }) {
  return <Chip value={value ? "CONFIRMED" : "CONFLICT"} label={value ? "YES" : "NO"} />;
}

export function RoadsidePanel({ onDone }: { onDone?: () => void }) {
  const [query, setQuery] = useState("KW-LIC-0010");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [startError, setStartError] = useState<unknown>(null);
  const view = usePoll<RoadsideView>(requestId ? `/api/portal/vio/verifications/${encodeURIComponent(requestId)}` : null,
                                     (v) => v.done);
  useEffect(() => {
    if (view.data?.done) onDone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.data?.done]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStartError(null);
    setRequestId(null);
    try {
      const r = await post<{ request_id: string }>("/api/portal/vio/verifications", { query: query.trim(), note });
      setRequestId(r.request_id);
    } catch (err) {
      setStartError(err);
    } finally {
      setBusy(false);
    }
  };

  const v = view.data;
  return (
    <Panel title="Roadside verification" action={<span className="eyebrow">starts a Bridger investigation</span>}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
        <label><span className="eyebrow">Licence number or application ID</span>
          <input className={`${input} font-mono`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="KW-LIC-0010" required /></label>
        <label><span className="eyebrow">Note (optional)</span>
          <input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where and why you are checking" /></label>
        <Button type="submit" disabled={busy || !query.trim()}>{busy ? "Starting…" : "Verify now"}</Button>
      </form>
      <p className="mt-2 text-[13px] text-steel">Bridger checks the licence across KW-IRS, VIO and FRSC and fixes routine gaps it is allowed to fix. You see the outcome, not other agencies' records.</p>
      {startError ? <div className="mt-3"><ErrorBox error={startError} /></div> : null}
      {view.error ? <div className="mt-3"><ErrorBox error={view.error} /></div> : null}

      {v && (
        <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <p className="label">Progress · <Mono>{v.application_id}</Mono></p>
            <ol aria-live="polite" className="mt-2 space-y-1.5">
              {v.progress.map((s) => (
                <li key={s.step} className="flex flex-wrap items-center gap-2 text-[14px]">
                  <Mono className="text-steel">{String(s.step).padStart(2, "0")}</Mono>
                  <span className="text-text">{s.label}</span>
                  <Chip value={s.outcome} />
                </li>
              ))}
            </ol>
            {!v.done && <p className="mt-2"><Loading label={v.status === "WAITING_RETRY" ? "An agency is busy, retrying automatically" : "Checking"} /></p>}
          </div>
          {v.result && (
            <div role="status" className="card rounded-lg border border-line p-4" data-testid="roadside-result">
              <p className="label">Result</p>
              <dl className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 text-[15px]">
                <dt className="text-steel">Renewal payment confirmed</dt><dd><YesNo value={v.result.renewal_payment_confirmed} /></dd>
                <dt className="text-steel">Records agree across agencies</dt><dd><YesNo value={v.result.records_agree_across_agencies} /></dd>
                <dt className="text-steel">Licence status (as FRSC now reports it)</dt>
                <dd className="text-right">
                  <Chip value={v.result.licence.licence_status === "VALID" ? "CONFIRMED" : "PENDING"} label={v.result.licence.licence_status ?? "—"} />
                  {v.result.licence.licence_expiry && <span className="block font-mono text-[12px] text-steel">until {v.result.licence.licence_expiry}</span>}
                </dd>
                <dt className="text-steel">Case</dt>
                <dd>{v.result.case ? <span className="flex items-center gap-2"><Mono>{v.result.case.id}</Mono><Chip value={v.result.case.status} /></span> : <span className="text-steel">None</span>}</dd>
                <dt className="text-steel">Time taken</dt>
                <dd><Mono>{v.result.time_taken_ms != null ? `${(v.result.time_taken_ms / 1000).toFixed(1)} s` : "–"}</Mono></dd>
              </dl>
              <p className="mt-3 text-[12px] text-steel">Licence status is set by FRSC on its own system; Bridger never changes it.</p>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------ citizen report (Trigger B)

const REASONS = [
  { id: "PAID_SHOWS_PENDING", label: "I paid but it shows pending" },
  { id: "COMPETENCY_NOT_RECORDED", label: "Competency done but not recorded" },
] as const;

interface ReportView { report_id: string; status: string; message: string; case?: { id: string; status: string } | null }

export function CitizenReport({ applicationId }: { applicationId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>(REASONS[0].id);
  const [busy, setBusy] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const view = usePoll<ReportView>(reportId ? `/api/citizen/reports/${encodeURIComponent(reportId)}` : null,
                                   (v) => v.status === "DONE", 1500);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ report_id: string }>(`/api/citizen/applications/${encodeURIComponent(applicationId)}/reports`, { reason });
      setReportId(r.report_id);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return <Button variant="ghost" onClick={() => setOpen(true)}>My status looks wrong</Button>;
  }
  return (
    <div className="card rounded-lg border border-line p-4">
      {!reportId && (
        <form onSubmit={send}>
          <fieldset>
            <legend className="text-[15px] font-medium text-text">What looks wrong?</legend>
            <div className="mt-3 space-y-2">
              {REASONS.map((r) => (
                <label key={r.id} className="flex items-center gap-3 text-[15px]">
                  <input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} className="accent-ion" />
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Ask Bridger to check"}</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      )}
      {error ? (
        <p role="alert" className="mt-3 text-[14px] text-err">
          {error instanceof ApiError && error.status === 429 ? "You have sent several reports recently. Please try again in a few minutes." : "We could not send your report. Please try again."}
        </p>
      ) : null}
      {reportId && (
        <div role="status" aria-live="polite">
          <p className="label">Your report</p>
          <p className="mt-2 text-[16px] text-text">{view.data?.message ?? "Thank you. Bridger is checking your records with each agency now."}</p>
          {view.data?.status !== "DONE" && <p className="mt-2"><Loading label="Checking" /></p>}
          {view.data?.case && <p className="mt-2 flex items-center gap-2 text-[14px] text-steel">Case <Mono>{view.data.case.id}</Mono> <Chip value={view.data.case.status} /></p>}
        </div>
      )}
    </div>
  );
}
