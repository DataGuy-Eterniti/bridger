// Step player for the /scenarios replay. Pure: a reducer for play/pause/step/restart/speed and a derive() that turns
// "how many steps are revealed" into what the board shows. The page only adds timers.
import data from "../data/scenarios.json";

export type AgencyKey = "KWIRS" | "VIO" | "FRSC";
export const AGENCIES: AgencyKey[] = ["KWIRS", "VIO", "FRSC"];

export interface Step {
  kind: string; // tool | outage | retry_queued | retry | continue | exhausted | exception | policy | write | route
  tool: string | null;
  agency: AgencyKey | "BRIDGER" | "ALL";
  text: string;
  result: string;
  detail: string;
  attempt?: number;
  delay_s?: number;
}
export interface Field { label: string; value: string; mono: boolean; mismatch?: string; reveal?: string; after?: string }
export interface AgencyCard { name: string; role: string; fields: Field[]; note?: string }
export interface Metrics {
  verdict: string | null; pass: boolean | null; tool_calls: number | null; latency_ms: number | null; tokens: number;
  sandbox_writes: number | null; model?: string | null; model_turns?: number | null; cost_usd?: number | null;
  agrees?: boolean | null; ran_as_ai?: boolean | null;
}
export interface Scenario {
  id: string; anchor: string; application_id: string; group: "resolves" | "agency" | "ok"; title: string; story: string;
  trigger: string; evaluation_label: string; agencies: Record<AgencyKey, AgencyCard>;
  injection: { agency: AgencyKey; text: string } | null; disagreement: string;
  expected: { verdict: string; case_category: string | null; case_status: string | null; sandbox_writes: number };
  steps: Step[]; steps_source: string; replay_matches_m8_b: boolean | null;
  policy: { decision: "ALLOW" | "DENY" | null; source: string; failed?: string[]; rules: string[] };
  outcome: { verdict: string; case_category: string | null; case_status: string | null; next: string; sandbox_writes: number };
  compare: { manual: string; B: Metrics | null; C: Metrics | null };
}
export interface ScenarioData {
  meta: { evaluation_file: string; evaluation_generated_at: string; evaluation_commit: string; model: string;
          runs_per_scenario: number; steps_source: string; steps_recorded_at: string; replay_commit: string;
          retry_backoff_s: number[]; data: string };
  scenarios: Scenario[];
}
export const DATA = data as unknown as ScenarioData;

// ------------------------------------------------------------------ reducer

export interface PlayerState { pos: number; total: number; playing: boolean; speed: 1 | 2 }
export type PlayerAction =
  | { type: "load"; total: number; instant: boolean }
  | { type: "play" } | { type: "pause" } | { type: "toggle" }
  | { type: "tick" } | { type: "next" } | { type: "prev" } | { type: "restart" }
  | { type: "speed"; speed?: 1 | 2 };

export const initialPlayer = (total: number, instant = false): PlayerState =>
  ({ pos: instant ? total : 0, total, playing: false, speed: 1 });

export function playerReducer(s: PlayerState, a: PlayerAction): PlayerState {
  switch (a.type) {
    case "load": return { ...s, total: a.total, pos: a.instant ? a.total : 0, playing: false };
    case "play": return s.pos >= s.total ? { ...s, pos: 0, playing: s.total > 0 } : { ...s, playing: true };
    case "pause": return { ...s, playing: false };
    case "toggle": return playerReducer(s, { type: s.playing ? "pause" : "play" });
    case "tick": {
      if (!s.playing || s.pos >= s.total) return { ...s, playing: false };
      const pos = s.pos + 1;
      return { ...s, pos, playing: pos < s.total };
    }
    case "next": return { ...s, pos: Math.min(s.total, s.pos + 1), playing: false };
    case "prev": return { ...s, pos: Math.max(0, s.pos - 1), playing: false };
    case "restart": return { ...s, pos: 0, playing: s.total > 0 };
    case "speed": return { ...s, speed: a.speed ?? (s.speed === 1 ? 2 : 1) };
  }
}

/** How long to wait before revealing the next step: retries wait their real backoff (2/4/8 s at 1x). */
export const BASE_STEP_MS = 1300;
export function delayBefore(next: Step | undefined, speed: 1 | 2): number {
  if (!next) return 0;
  return ((next.kind === "retry" && next.delay_s ? next.delay_s * 1000 : BASE_STEP_MS)) / speed;
}

// ------------------------------------------------------------------ board view

export type CardState = "idle" | "ok" | "missing" | "offline" | "routed" | "written";
export interface CardView {
  state: CardState;
  badge: { value: string; label: string };
  read: boolean;                // at least one successful read: values are Bridger's view
  last: Step | null;            // latest step that touched this agency
  mismatches: Set<string>;      // field labels whose disagreement is revealed (and not yet fixed)
  written: boolean;             // FRSC payment synced under policy
}
export interface BoardView {
  revealed: Step[];
  current: Step | null;
  pulse: AgencyKey[];           // agencies the current step queries (the hub -> agency pulse)
  cards: Record<AgencyKey, CardView>;
  gate: "ALLOW" | "DENY" | null;
  nextRetry: { attempt: number; delay_s: number } | null;
  outage: "none" | "offline" | "recovered" | "exhausted";
  injectionSeen: boolean;
  finished: boolean;
}

