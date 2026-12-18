import type { ReactNode } from "react";
import { ApiError } from "../api";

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

const TONE_CLASS: Record<Tone, string> = {
  ok: "text-ok border-ok/50 bg-ok/5",
  warn: "text-warn border-warn/50 bg-warn/5",
  err: "text-err border-err/50 bg-err/5",
  unknown: "text-steel border-steel border-dashed",
  neutral: "text-steel border-line",
};

export function Chip({ value, label }: { value: string | null | undefined; label?: string }) {
  if (!value) return null;
  const tone = toneOf(value);
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-1.5 py-0.5 font-mono text-[11px] leading-4 whitespace-nowrap rounded-md ${TONE_CLASS[tone]}`}
      data-tone={tone}
    >
      {tone !== "neutral" && <span aria-hidden className="inline-block size-1.5 bg-current" />}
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
    <span className="inline-flex items-center gap-2 rounded-full border border-line bg-carbon px-3 py-1 font-mono text-[12px] text-steel">
      <span aria-hidden className="size-1.5 rounded-full bg-ion" />
      {children}
    </span>
  );
}

export function ModeBadge({ mode, model, continuation }: { mode: string; model: string | null; continuation?: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {mode === "LLM" ? (
        <span className="border border-ion bg-ion px-2 py-0.5 font-mono text-[12px] font-medium text-void rounded-md">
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
export function Section({ id, children, className = "", crosshair = true }: { id?: string; children: ReactNode; className?: string; crosshair?: boolean }) {
  return (
    <section id={id} className={`relative border-b border-grid ${className}`}>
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
    <div className="overflow-hidden border border-line bg-carbon rounded-lg">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2">
        <span aria-hidden className="flex gap-1.5">
          <span className="size-2.5 rounded-full border border-line bg-void" />
          <span className="size-2.5 rounded-full border border-line bg-void" />
          <span className="size-2.5 rounded-full border border-line bg-void" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-md border border-grid bg-void px-3 py-1 font-mono text-[12px] text-steel">{url}</span>
        {right}
      </div>
      <div className="bg-void">{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ app-page building blocks (names kept from M6)

export function Panel({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`border border-grid bg-void ${className}`}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-grid px-4 py-3 sm:px-5">
          {title && <h2 className="font-mono text-[12px] uppercase tracking-[0.08em] text-text">{title}</h2>}
          {action}
        </header>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <Kicker>{eyebrow}</Kicker>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-text sm:text-[40px] sm:leading-[1.1]">{title}</h1>
      </div>
      {children}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="bg-void p-5">
      <p className="label">{label}</p>
      <p className="mt-3 text-[40px] font-light leading-none tracking-tight tabular-nums text-text">{value}</p>
      {sub && <p className="mt-2 font-mono text-[12px] text-steel">{sub}</p>}
    </div>
  );
}

/** Wrap Stat tiles: a hairline grid of cells. */
export function StatGrid({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`cells border border-grid ${className}`}>{children}</div>;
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
  return <p className="border border-dashed border-line px-4 py-6 text-center text-steel rounded-md">{children}</p>;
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
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-err/50 bg-err/5 px-4 py-3 text-err rounded-md">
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
  primary: "bg-ion text-void border-ion hover:bg-ion/85",
  ghost: "bg-carbon text-text border-line hover:border-steel",
  danger: "bg-transparent text-err border-err/60 hover:bg-err/10",
};
export const buttonBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap border px-4 py-2 text-[14px] font-medium rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40";

export function Button({
  children, onClick, variant = "primary", disabled, type = "button", ariaLabel,
}: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "ghost" | "danger"; disabled?: boolean;
  type?: "button" | "submit"; ariaLabel?: string;
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} aria-label={ariaLabel} className={`${buttonBase} ${BUTTON[variant]}`}>
      {children}
    </button>
  );
}

export function TableBox({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto border border-grid" tabIndex={0} role="region" aria-label="Scrollable table">
      <table className="w-full min-w-[640px] border-collapse text-left text-[14px]">{children}</table>
    </div>
  );
}

export const th = "border-b border-grid bg-carbon px-3 py-2.5 label font-normal";
export const td = "border-b border-grid px-3 py-2.5 align-top";

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export const AGENCY_LABEL: Record<string, string> = { KWIRS: "KW-IRS", VIO: "VIO", FRSC: "FRSC", NONE: "None", BRIDGER_OPS: "Bridger ops" };

export const input = "mt-1 block w-full border border-line bg-carbon px-3 py-2 text-text rounded-md placeholder:text-steel/60";
