// Bridger API client. Auth is a server-side session in an httpOnly cookie (sent automatically on same-origin
// requests); the browser never sees the token. The citizen tracker endpoints are public.

export type Agency = "BRIDGER_OPS" | "KWIRS" | "VIO" | "FRSC";

export class ApiError extends Error {
  constructor(public status: number, public body: unknown, public retryAfter: number | null) {
    super(errorMessage(body) ?? `HTTP ${status}`);
  }
}

function errorMessage(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { detail?: unknown; message?: unknown };
  if (typeof b.message === "string") return b.message;
  if (b.detail && typeof b.detail === "object" && typeof (b.detail as { message?: unknown }).message === "string") {
    return (b.detail as { message: string }).message;
  }
  if (typeof b.detail === "string") return b.detail;
  return b.detail ? JSON.stringify(b.detail) : null;
}

/** Fired when a signed-in request gets 401 (session expired, signed out elsewhere, or cleared by a demo reset).
 *  AuthProvider listens and drops to signed-out, which unmounts every polling page. */
export const SESSION_EXPIRED_EVENT = "bridger:session-expired";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/api/auth/")) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    const ra = res.headers.get("Retry-After");
    throw new ApiError(res.status, body, ra ? Number(ra) : null);
  }
  return body as T;
}

export const post = <T>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body: JSON.stringify(body) });

// ------------------------------------------------------------------ types (mirror backend responses)

export interface Metrics {
  investigations_total: number;
  investigations_by_status: Record<string, number>;
  investigations_by_mode: Record<string, number>;
  investigations_by_trigger: Record<string, number>;
  cases_open: number;
  cases_resolved: number;
  cases_escalated: number;
  cases_total: number;
  autonomous_resolutions: number;
  policy_allow: number;
  policy_deny: number;
  security_rejections: number;
  retry_jobs_by_status: Record<string, number>;
  retry_attempts: number;
  pending_authorisations: number;
  llm_investigations_used: number;
  llm_investigations_cap: number;
  llm_tokens_all_time: number;
  llm_cost_usd_all_time: number | null;
  total_tokens: number;
  token_budget: number;
}

export interface AgencyHealth {
  agency: "KWIRS" | "VIO" | "FRSC";
  status: "UP" | "UNAVAILABLE";
  degraded: boolean;
  latency_ms: number;
  error: string | null;
  pending_retry_jobs: number;
}

export interface Case {
  id: string;
  application_id: string;
  category: string;
  assigned_agency: string;
  status: string;
  summary: string;
  evidence_refs: string[];
  investigation_id: string | null;
  created_at: string;
  updated_at: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  trigger?: string | null;
  trigger_actor?: string | null;
  history?: { at: string; actor: string; from_status: string | null; to_status: string; note: string }[];
  authorisations?: Authorisation[];
}

export interface Authorisation {
  id: string;
  application_id: string;
  case_id: string | null;
  action: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "DENIED";
  requested_by: string;
  decided_by: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface Verdict {
  status: string;
  blocking_agency: string;
  recommended_action: string;
  evidence_refs: string[];
  summary: string;
  case_id: string | null;
  agrees_with_deterministic_check: boolean;
  deterministic_check: { status: string; blocking_agency: string; conflict_type: string | null } | null;
  label?: string;
  resumed_by?: string;
  record_state?: string;
}

export interface Investigation {
  id: string;
  application_id: string;
  status: string;
  mode: "LLM" | "DETERMINISTIC_FALLBACK";
  mode_label: string;
  trigger?: string;
  trigger_actor?: string | null;
  continuation_label?: string;
  model: string | null;
  fallback_reason: string | null;
  verdict: Verdict | null;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number | null;
  model_turns: number;
  tool_calls: number;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  retry_jobs: { id: string; agency: string; status: string; attempts: number; max_attempts: number }[];
}

export interface InvEvent {
  seq: number;
  type: "MODEL_TURN" | "TOOL_CALL" | "TOOL_RESULT" | "DECISION" | "ERROR";
  tool: string | null;
  args: Record<string, unknown> | null;
  outcome: string | null;
  summary: string | null;
  latency_ms: number | null;
  model: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  created_at: string;
}

export interface AuditEvent {
  id: number;
  created_at: string;
  actor: string;
  action: string;
  resource: string;
  outcome: string;
  policy_reasons: string[] | null;
  investigation_id: string | null;
  detail: string | null;
  trigger?: string | null;
}

export interface CitizenView {
  application_id: string;
  stage: string;
  blocking_step: string | null;
  case: { id: string; status: string } | null;
  message: string;
  simulated: boolean;
}

export interface CaseEvidence {
  application_id: string;
  retrieved_at: string;
  kwirs: AgencyEvidence;
  vio: AgencyEvidence;
  frsc: AgencyEvidence;
  comparison: { payment_status: string; conflict_type: string | null; detail: string } | null;
  inspection: { status: string; detail: string } | null;
}

export interface AgencyEvidence {
  agency: string;
  outcome: string;
  record_ref: string | null;
  error: string | null;
  fields: Record<string, unknown>[];
}

export interface User {
  id: string;
  email: string;
  name: string;
  agency: Agency;
  agency_name: string;
}

export interface PortalSummary {
  agency: Agency;
  agency_name: string;
  cases: { open: number; escalated: number; resolved: number; total: number };
  approvals_waiting: number;
  sandbox_health: { status: string; latency_ms: number };
  automation_today: { bridger_actions_on_your_system: number; policy_guarded_writes: number; automatic_retries: number };
}

export interface PortalEvent {
  id: number;
  investigation_id: string;
  application_id: string;
  trigger?: string | null;
  type: string;
  tool: string | null;
  outcome: string | null;
  summary: string | null;
  latency_ms: number | null;
  created_at: string;
}

export interface PortalCase extends Case {
  your_system_record?: AgencyEvidence;
}
