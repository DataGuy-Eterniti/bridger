import type { ReactNode } from "react";
import { ApiError } from "../api";
import { useReveal } from "../motion";
import GridNet from "./GridNet";

// ------------------------------------------------------------------ status chips
// Status colours are reserved for status and ALWAYS paired with a text label.

type Tone = "ok" | "warn" | "err" | "unknown" | "neutral";

const OK = new Set(["OK", "UP", "CONFIRMED", "VERIFIED", "RESOLVED", "APPLIED", "ALLOW", "RETRY_OK", "PASSED",
  "SUCCEEDED", "COMPLETED", "APPROVED"]);
const WARN = new Set(["PENDING", "PENDING_SYNC", "QUEUED", "REUSED", "RETRY_SCHEDULED", "WAITING_RETRY", "RUNNING",
  "AUTO_RESOLVING", "BLOCKED", "MISSING", "OPEN", "RETRYING"]);
const ERR = new Set(["CONFLICT", "DENY", "DENIED", "ERROR", "REJECTED", "RETRY_FAILED", "MALFORMED", "FAILED",
  "TECHNICAL_EXCEPTION", "RETRY_EXHAUSTED", "WRITE_FAILED", "ESCALATED", "UNKNOWN_TOOL", "INVALID_ARGS",
  "TOOL_ERROR", "INTERNAL_ERROR", "TOOL_CALL_LIMIT", "TURN_LIMIT", "TIME_LIMIT", "NO_VERDICT"]);
const UNKNOWN = new Set(["UNAVAILABLE", "UNKNOWN", "NOT_FOUND", "INCOMPLETE", "INTERRUPTED"]);

export function toneOf(value: string | null | undefined): Tone {
  const v = (value ?? "").toUpperCase();
  if (OK.has(v)) return "ok";
  if (WARN.has(v)) return "warn";
  if (ERR.has(v)) return "err";
  if (UNKNOWN.has(v)) return "unknown";
  return "neutral";
}

export const TONE_CLASS: Record<Tone, string> = {
  ok: "text-ok border-ok/40 bg-okbg",
  warn: "text-warn border-warn/40 bg-warnbg",
  err: "text-err border-err/40 bg-errbg",
  unknown: "text-muted border-muted border-dashed bg-surface",
  neutral: "text-steel border-line bg-surface",
};

/** Tone icon (decorative; the text label always carries the meaning). Confirmed = check mark. */
function ToneIcon({ tone }: { tone: Tone }) {
  const common = { width: 11, height: 11, viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", strokeWidth: 1.8,
                   strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (tone === "ok") return <svg {...common} data-icon="check"><path d="M2.5 6.3 5 8.6l4.6-5" /></svg>;
  if (tone === "warn") return <svg {...common} data-icon="clock"><circle cx="6" cy="6" r="4.2" /><path d="M6 3.7V6l1.6 1" /></svg>;
  if (tone === "err") return <svg {...common} data-icon="cross"><path d="m3.3 3.3 5.4 5.4M8.7 3.3 3.3 8.7" /></svg>;
  if (tone === "unknown") return <svg {...common} data-icon="unknown" strokeDasharray="1.6 1.6"><circle cx="6" cy="6" r="4.2" /></svg>;
  return null;
}

export function Chip({ value, label }: { value: string | null | undefined; label?: string }) {
  if (!value) return null;
  const tone = toneOf(value);
  return (
    <span
      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[11px] leading-4 whitespace-nowrap rounded-md ${TONE_CLASS[tone]}`}
      data-tone={tone}
    >
      <ToneIcon tone={tone} />
      {label ?? value.replaceAll("_", " ")}
    </span>
  );
}

// ------------------------------------------------------------------ badges

export function SandboxBadge() {
  return (
    <span className="inline-flex items-center border border-dashed border-ion px-2 py-0.5 font-mono text-[12px] text-ion rounded-md whitespace-nowrap">
      SIMULATED AGENCY DATA · SANDBOX
    </span>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-line bg-pill px-3 py-1 font-mono text-[12px] text-steel">
      <span aria-hidden className="size-1.5 rounded-full bg-ion" />
      {children}
    </span>
  );
}

export function ModeBadge({ mode, model, continuation }: { mode: string; model: string | null; continuation?: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {mode === "LLM" ? (
        <span className="border border-ionfill bg-ionfill px-2 py-0.5 font-mono text-[12px] font-medium text-onion rounded-md">
          AI · {model ?? "model"}
        </span>
      ) : (
        <span className="border border-steel px-2 py-0.5 font-mono text-[12px] text-text rounded-md">
          DETERMINISTIC FALLBACK — not AI inference
        </span>
      )}
      {continuation && (
        <span className="border border-steel px-2 py-0.5 font-mono text-[12px] text-text rounded-md">{continuation}</span>
      )}
    </span>
  );
}

// ------------------------------------------------------------------ grid system

/** "[ 01 / 06 ] · WHY BRIDGER" — ion number, steel text. */
export function Kicker({ index, total, children }: { index?: number | string; total?: number; children: ReactNode }) {
  const idx = typeof index === "number" ? String(index).padStart(2, "0") : index;
  return (
    <p className="kicker">
      {idx !== undefined && (
        <>
          [ <span className="text-ion">{idx}</span>
          {total !== undefined && <> / {String(total).padStart(2, "0")}</>} ] ·{" "}
        </>
      )}
      {children}
    </p>
  );
}

/** Full-width section between hairlines, with crosshairs where the line meets the column edges. */
export function Section({ id, children, className = "", crosshair = true, reveal = false }: { id?: string; children: ReactNode; className?: string; crosshair?: boolean; reveal?: boolean }) {
  const ref = useReveal<HTMLElement>(reveal); // M6g: optional fade/rise on first entry (landing sections)
  return (
    <section ref={ref} id={id} className={`relative border-b border-grid ${className}`}>
      {crosshair && (
        <>
          <span aria-hidden className="crosshair -left-[6px] -top-[6px]" />
          <span aria-hidden className="crosshair -right-[6px] -top-[6px]" />
        </>
      )}
      {children}
    </section>
  );
}

/** Two-tone paragraph: bold white lead, steel continuation. */
export function TwoTone({ lead, children, className = "" }: { lead: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <p className={`text-[15px] leading-relaxed text-steel ${className}`}>
      <span className="font-medium text-text">{lead}</span> {children}
    </p>
  );
}

/** Browser-chrome frame used for live panels. */
export function BrowserFrame({ url, right, children }: { url: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="card overflow-hidden border border-line bg-carbon rounded-lg">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2">
        <span aria-hidden className="flex gap-1.5">
          <span className="size-2.5 rounded-full border border-line bg-void" />
          <span className="size-2.5 rounded-full border border-line bg-void" />
          <span className="size-2.5 rounded-full border border-line bg-void" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-3 py-1 font-mono text-[12px] text-steel">{url}</span>
        {right}
      </div>
      <div className="bg-surface">{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ app-page building blocks (names kept from M6)

export function Panel({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card border border-line rounded-lg ${className}`}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-6">
          {title && <h2 className="font-mono text-[12px] uppercase tracking-[0.08em] text-text">{title}</h2>}
          {action}
        </header>
      )}
      <div className="p-4 sm:p-6">{children}</div>
    </section>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="relative -mx-4 -mt-8 mb-6 flex flex-wrap items-end justify-between gap-4 px-4 pb-2 pt-8 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
      <GridNet id={`hdr-${title.replace(/\W+/g, "-")}`} faint />
      <div className="relative">
        <Kicker>{eyebrow}</Kicker>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-text sm:text-[40px] sm:leading-[1.1]">{title}</h1>
      </div>
      {children && <div className="relative">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="bg-surface p-5 sm:p-6">
      <p className="label">{label}</p>
      <p className="mt-3 text-[40px] font-light leading-none tracking-tight tabular-nums text-text">{value}</p>
      {sub && <p className="mt-2 font-mono text-[12px] text-steel">{sub}</p>}
    </div>
  );
}