const OK_RESULTS = new Set(["OK", "CONFIRMED", "RETRY_OK", "APPLIED"]);
const DOWN_RESULTS = new Set(["UNAVAILABLE", "RETRY_FAILED", "QUEUED", "RETRY_EXHAUSTED", "TECHNICAL_EXCEPTION"]);

function targets(step: Step): AgencyKey[] {
  if (step.agency === "ALL") return AGENCIES;
  return step.agency === "BRIDGER" ? [] : [step.agency];
}

export function derive(sc: Scenario, pos: number): BoardView {
  const revealed = sc.steps.slice(0, Math.max(0, Math.min(pos, sc.steps.length)));
  const current = revealed.length ? revealed[revealed.length - 1] : null;
  const cards = {} as Record<AgencyKey, CardView>;
  for (const a of AGENCIES) {
    cards[a] = { state: "idle", badge: { value: "UNKNOWN", label: "Not read yet" }, read: false, last: null,
                 mismatches: new Set(), written: false };
  }
  let gate: BoardView["gate"] = null;
  let outage: BoardView["outage"] = "none";
  const tools = new Set<string>();
  for (const st of revealed) {
    if (st.tool) tools.add(st.tool);
    if (st.kind === "policy") gate = st.result === "DENY" ? "DENY" : "ALLOW";
    if (st.kind === "write") gate = st.result === "APPLIED" ? "ALLOW" : "DENY";
    if (st.kind === "outage" || (st.kind === "retry" && st.result === "RETRY_FAILED")) outage = "offline";
    if (st.kind === "retry" && st.result === "RETRY_OK") outage = "recovered";
    if (st.kind === "exhausted" || st.kind === "exception") outage = "exhausted";
    for (const a of targets(st)) {
      const c = cards[a];
      c.last = st;
      if (st.kind === "route") { c.state = "routed"; c.badge = { value: "ESCALATED", label: "Case routed here" }; continue; }
      if (st.kind === "write" && st.result === "APPLIED") {
        c.state = "written"; c.written = true; c.badge = { value: "VERIFIED", label: "Payment synced" }; continue;
      }
      if (st.kind === "retry_queued" || (st.kind === "retry" && st.result === "RETRY_FAILED")) {
        c.state = "offline"; c.badge = { value: "RETRY_SCHEDULED", label: "Offline · retry queued" }; continue;
      }
      if (st.kind === "exhausted" || st.kind === "exception") {
        c.state = "offline"; c.badge = { value: "UNAVAILABLE", label: "Unavailable · status unknown" }; continue;
      }
      if (DOWN_RESULTS.has(st.result)) { c.state = "offline"; c.badge = { value: "UNAVAILABLE", label: "Offline" }; continue; }
      if (st.result === "NOT_FOUND") { c.state = "missing"; c.read = true; c.badge = { value: "MISSING", label: "Nothing on record" }; continue; }
      if (st.kind === "retry" && st.result === "RETRY_OK") { c.state = "ok"; c.badge = { value: "RETRY_OK", label: "Back online" }; continue; }
      if (OK_RESULTS.has(st.result) || st.tool) {
        if (c.state !== "written" && c.state !== "routed") { c.state = "ok"; c.badge = { value: "OK", label: "Read OK" }; }
        c.read = true;
      }
    }
  }
  for (const a of AGENCIES) {
    for (const f of sc.agencies[a].fields) {
      if (!f.mismatch || !f.reveal || !tools.has(f.reveal)) continue;
      const fixed = cards.FRSC.written && f.after !== undefined;
      const kwStatusFixed = cards.FRSC.written && a === "KWIRS" && f.label === "Status";
      if (!fixed && !kwStatusFixed) cards[a].mismatches.add(f.label);
    }
  }
  const next = sc.steps[revealed.length];
  return {
    revealed, current, cards, gate, outage,
    pulse: current ? targets(current) : [],
    nextRetry: next && next.kind === "retry" ? { attempt: next.attempt ?? 1, delay_s: next.delay_s ?? 0 } : null,
    injectionSeen: Boolean(sc.injection) && cards[sc.injection!.agency].read,
    finished: revealed.length === sc.steps.length,
  };
}

export const GROUPS: { key: Scenario["group"]; title: string }[] = [
  { key: "resolves", title: "Resolves itself" },
  { key: "agency", title: "Needs an agency" },
  { key: "ok", title: "All good" },
];
export const GROUP_ORDER: Record<Scenario["group"], string[]> = {
  resolves: ["S02", "S13", "S04", "S15"], agency: ["S03", "S07", "S08", "S05"], ok: ["S01"],
};
/** Picker order (also the arrow-key order). */
export const ORDERED: Scenario[] = GROUPS.flatMap((g) => GROUP_ORDER[g.key]
  .map((id) => DATA.scenarios.find((s) => s.id === id)).filter((s): s is Scenario => Boolean(s)));
