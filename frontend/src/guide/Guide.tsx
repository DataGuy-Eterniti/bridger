import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError, api, post, type User } from "../api";
import { useAuth } from "../auth";
import { useDemoAccounts } from "../components/DemoAccess";
import { BUTTON, buttonBase } from "../components/ui";
import { prefersReducedMotion } from "../motion";
import {
  DONE_TEXT, GUIDE_EVENT, GUIDE_KEY, INITIAL, STEP4_DONE_LEAD, STEPS, STEP_TEXT, STEP_TITLE, VIO_TAB_DONE, VIO_TAB_TEXT,
  guideReducer, loadGuide, saveGuide, targetsFor, type GuideAction, type GuideSignal, type GuideState,
} from "./guideState";

interface GuideCtx {
  enabled: boolean; // public demo mode (one-click demo access is on)
  state: GuideState | null;
  dispatch: (a: GuideAction) => void;
}

const Ctx = createContext<GuideCtx>({ enabled: false, state: null, dispatch: () => {} });
export const useGuide = () => useContext(Ctx);

/** Holds the guide state, persists it, and keeps tabs in sync (storage event). Only active in public demo mode. */
export function GuideProvider({ children }: { children: ReactNode }) {
  const demo = useDemoAccounts();
  const enabled = demo?.demo_login === true;
  const { user } = useAuth();
  const [state, setState] = useState<GuideState | null>(() => loadGuide());

  // Reduce against the stored copy, so a change made in another tab is never overwritten by a stale one.
  const dispatch = useCallback((a: GuideAction) => {
    setState((prev) => {
      const next = guideReducer(loadGuide() ?? prev ?? INITIAL, a);
      saveGuide(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === GUIDE_KEY) setState(loadGuide());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Entering Ops for the first time opens the guide.
  useEffect(() => {
    if (enabled && user?.agency === "BRIDGER_OPS" && !loadGuide()) {
      saveGuide(INITIAL);
      setState(INITIAL);
    }
  }, [enabled, user?.agency]);

  useEffect(() => {
    if (!enabled) return;
    const onSignal = (e: Event) => {
      const signal = (e as CustomEvent<GuideSignal>).detail;
      if (signal && loadGuide()) dispatch({ type: "signal", signal });
    };
    window.addEventListener(GUIDE_EVENT, onSignal);
    return () => window.removeEventListener(GUIDE_EVENT, onSignal);
  }, [enabled, dispatch]);

  return <Ctx.Provider value={{ enabled, state: enabled ? state : null, dispatch }}>{children}</Ctx.Provider>;
}

/** "Guide" button in the Ops header: reopens the guide where the judge left it. */
export function GuideButton() {
  const { enabled, state, dispatch } = useGuide();
  if (!enabled) return null;
  return (
    <button type="button" onClick={() => dispatch(state ? { type: "reopen" } : { type: "restart" })}
            className="border border-line bg-surface px-3 py-1 font-mono text-[12px] text-text hover:border-steel rounded-md">
      Guide
    </button>
  );
}

/** Outlines the elements a step points at (data-guide="…"), scrolling the first into view once per step + page. */
function useHighlights(targets: string[], active: boolean) {
  const key = targets.join(",");
  const scrolled = useRef<string>("");
  useEffect(() => {
    const clear = () => document.querySelectorAll("[data-guide-hl]").forEach((el) => el.removeAttribute("data-guide-hl"));
    if (!active || !key) {
      clear();
      return;
    }
    const names = key.split(",");
    const apply = () => {
      const wanted = new Set<Element>();
      names.forEach((n) => document.querySelectorAll(`[data-guide="${n}"]`).forEach((el) => wanted.add(el)));
      document.querySelectorAll("[data-guide-hl]").forEach((el) => !wanted.has(el) && el.removeAttribute("data-guide-hl"));
      wanted.forEach((el) => el.setAttribute("data-guide-hl", ""));
      // Scroll the last target (usually the button to press) into view, then nudge the page so no target sits under
      // the guide card. Once per step + page, so it never fights the judge's own scrolling.
      const found = names.map((n) => document.querySelector(`[data-guide="${n}"]`)).filter(Boolean) as Element[];
      const last = found[found.length - 1];
      const k = `${key}@${window.location.pathname}`;
      if (last && scrolled.current !== k && typeof last.scrollIntoView === "function") {
        scrolled.current = k;
        const reduced = prefersReducedMotion();
        last.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
        window.setTimeout(() => {
          const cardEl = document.querySelector("[data-guide-card]");
          if (!cardEl || typeof window.scrollBy !== "function") return;
          const c = cardEl.getBoundingClientRect();
          const under = found.map((el) => el.getBoundingClientRect())
            .filter((r) => r.bottom > c.top - 12 && r.right > c.left && r.left < c.right);
          const need = Math.max(0, ...under.map((r) => r.bottom - (c.top - 24)));
          const room = Math.min(...found.map((el) => el.getBoundingClientRect().top)) - 72; // keep the top target visible
          if (need > 0) window.scrollBy({ top: Math.min(need, Math.max(room, need)), behavior: reduced ? "auto" : "smooth" });
        }, reduced ? 50 : 650);
      }
    };
    apply();
    const t = window.setInterval(apply, 400); // targets mount as data loads
    return () => {
      window.clearInterval(t);
      clear();
    };
  }, [key, active]);
}

const btn = (v: keyof typeof BUTTON) => `${buttonBase} ${BUTTON[v]} px-3 py-1.5 text-[13px]`;

/** Step 1: offer a reset if DRV-DEMO-001 or -003 has already been investigated (not in its starting state). */
function ResetOffer() {
  const [used, setUsed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const check = useCallback(async () => {
    try {
      const lists = await Promise.all(["DRV-DEMO-001", "DRV-DEMO-003"].map((a) =>
        api<{ investigations: unknown[] }>(`/api/investigations?application_id=${a}&limit=1`)));
      setUsed(lists.some((l) => l.investigations.length > 0));
    } catch {
      setUsed(null);
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  const reset = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await post("/api/demo/reset");
      setMessage("Demo data reset. You're ready to start.");
      await check();
    } catch (e) {
      setMessage(e instanceof ApiError && e.status === 429 ? `Reset was used a moment ago. Try again in ${e.retryAfter ?? 10} s.` : "Reset failed. Try again.");
    } finally {
      setBusy(false);
    }
  };
  if (!used) return message ? <p role="status" className="mt-3 text-[13px] text-ok">{message}</p> : null;
  return (
    <div className="mt-3 border border-dashed border-warn/70 bg-warnbg p-3 rounded-md">
      <p className="text-[13px] text-warn">Someone already tried this. Reset the demo data to start clean.</p>
      <button type="button" className={`${btn("ghost")} mt-2`} disabled={busy} onClick={() => void reset()}>
        {busy ? "Resetting…" : "Reset the demo data"}
      </button>
      {message && <p role="status" className="mt-2 text-[13px] text-text">{message}</p>}
    </div>
  );
}

/** Step 6 in the Ops tab: the VIO tab swapped the browser's session cookie, so on return re-enter as Ops and show
 *  the case. Runs on focus / when the tab becomes visible. */
function useReturnToOps(state: GuideState | null, isOps: boolean) {
  const { demoLogin } = useAuth();
  const navigate = useNavigate();
  const handled = useRef(false);
  useEffect(() => {
    if (!state || state.step !== 6 || state.done || !isOps) {
      handled.current = false;
      return;
    }
    const arrive = async () => {
      if (handled.current || document.visibilityState === "hidden") return;
      handled.current = true;
      try {
        const me = await api<{ user: User }>("/api/auth/me").catch(() => null);
        if (me?.user.agency !== "BRIDGER_OPS") await demoLogin("BRIDGER_OPS");
        if (state.caseId && window.location.pathname !== `/cases/${state.caseId}`) navigate(`/cases/${state.caseId}`);
      } catch {
        handled.current = false;
      }
    };
    void arrive();
    window.addEventListener("focus", arrive);
    document.addEventListener("visibilitychange", arrive);
    return () => {
      window.removeEventListener("focus", arrive);
      document.removeEventListener("visibilitychange", arrive);
    };
  }, [state, isOps, demoLogin, navigate]);
}

/** Which card a page shows: Ops sees every step; the VIO tab sees steps 5-6; Track/Scenarios show step 7 and done. */
export function guideVisible(state: GuideState | null, agency: string | undefined, path: string): boolean {
  if (!state || state.status === "off" || path === "/" || path.startsWith("/guide/")) return false;
  if (agency === "BRIDGER_OPS") return true;
  if (agency === "VIO" && (state.step === 5 || state.step === 6) && !state.done) return true;
  return (path.startsWith("/track") || path.startsWith("/scenarios")) && (state.step === 7 || state.done);
}

/** Bottom-right, non-blocking guide card (minimises to a pill). Rendered once in the app shell. */
export function GuideCard() {
  const { state, dispatch } = useGuide();
  const { user, demoLogin } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const visible = guideVisible(state, user?.agency, pathname);
  const isOps = user?.agency === "BRIDGER_OPS";
  const vioTab = user?.agency === "VIO";
  useReturnToOps(state, isOps);
  useHighlights(visible && state ? targetsFor(state, pathname) : [], visible);

  const cardRef = useRef<HTMLElement>(null);
  const [space, setSpace] = useState(0);
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      setSpace(el ? el.offsetHeight : 0);
      return;
    }
    const ro = new ResizeObserver(() => setSpace(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  });

  useEffect(() => {
    if (!visible || state?.status !== "open") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) dispatch({ type: "minimise" });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, state?.status, dispatch]);

  if (!visible || !state) return null;
  const label = state.done ? "Guide · done" : `Guide · step ${state.step} of ${STEPS}`;
  const place = "fixed bottom-4 right-4 z-40";

  if (state.status === "min") {
    return (
      <button type="button" onClick={() => dispatch({ type: "expand" })} aria-label={`${label}. Open the guide`} data-guide-card
              className={`${place} border border-line bg-surface px-3 py-2 font-mono text-[12px] text-text shadow-md hover:border-steel rounded-full`}>
        <span aria-hidden className="mr-2 inline-block h-2 w-2 rounded-full bg-ionfill align-middle ring-1 ring-ion" />
        {label}
      </button>
    );
  }

  const onRun = /^\/investigate\/[^/]+/.test(pathname);
  let text = state.done ? DONE_TEXT : STEP_TEXT[state.step];
  if (!state.done && state.step === 4 && onRun) text = `${STEP4_DONE_LEAD} ${text}`;
  if (vioTab && state.step === 5) text = VIO_TAB_TEXT;
  if (vioTab && state.step === 6) text = VIO_TAB_DONE;

  const continueAsOps = async () => {
    await demoLogin("BRIDGER_OPS");
    navigate(state.caseId ? `/cases/${state.caseId}` : "/cases");
  };

  return (
    <>
      <div aria-hidden style={{ height: space + 24 }} />
      <section ref={cardRef} role="region" aria-label="Judge guide" data-guide-card
               className={`${place} w-[min(22rem,calc(100vw-2rem))] border border-line bg-surface p-4 shadow-lg rounded-lg`}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-steel">{label}</span>
          <button type="button" onClick={() => dispatch({ type: "minimise" })} aria-label="Minimise guide (Esc)"
                  className="px-2 font-mono text-[12px] text-steel hover:text-text rounded-sm">Minimise</button>
        </div>
        <div aria-hidden className="mt-2 grid grid-cols-7 gap-1">
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={`h-1 rounded-full ${state.done || i < state.step ? "bg-ion" : "bg-grid"}`} />
          ))}
        </div>
        <h2 className="mt-3 text-[15px] font-medium text-text">{state.done ? "That's it" : STEP_TITLE[state.step]}</h2>
        <p aria-live="polite" className="mt-1 text-[14px] leading-snug text-steel">{text}</p>

        {!state.done && state.step === 1 && isOps && <ResetOffer />}
        {!state.done && state.step === 5 && isOps && (
          <a href="/guide/vio" target="_blank" rel="noopener" className={`${btn("primary")} mt-3`}>Open the VIO portal ↗</a>
        )}
        {!state.done && state.step === 6 && vioTab && (
          <button type="button" className={`${btn("ghost")} mt-3`} onClick={() => void continueAsOps()}>Continue here as Ops</button>
        )}
        {!state.done && state.step === 6 && isOps && state.caseId && !pathname.startsWith(`/cases/${state.caseId}`) && (
          <Link to={`/cases/${state.caseId}`} className={`${btn("ghost")} mt-3`}>Open the case</Link>
        )}
        {!state.done && state.step === 7 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/track" className={btn("ghost")}>Open Track</Link>
            <Link to="/scenarios" className={btn("ghost")}>Open Scenarios</Link>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-grid pt-3">
          {state.done ? (
            <>
              <button type="button" className={btn("ghost")} onClick={() => dispatch({ type: "skip" })}>Close</button>
              <button type="button" className={btn("primary")} onClick={() => dispatch({ type: "restart" })}>Restart the guide</button>
            </>
          ) : (
            <>
              <span className="flex gap-2">
                <button type="button" className={btn("ghost")} disabled={state.step === 1} onClick={() => dispatch({ type: "back" })}>Back</button>
                <button type="button" className="px-2 text-[13px] text-steel hover:text-text" onClick={() => dispatch({ type: "skip" })}>Skip guide</button>
              </span>
              <span className="flex gap-2">
                {state.step > 1 && (
                  <button type="button" className="px-2 text-[13px] text-steel hover:text-text" onClick={() => dispatch({ type: "restart" })}>Restart</button>
                )}
                <button type="button" className={btn("primary")} onClick={() => dispatch({ type: "next" })}>{state.step === STEPS ? "Finish" : "Next"}</button>
              </span>
            </>
          )}
        </div>
      </section>
    </>
  );
}

/** /guide/vio (opened in a new tab by step 5): one-click sign-in as the VIO officer, then the VIO portal. */
export function GuideEnterVio() {
  const demo = useDemoAccounts();
  const enabled = demo?.demo_login === true;
  const { demoLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (demo === undefined || started.current) return;
    started.current = true;
    if (!enabled) {
      navigate("/login", { replace: true });
      return;
    }
    demoLogin("VIO")
      .then(() => navigate("/portal/vio", { replace: true }))
      .catch(() => setError("Could not open the VIO portal. Use “Enter as VIO officer (demo)” on the sign-in page."));
  }, [demo, enabled, demoLogin, navigate]);
  return error ? <p role="alert" className="text-err">{error} <Link to="/login" className="text-ion hover:underline">Sign in</Link></p>
    : <p className="text-steel">Opening the VIO portal…</p>;
}
