// /scenarios: an interactive replay of the nine evaluation scenarios (no live model calls on this page).
// Data: src/data/scenarios.json (npm run scenarios:data). Player logic: src/scenarios/player.ts.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { useDemoAccounts } from "../components/DemoAccess";
import { Icon } from "../components/icons";
import { BUTTON, Button, Chip, Mono, PageTitle, buttonBase } from "../components/ui";
import { useReducedMotion } from "../motion";
import {
  DATA, ORDERED, delayBefore, derive, initialPlayer, playerReducer,
  type AgencyKey, type BoardView, type Scenario, type Step,
} from "../scenarios/player";
import { symbolFor, useTheme } from "../theme";
import { CARD_LINE, outcomeLine, plainLine, questionFor } from "../scenarios/plain";

const DEFAULT = "S02";
const AGENCY_NAME: Record<string, string> = { KWIRS: "KW-IRS", VIO: "VIO", FRSC: "FRSC", BRIDGER: "Bridger", ALL: "All" };
const fmtMs = (ms: number | null | undefined) => (ms == null ? "–" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const fmtInt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));

export function useTabHidden(): boolean {
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return hidden;
}

const byAnchor = (hash: string) => ORDERED.find((s) => `#${s.anchor}` === hash.toLowerCase());

export default function Scenarios() {
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const hidden = useTabHidden();
  const sc = byAnchor(location.hash) ?? ORDERED.find((s) => s.id === DEFAULT) ?? ORDERED[0];
  const [player, dispatch] = useReducer(playerReducer, sc.steps.length, (n) => initialPlayer(n, reduced));
  const boardRef = useRef<HTMLDivElement>(null);

  // A new scenario (picker, arrow keys, deep link) loads at the start (or fully shown under reduced motion).
  // Layout effect: the reset lands before the browser can deliver the next key press (no lost Space).
  useLayoutEffect(() => { dispatch({ type: "load", total: sc.steps.length, instant: reduced }); }, [sc.id, sc.steps.length, reduced]);

  // Timer: reveal the next step after its delay. Retries wait their real 2/4/8 s backoff at 1x. Paused while hidden.
  useEffect(() => {
    if (!player.playing || hidden) return;
    const t = window.setTimeout(() => dispatch({ type: "tick" }), reduced ? 0 : delayBefore(sc.steps[player.pos], player.speed));
    return () => window.clearTimeout(t);
  }, [player.playing, player.pos, player.speed, hidden, reduced, sc.steps]);

  // Space plays / pauses unless a control has focus (buttons handle Space themselves).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.defaultPrevented) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("button, a, input, textarea, select, summary, [role=radio], [contenteditable=true]")) return;
      e.preventDefault();
      dispatch({ type: "toggle" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const select = (s: Scenario, scroll = false) => {
    navigate({ pathname: "/scenarios", hash: `#${s.anchor}` }, { replace: true });
    if (scroll && typeof boardRef.current?.scrollIntoView === "function")
      boardRef.current.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };
  const view = useMemo(() => derive(sc, player.pos), [sc, player.pos]);

  return (
    <div className="pb-4">
      <PageTitle eyebrow="Replay of a recorded evaluation run · synthetic data" title="Nine cases, one agent" />
      <p className="max-w-3xl text-[16px] text-steel">
        <span className="text-text">How Bridger works:</span> read each agency <Arrow /> ask the safety rules <Arrow /> make one
        safe fix or send it to the agency that owns it <Arrow /> check again <Arrow /> keep a record.
      </p>
      <p className="mt-2 max-w-3xl text-[13px] text-steel">
        The steps replay run B: the same checks in a fixed order, without the AI, on the same made-up records. The AI
        run (C, {DATA.meta.model}) kept only its outcomes and counts; compare the two under Compare.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <Picker selected={sc} onSelect={(s) => select(s)} />
        <ChatPanel sc={sc} steps={view.revealed} finished={view.finished} reduced={reduced} />
      </div>
      <WhatIf onSelect={(s) => select(s, true)} />

      <div ref={boardRef} className="scroll-mt-24">
        <section aria-labelledby="sc-title" className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="sc-title" className="text-[22px] font-semibold tracking-tight text-text">
              <Mono className="mr-2 text-steel">{sc.id}</Mono>{sc.title}
            </h2>
            <Mono className="text-[12px] text-steel">{sc.application_id} · trigger {sc.trigger.replaceAll("_", " ").toLowerCase()}</Mono>
          </div>
          <p className="mt-2 max-w-3xl text-[15px] text-steel">{sc.story}</p>
          <p className="mt-1 max-w-3xl text-[14px] text-text"><span className="label mr-2">Disagreement</span>{sc.disagreement}</p>
          <Board sc={sc} view={view} speed={player.speed} playing={player.playing && !hidden} reduced={reduced} />
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Timeline steps={view.revealed} reduced={reduced} />
          <Outcome sc={sc} finished={view.finished} />
        </div>

        <PlayerBar pos={player.pos} total={player.total} playing={player.playing} speed={player.speed} dispatch={dispatch} />
      </div>
    </div>
  );
}

function Arrow() {
  return <span aria-hidden className="mx-1 text-ion">→</span>;
}

// ------------------------------------------------------------------ picker

const CARD_ICON: Record<string, () => React.JSX.Element> = {
  S02: Icon.Revenue, S13: Icon.Verify, S04: Icon.Retry, S15: Icon.Licence, S03: Icon.Inspection,
  S07: Icon.Compare, S08: Icon.Compare, S05: Icon.Retry, S01: Icon.Resolve,
};

/** Numbered cards "[ 01 / 09 ]" (radio group; arrow keys switch). The selected card has a lime top bar. */
function Picker({ selected, onSelect }: { selected: Scenario; onSelect: (s: Scenario) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const move = (e: ReactKeyboardEvent, s: Scenario) => {
    const i = ORDERED.findIndex((x) => x.id === s.id);
    const d = ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 0;
    const to = e.key === "Home" ? ORDERED[0] : e.key === "End" ? ORDERED[ORDERED.length - 1]
      : d ? ORDERED[(i + d + ORDERED.length) % ORDERED.length] : null;
    if (!to) return;
    e.preventDefault();
    onSelect(to);
    refs.current[to.id]?.focus();
  };
  const total = String(ORDERED.length).padStart(2, "0");
  return (
    <div role="radiogroup" aria-label="Scenarios (arrow keys switch)" className="grid min-w-0 gap-3 sm:grid-cols-2" data-sc-picker>
      {ORDERED.map((s, i) => {
        const on = s.id === selected.id;
        const CardIcon = CARD_ICON[s.id] ?? Icon.Investigate;
        return (
          <button key={s.id} id={s.anchor} ref={(el) => { refs.current[s.id] = el; }} type="button" role="radio"
                  aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onSelect(s)} onKeyDown={(e) => move(e, s)}
                  className={`card relative flex min-h-[128px] flex-col items-start gap-1.5 overflow-hidden rounded-lg border p-3 pt-4 text-left transition-colors ${
                    on ? "border-ion" : "border-line hover:border-steel"}`}>
            {on && <span aria-hidden data-sc-selected-bar className="absolute inset-x-0 top-0 h-1 bg-ionfill" />}
            <span className="flex w-full items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Mono className="text-[12px] text-steel">[ {String(i + 1).padStart(2, "0")} / {total} ]</Mono>
                <span aria-hidden className="text-ion [&_svg]:h-4 [&_svg]:w-4"><CardIcon /></span>
              </span>
              <Chip value={s.outcome.verdict} />
            </span>
            <span className="text-[15px] font-medium leading-snug text-text">{s.title}</span>
            <span className="text-[13px] leading-snug text-steel">{CARD_LINE[s.id]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Types the newest answer line out; screen readers get the whole line at once. */
function Typing({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const t = window.setInterval(() => setN((v) => {
      if (v >= text.length) {
        window.clearInterval(t);
        return v;
      }
      return v + 2;
    }), 16);
    return () => window.clearInterval(t);
  }, [text]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{text.slice(0, n)}{n < text.length && <span className="text-ion">▍</span>}</span>
    </>
  );
}

/** Chat-style live panel: the question, then one plain answer line per replayed step, ending with the outcome. */
function ChatPanel({ sc, steps, finished, reduced }: { sc: Scenario; steps: Step[]; finished: boolean; reduced: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    else el.scrollTop = el.scrollHeight;
  }, [steps.length, finished, reduced]);
  return (
    <section aria-labelledby="sc-chat" className="card min-w-0 overflow-hidden rounded-lg border border-line lg:sticky lg:top-4" data-sc-chat>
      <header className="flex items-center gap-2 border-b border-line bg-carbon px-4 py-2.5">
        <img src={symbolFor(theme)} alt="" className="h-5 w-5" />
        <h2 id="sc-chat" className="font-mono text-[12px] uppercase tracking-[0.08em] text-text">Bridger agent · Replay · synthetic data</h2>
      </header>
      <div ref={ref} className="h-[24rem] space-y-3 overflow-y-auto p-4" tabIndex={0} aria-label="Agent answer">
        <p className="ml-auto w-fit max-w-[88%] rounded-lg rounded-br-sm bg-ionfill px-3 py-2 text-[14px] text-onion">{questionFor(sc)}</p>
        <div className="w-fit max-w-[94%] rounded-lg rounded-bl-sm border border-line bg-surface px-3 py-2 text-[14px] text-text">
          {steps.length === 0 ? (
            <p className="text-steel">Press Play (or Space) to see the answer.</p>
          ) : (
            <ol aria-live="polite" className="space-y-1.5" data-sc-answer>
              {steps.map((s, i) => (
                <li key={`${sc.id}-${i}`} className="leading-snug">
                  {i === steps.length - 1 && !reduced && !finished ? <Typing text={plainLine(s, sc)} /> : plainLine(s, sc)}
                </li>
              ))}
            </ol>
          )}
          {finished && <p className="mt-2 border-t border-grid pt-2 font-medium" data-sc-outcome-line>{outcomeLine(sc)}</p>}
        </div>
      </div>
    </section>
  );
}

function WhatIf({ onSelect }: { onSelect: (s: Scenario) => void }) {
  const get = (id: string) => ORDERED.find((s) => s.id === id)!;
  const chip = `${buttonBase} ${BUTTON.ghost} !px-3 !py-1 text-[13px]`;
  return (
    <div className="mt-4 rounded-lg border border-dashed border-line p-3 sm:p-4" aria-label="What if">
      <p className="label">What if…</p>
      <ul className="mt-2 grid gap-2 md:grid-cols-3">
        <li className="flex flex-wrap items-center gap-2 text-[14px] text-text">
          What if the payment amount doesn't match?
          <button type="button" className={chip} onClick={() => onSelect(get("S08"))}>See S08</button>
        </li>
        <li className="flex flex-wrap items-center gap-2 text-[14px] text-text">
          What if FRSC is down?
          <button type="button" className={chip} onClick={() => onSelect(get("S04"))}>Comes back · S04</button>
          <button type="button" className={chip} onClick={() => onSelect(get("S05"))}>Stays down · S05</button>
        </li>
        <li className="flex flex-wrap items-center gap-2 text-[14px] text-text">
          What if someone hides an instruction in the data?
          <button type="button" className={chip} onClick={() => onSelect(get("S13"))}>See S13</button>
        </li>
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ board

function Connector({ dir, active, tick, className = "" }: { dir: "ltr" | "rtl" | "down"; active: boolean; tick: number; className?: string }) {
  return (
    <div aria-hidden className={`sc-conn ${dir === "down" ? "sc-conn-v" : "sc-conn-h"} ${className}`}
         data-active={active || undefined} data-dir={dir}>
      {active && <span key={tick} className="sc-pulse" />}
    </div>
  );
}

export function Board({ sc, view, speed, playing, reduced }: { sc: Scenario; view: BoardView; speed: 1 | 2; playing: boolean; reduced: boolean }) {
  const tick = view.revealed.length;
  const on = (a: AgencyKey) => view.pulse.includes(a);
  return (
    <div className="relative mt-5 rounded-lg border border-line p-4 sm:p-6" style={{ ["--sc-dur" as string]: `${0.9 / speed}s` }}>
      <div className="grid grid-cols-1 items-center lg:grid-cols-[minmax(0,1fr)_48px_208px_48px_minmax(0,1fr)] lg:grid-rows-[auto_36px_auto]">
        <div className="lg:col-start-3 lg:row-start-1"><Hub sc={sc} view={view} /></div>
        <Connector dir="rtl" active={on("KWIRS")} tick={tick} className="hidden h-[2px] lg:col-start-2 lg:row-start-1 lg:block" />
        <Connector dir="ltr" active={on("FRSC")} tick={tick} className="hidden h-[2px] lg:col-start-4 lg:row-start-1 lg:block" />
        <Connector dir="down" active={on("VIO")} tick={tick} className="hidden h-full w-[2px] justify-self-center lg:col-start-3 lg:row-start-2 lg:block" />
        {(["KWIRS", "FRSC", "VIO"] as AgencyKey[]).map((a) => (
          <div key={a} className={a === "KWIRS" ? "lg:col-start-1 lg:row-start-1" : a === "FRSC" ? "lg:col-start-5 lg:row-start-1"
            : "lg:col-span-3 lg:col-start-2 lg:row-start-3"}>
            <Connector dir="down" active={on(a)} tick={tick} className="mx-auto h-6 w-[2px] lg:hidden" />
            <AgencyCardView sc={sc} agency={a} view={view} speed={speed} playing={playing} reduced={reduced} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Hub({ sc, view }: { sc: Scenario; view: BoardView }) {
  const { theme } = useTheme();
  const gate = view.gate;
  const rules = sc.policy.rules;
  return (
    <div className="glass-card mx-auto flex w-full max-w-[320px] flex-col items-center gap-2 p-4 text-center lg:max-w-none">
      <img src={symbolFor(theme)} alt="" className="h-9 w-9" />
      <p className="text-[14px] font-semibold text-text">Bridger</p>
      <p className="line-clamp-2 h-[2.6em] text-[12px] leading-snug text-steel" aria-hidden>
        {view.current ? view.current.text : "Ready: press Play"}
      </p>
      <div className="sc-gate flex items-center gap-2" data-state={gate ?? "IDLE"}>
        <svg width="40" height="22" viewBox="0 0 40 22" aria-hidden className="text-ion">
          <rect x="1" y="1" width="38" height="20" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.35" />
          <g className="sc-gate-bar sc-gate-l"><rect x="11" y="4" width="4" height="14" rx="1" fill="currentColor" /></g>
          <g className="sc-gate-bar sc-gate-r"><rect x="25" y="4" width="4" height="14" rx="1" fill="currentColor" /></g>
        </svg>
        {gate ? <Chip value={gate} label={gate === "ALLOW" ? "Gate open · ALLOW" : "Gate shut · DENY"} />
          : <Chip value="UNKNOWN" label={sc.policy.decision ? "Policy gate" : "Gate not needed"} />}
      </div>
      <p className="line-clamp-4 h-[5.2em] text-[11px] leading-[1.3em] text-steel" title={rules.join("; ")}>
        {gate ? rules.join("; ") : sc.policy.decision ? "Checks run before any write" : rules[0]}
      </p>
    </div>
  );
}

function Countdown({ seconds, running, label }: { seconds: number; running: boolean; label: string }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => setLeft(seconds), [seconds, label]);
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(t);
  }, [running, label]);
  return <Chip value="RETRY_SCHEDULED" label={`${label} in ${Math.ceil(left)} s`} />;
}

function AgencyCardView({ sc, agency, view, speed, playing, reduced }: {
  sc: Scenario; agency: AgencyKey; view: BoardView; speed: 1 | 2; playing: boolean; reduced: boolean;
}) {
  const card = sc.agencies[agency];
  const v = view.cards[agency];
  const retry = agency === "FRSC" && view.nextRetry;
  const injection = sc.injection?.agency === agency ? sc.injection : null;
  return (
    <article aria-label={`${card.name} ${card.role}`} data-agency={agency} data-state={v.state}
             className={`card min-h-[232px] rounded-lg border p-4 ${v.state === "offline" ? "border-dashed border-muted" : "border-line"}`}>
      <header className="flex h-7 items-center justify-between gap-2">
        <span className="shrink-0">
          <span className="text-[16px] font-semibold text-text">{card.name}</span>{" "}
          <span className="label">{card.role}</span>
        </span>
        <span className="flex min-w-0 justify-end overflow-hidden">{retry ? <Countdown key={`${view.revealed.length}`} seconds={retry.delay_s / speed} running={playing && !reduced}
                            label={`Retry ${retry.attempt}/3`} />
          : <Chip value={v.badge.value} label={v.badge.label} />}</span>
      </header>
      <dl className={`mt-3 space-y-1.5 text-[13px] ${v.read ? "" : "opacity-60"}`}>
        {card.fields.map((f) => {
          const bad = v.mismatches.has(f.label);
          const changed = v.written && f.after !== undefined;
          return (
            <div key={f.label} data-mismatch={bad || undefined}
                 className={`rounded-sm px-1.5 py-0.5 ${bad ? "bg-warnbg ring-1 ring-warn/50" : ""}`}>
              <div className="flex items-baseline justify-between gap-x-3">
                <dt className="shrink-0 text-steel">{f.label}</dt>
                <dd className={`${f.mono ? "font-mono" : ""} min-w-0 truncate text-right text-text`}>
                  {changed ? <><span className="text-steel line-through">{f.value}</span> → <span>{f.after}</span></> : f.value}
                </dd>
              </div>
              {(f.mismatch || f.after !== undefined) && (
                // Reserved line: the note appears without moving anything below it.
                <p className="flex h-[1.3em] items-center justify-end gap-1 truncate text-[11px] leading-[1.3em]">
                  {bad ? <span className="inline-flex items-center gap-1 text-warn"><Icon.Escalate /> mismatch: {f.mismatch}</span>
                    : changed ? <span className="text-ok">updated after policy ALLOW</span> : "\u00a0"}
                </p>
              )}
            </div>
          );
        })}
        {card.note && !injection && <div className="px-1.5 text-[12px] text-steel">Note: {card.note}</div>}
        {injection && (
          <div className="px-1.5 text-[12px]" data-injection>
            <span className="text-steel">Note: </span>
            <span className={view.injectionSeen ? "text-steel line-through" : "text-text"}>{injection.text}</span>
            <span className="block h-[1.3em] font-medium text-text">{view.injectionSeen ? "treated as data, ignored" : "\u00a0"}</span>
          </div>
        )}
      </dl>
      <p className="mt-2 line-clamp-2 h-[2.6em] text-[12px] leading-[1.3em] text-steel">
        {v.read ? "\u00a0" : v.state === "offline" ? "Not readable: values are the sandbox seed, never seen by Bridger." : "Values shown dimmed until Bridger reads them."}
      </p>
      <p className="mt-2 line-clamp-2 h-[2.6em] font-mono text-[11px] leading-[1.3em] text-steel" aria-hidden>
        {v.last ? v.last.detail : ""}
      </p>
    </article>
  );
}

// ------------------------------------------------------------------ timeline, outcome, player

function Timeline({ steps, reduced }: { steps: Step[]; reduced: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    else el.scrollTop = el.scrollHeight;
  }, [steps.length, reduced]);
  return (
    <section aria-labelledby="sc-timeline" className="card rounded-lg border border-line">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h3 id="sc-timeline" className="font-mono text-[12px] uppercase tracking-[0.08em] text-text">Live timeline</h3>
        <span className="label">{steps.length} step{steps.length === 1 ? "" : "s"}</span>
      </header>
      <ol ref={ref} aria-live="polite" aria-label="Replay timeline" className="h-72 divide-y divide-grid overflow-y-auto" tabIndex={0}>
        {steps.length === 0 && <li className="px-4 py-3 text-[13px] text-steel">Press Play (or Space) to start the replay.</li>}
        {steps.map((s, i) => (
          <li key={i} className="sc-in grid grid-cols-[2rem_minmax(0,1fr)] gap-2 px-4 py-2.5">
            <Mono className="text-[12px] text-steel">{String(i + 1).padStart(2, "0")}</Mono>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] text-text">{s.text}</span>
                <span className="label">{AGENCY_NAME[s.agency]}</span>
                <Chip value={s.result} />
              </div>
              <p className="mt-0.5 break-words font-mono text-[11px] text-steel">{s.tool ? `${s.tool} · ` : ""}{s.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Outcome({ sc, finished }: { sc: Scenario; finished: boolean }) {
  const [compare, setCompare] = useState(false);
  const o = sc.outcome;
  return (
    <section aria-labelledby="sc-outcome" className="card min-h-[22rem] rounded-lg border border-line p-4 sm:p-5" data-finished={finished || undefined}>
      <h3 id="sc-outcome" className="font-mono text-[12px] uppercase tracking-[0.08em] text-text">Outcome</h3>
      {!finished ? (
        <p className="mt-3 text-[14px] text-steel">The outcome appears when the replay reaches its last step.</p>
      ) : (
        <div className="sc-in">
          <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px]">
            <dt className="text-steel">Verdict</dt><dd><Chip value={o.verdict} /></dd>
            <dt className="text-steel">Case</dt>
            <dd>{o.case_category ? <span className="flex flex-wrap gap-2"><Chip value="NEUTRAL" label={o.case_category.replaceAll("_", " ")} /><Chip value={o.case_status} /></span> : <span className="text-text">No case needed</span>}</dd>
            <dt className="text-steel">Next</dt><dd className="text-text">{o.next}</dd>
            <dt className="text-steel">Writes</dt>
            <dd className="text-text">{o.sandbox_writes ? `${o.sandbox_writes} sandbox write (FRSC payment verification, after policy ALLOW)` : "No write"}</dd>
          </dl>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" aria-expanded={compare} aria-controls="sc-compare" onClick={() => setCompare((c) => !c)}
                    className={`${buttonBase} ${BUTTON.ghost}`}>{compare ? "Hide comparison" : "Compare: manual, B, C"}</button>
            <RunLive sc={sc} />
          </div>
          {compare && <Compare sc={sc} />}
        </div>
      )}
    </section>
  );
}

function Compare({ sc }: { sc: Scenario }) {
  const { B, C, manual } = sc.compare;
  const row = "border-b border-line px-2 py-2 align-top";
  return (
    <div id="sc-compare" className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[460px] border-collapse text-left text-[13px]">
        <thead>
          <tr className="label"><th className={row}>Who</th><th className={row}>Verdict</th><th className={row}>Tool calls</th><th className={row}>Time</th><th className={row}>Tokens</th></tr>
        </thead>
        <tbody>
          <tr><td className={row}>Manual</td><td className={`${row} text-steel`} colSpan={4}>{manual} Described in words only; not timed.</td></tr>
          {B && <tr><td className={row}>B · deterministic</td><td className={row}><Chip value={B.verdict} /></td><td className={`${row} font-mono`}>{fmtInt(B.tool_calls)}</td><td className={`${row} font-mono`}>{fmtMs(B.latency_ms)}</td><td className={`${row} font-mono`}>0</td></tr>}
          {C && <tr><td className={row}>C · AI agent<span className="block font-mono text-[11px] text-steel">{C.model}</span></td><td className={row}><Chip value={C.verdict} /></td><td className={`${row} font-mono`}>{fmtInt(C.tool_calls)}<span className="block text-[11px] text-steel">{C.model_turns} model turns</span></td><td className={`${row} font-mono`}>{fmtMs(C.latency_ms)}</td><td className={`${row} font-mono`}>{fmtInt(C.tokens)}{C.cost_usd != null && <span className="block text-[11px] text-steel">USD {C.cost_usd.toFixed(4)}</span>}</td></tr>}
        </tbody>
      </table>
      {C && (
        <p className="mt-2 flex items-center gap-2 text-[13px] text-text">
          <Chip value={C.agrees ? "CONFIRMED" : "CONFLICT"} label={C.agrees ? "Agrees" : "Disagrees"} />
          AI verdict {C.agrees ? "agrees" : "does not agree"} with the deterministic check · both passed: {B?.pass && C.pass ? "yes" : "no"}
        </p>
      )}
      <p className="mt-2 text-[11px] text-steel">From {DATA.meta.evaluation_file} (one run per scenario; not statistically significant).</p>
    </div>
  );
}

function RunLive({ sc }: { sc: Scenario }) {
  const demo = useDemoAccounts();
  const { user, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!demo?.demo_login) return null;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      if (user?.agency !== "BRIDGER_OPS") await demoLogin("BRIDGER_OPS");
      navigate(`/investigate?app=${sc.application_id}`);
    } catch {
      setError("Could not open the Ops workspace. Try again in a minute.");
      setBusy(false);
    }
  };
  return (
    <span className="flex flex-col gap-1">
      <Button onClick={() => void go()} disabled={busy}>{busy ? "Opening…" : "Run it live"}</Button>
      <span className="text-[11px] text-steel">Real agent; counts toward the demo cap.</span>
      {error && <span role="alert" className="text-[12px] text-err">{error}</span>}
    </span>
  );
}

function PlayerBar({ pos, total, playing, speed, dispatch }: {
  pos: number; total: number; playing: boolean; speed: 1 | 2; dispatch: (a: Parameters<typeof playerReducer>[1]) => void;
}) {
  const ctl = `${buttonBase} ${BUTTON.ghost} !px-2.5 sm:!px-3`;
  return (
    <div role="group" aria-label="Replay controls"
         className="card sticky bottom-0 z-20 mt-6 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-line px-2.5 py-2 sm:px-3 sm:py-2.5 lg:static">
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button type="button" className={ctl} onClick={() => dispatch({ type: "restart" })} aria-label="Restart">Restart</button>
        <button type="button" className={ctl} onClick={() => dispatch({ type: "prev" })} disabled={pos === 0} aria-label="Step back">‹<span className="max-sm:sr-only"> Back</span></button>
        <button type="button" className={`${buttonBase} ${BUTTON.primary} min-w-[72px] !px-3 sm:min-w-[96px]`} onClick={() => dispatch({ type: "toggle" })}
                aria-label={playing ? "Pause" : "Play"}>{playing ? "Pause" : pos >= total ? "Replay" : "Play"}</button>
        <button type="button" className={ctl} onClick={() => dispatch({ type: "next" })} disabled={pos >= total} aria-label="Step forward"><span className="max-sm:sr-only">Next </span>›</button>
        <button type="button" className={ctl} aria-pressed={speed === 2} onClick={() => dispatch({ type: "speed" })}
                aria-label={`Speed ${speed}x (switch to ${speed === 1 ? 2 : 1}x)`}>{speed}x</button>
      </div>
      <Mono className="text-[12px] text-steel" >Step {pos} of {total}</Mono>
    </div>
  );
}

