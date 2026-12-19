// Judge guide (public demo only): a seven-step walkthrough of the whole loop. Pure state + reducer here (unit
// tested); the card, the highlights and the cross-tab sync live in Guide.tsx. Progress is kept in localStorage so
// it follows the judge across pages and into the VIO tab.

export const GUIDE_KEY = "bridger.guide.v1";
export const GUIDE_EVENT = "bridger:guide";
export const STEPS = 7;

export type GuideStatus = "open" | "min" | "off";

export interface GuideState {
  step: number; // 1..STEPS
  status: GuideStatus; // open card, minimised pill, or closed (skipped)
  done: boolean; // finished the last step
  invId: string | null; // the DRV-DEMO-001 run
  caseId: string | null; // the DRV-DEMO-003 case sent to VIO
}

/** Things the pages report (window CustomEvent GUIDE_EVENT). */
export type GuideSignal =
  | { kind: "run-started"; app: string; id: string }
  | { kind: "run-ended"; app: string; id: string; status: string | null; caseId: string | null }
  | { kind: "endorsement-saved"; app: string };

export type GuideAction =
  | { type: "next" } | { type: "back" } | { type: "skip" } | { type: "restart" }
  | { type: "minimise" } | { type: "expand" } | { type: "reopen" }
  | { type: "signal"; signal: GuideSignal };

export const INITIAL: GuideState = { step: 1, status: "open", done: false, invId: null, caseId: null };

const clamp = (n: number) => Math.min(STEPS, Math.max(1, n));

export function guideReducer(s: GuideState, a: GuideAction): GuideState {
  switch (a.type) {
    case "next":
      return s.step >= STEPS ? { ...s, done: true, status: "open" } : { ...s, step: s.step + 1, done: false };
    case "back":
      return s.done ? { ...s, done: false } : { ...s, step: clamp(s.step - 1) };
    case "skip":
      return { ...s, status: "off" };
    case "restart":
      return { ...INITIAL };
    case "minimise":
      return s.status === "open" ? { ...s, status: "min" } : s;
    case "expand":
    case "reopen":
      return { ...s, status: "open" };
    case "signal":
      return onSignal(s, a.signal);
  }
}

/** Auto-advance rules. Each only fires from the step (or the one before) it belongs to, so a stray run elsewhere
 *  never drags the guide forward. */
function onSignal(s: GuideState, g: GuideSignal): GuideState {
  if (s.done || s.status === "off") return s;
  if (g.kind === "run-started" && g.app === "DRV-DEMO-001" && s.step === 2) return { ...s, step: 3, invId: g.id };
  if (g.kind === "run-ended" && g.app === "DRV-DEMO-001" && (s.step === 2 || s.step === 3)) return { ...s, step: 4, invId: g.id };
  if (g.kind === "run-ended" && g.app === "DRV-DEMO-003" && g.status === "BLOCKED" && (s.step === 3 || s.step === 4)) {
    return { ...s, step: 5, caseId: g.caseId };
  }
  if (g.kind === "endorsement-saved" && g.app === "DRV-DEMO-003" && (s.step === 4 || s.step === 5)) return { ...s, step: 6 };
  return s;
}

export function loadGuide(): GuideState | null {
  try {
    const raw = window.localStorage.getItem(GUIDE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<GuideState>;
    if (typeof v.step !== "number" || !["open", "min", "off"].includes(v.status as string)) return null;
    return { ...INITIAL, ...v, step: clamp(v.step) } as GuideState;
  } catch {
    return null;
  }
}

export function saveGuide(s: GuideState): void {
  try {
    window.localStorage.setItem(GUIDE_KEY, JSON.stringify(s));
  } catch {
    /* private window or blocked storage: the guide still works for this page */
  }
}

/** Pages call this; the guide listens. A no-op when nobody listens (demo mode off). */
export function emitGuide(signal: GuideSignal): void {
  window.dispatchEvent(new CustomEvent<GuideSignal>(GUIDE_EVENT, { detail: signal }));
}

/** Which page elements (data-guide="…") to outline for a step on a given path. */
export function targetsFor(s: GuideState, path: string): string[] {
  if (s.done) return [];
  const onRun = /^\/investigate\/[^/]+/.test(path);
  const onLauncher = path === "/investigate";
  switch (s.step) {
    case 1: return ["ops-tabs"];
    case 2: return onLauncher ? ["app-DRV-DEMO-001", "start-investigation"] : ["tab-investigate"];
    case 3: return onRun ? ["timeline"] : ["tab-investigate"];
    case 4:
      if (onRun) return ["policy-allow", "verdict-status", "new-investigation"];
      return onLauncher ? ["app-DRV-DEMO-003", "start-investigation"] : ["tab-investigate"];
    case 5: return path.startsWith("/portal/vio") ? ["endorsement-form"] : [];
    case 6: return path.startsWith("/cases/") ? ["case-status"] : ["tab-cases"];
    case 7: return path.startsWith("/track") ? ["track-search"] : ["tab-track"];
    default: return [];
  }
}

/** One plain sentence per step. Step 4 opens with the result of step 3 when the judge is still on that run. */
export const STEP_TITLE: Record<number, string> = {
  1: "Welcome",
  2: "Start a check",
  3: "Watch the agent work",
  4: "A case it may not fix",
  5: "Act as the VIO officer",
  6: "The case closed itself",
  7: "Two more views",
};

export const STEP_TEXT: Record<number, string> = {
  1: "Welcome. You're the operations officer. Bridger's AI agent checks records across KW-IRS, VIO and FRSC.",
  2: "Open Investigate, choose DRV-DEMO-001, click Start.",
  3: "Watch the timeline: the agent reads each agency, finds the payment never reached FRSC, asks the safety rules, then makes one fix and double-checks.",
  4: "Now try DRV-DEMO-003. The agent isn't allowed to fix this one, so it sends it to VIO.",
  5: "Open the VIO portal. It opens in a new tab, signed in as the VIO officer.",
  6: "The case closed itself: Bridger re-checked after VIO acted.",
  7: "See it as a citizen: open Track and search DRV-DEMO-001. Then browse all nine cases in Scenarios.",
};

export const STEP4_DONE_LEAD = "Resolved: the safety rules approved one fix (outlined), and the agent checked FRSC again.";
export const VIO_TAB_TEXT = "Record the missing inspection for DRV-DEMO-003.";
export const VIO_TAB_DONE = "Saved. Go back to the Bridger Ops tab to see what happened.";
export const DONE_TEXT = "Done. That's the whole loop.";