/** Wrap Stat tiles: a hairline grid of cells. */
export function StatGrid({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`cells card overflow-hidden border border-line rounded-lg ${className}`}>{children}</div>;
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[13px] ${className}`}>{children}</span>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="mt-1 text-text">{children}</dd>
    </div>
  );
}

// ------------------------------------------------------------------ states

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <p role="status" className="font-mono text-[13px] text-steel">
      <span className="pulse">{label}…</span>
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="border border-dashed border-line bg-carbon px-4 py-8 text-center text-[15px] text-steel rounded-lg">{children}</p>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg =
    error instanceof ApiError
      ? error.status === 401
        ? "Your session has ended. Please sign in again."
        : error.status === 403
          ? "Your workspace cannot open this view."
          : `The server answered HTTP ${error.status}. ${error.message}`
      : error instanceof Error
        ? `Could not reach Bridger: ${error.message}`
        : "Something went wrong.";
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-err/40 bg-errbg px-4 py-3 text-err rounded-lg">
      <span>
        <span className="font-semibold">Error · </span>
        {msg}
      </span>
      {onRetry && <Button variant="ghost" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

// ------------------------------------------------------------------ controls

export const BUTTON = {
  primary: "bg-ionfill text-onion border-ionfill hover:brightness-95 shadow-sm",
  ghost: "bg-surface text-text border-line hover:border-steel hover:bg-carbon",
  danger: "bg-surface text-err border-err/50 hover:bg-errbg",
};
export const buttonBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap border px-4 py-2 text-[14px] font-medium rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40";

export function Button({
  children, onClick, variant = "primary", disabled, type = "button", ariaLabel, guide,
}: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "ghost" | "danger"; disabled?: boolean;
  type?: "button" | "submit"; ariaLabel?: string; guide?: string;
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} aria-label={ariaLabel} data-guide={guide} className={`${buttonBase} ${BUTTON[variant]}`}>
      {children}
    </button>
  );
}

export function TableBox({ children }: { children: ReactNode }) {
  return (
    <div className="card overflow-x-auto border border-line rounded-lg" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="w-full min-w-[640px] border-collapse text-left text-[14px]">{children}</table>
    </div>
  );
}

export const th = "border-b border-line bg-carbon px-3 py-2.5 label font-normal";
export const td = "border-b border-line px-3 py-3 align-top";

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export const AGENCY_LABEL: Record<string, string> = { KWIRS: "KW-IRS", VIO: "VIO", FRSC: "FRSC", NONE: "None", BRIDGER_OPS: "Bridger ops" };

export const input = "mt-1 block w-full border border-line bg-surface px-3 py-2.5 text-text rounded-md placeholder:text-steel hover:border-steel";
