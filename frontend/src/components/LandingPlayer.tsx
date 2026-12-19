// Landing "See Bridger work": the Scenarios board + player (same components and reducer, no copy), default S02,
// autoplays once when scrolled into view, Replay, three quick chips. Reduced motion: the final state, no autoplay.
// If the player ever throws, the landing falls back to the loop video / orbit (see Landing.tsx).
import { Component, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useReducedMotion } from "../motion";
import { Board, useTabHidden } from "../pages/Scenarios";
import { ORDERED, delayBefore, derive, initialPlayer, playerReducer } from "../scenarios/player";
import { plainLine } from "../scenarios/plain";
import { BUTTON, buttonBase } from "./ui";

const CHIPS = [
  { id: "S02", label: "Fixed automatically" },
  { id: "S03", label: "Sent to VIO" },
  { id: "S13", label: "Hidden instruction ignored" },
] as const;

export class PlayerBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function LandingPlayer() {
  const reduced = useReducedMotion();
  const hidden = useTabHidden();
  const [id, setId] = useState<string>("S02");
  const sc = ORDERED.find((s) => s.id === id) ?? ORDERED[0];
  const [player, dispatch] = useReducer(playerReducer, sc.steps.length, (n) => initialPlayer(n, reduced));
  const started = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  // A new case loads at the start (final state under reduced motion) and plays if the replay already started.
  useLayoutEffect(() => {
    dispatch({ type: "load", total: sc.steps.length, instant: reduced });
    if (started.current && !reduced) dispatch({ type: "play" });
  }, [sc.id, sc.steps.length, reduced]);

  // Autoplay once, the first time the board is on screen.
  useEffect(() => {
    const el = box.current;
    if (reduced || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !started.current) {
        started.current = true;
        dispatch({ type: "play" });
        io.disconnect();
      }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);

  useEffect(() => {
    if (!player.playing || hidden) return;
    const t = window.setTimeout(() => dispatch({ type: "tick" }), delayBefore(sc.steps[player.pos], player.speed));
    return () => window.clearTimeout(t);
  }, [player.playing, player.pos, player.speed, hidden, sc.steps]);

  const view = useMemo(() => derive(sc, player.pos), [sc, player.pos]);
  const fresh = player.pos === 0 && !player.playing;
  const now = view.current ? plainLine(view.current, sc) : player.playing ? "Starting…" : "Press Play to watch it run.";
  const chip = `${buttonBase} ${BUTTON.ghost} !px-3 !py-1 text-[13px]`;

  return (
    <div ref={box} data-landing-player className="p-4 sm:p-8">
      <div className="flex flex-wrap items-center gap-2">
        {CHIPS.map((c) => (
          <button key={c.id} type="button" aria-pressed={id === c.id}
                  className={`${chip} ${id === c.id ? "!border-ion ring-1 ring-ion" : ""}`}
                  onClick={() => { started.current = true; setId(c.id); }}>
            {c.label}
          </button>
        ))}
        <Link to="/scenarios" className="ml-auto font-mono text-[12px] text-ion hover:underline">See all nine cases →</Link>
      </div>
      <h3 className="mt-4 text-[17px] font-medium text-text">{sc.title}</h3>
      <Board sc={sc} view={view} speed={player.speed} playing={player.playing && !hidden} reduced={reduced} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={`${buttonBase} ${BUTTON.primary}`} disabled={reduced}
                onClick={() => { started.current = true; dispatch({ type: "restart" }); }}>
          {fresh ? "Play" : "Replay"}
        </button>
        <p aria-live="polite" className="min-h-[2.75rem] min-w-0 flex-1 text-[14px] leading-snug text-steel line-clamp-2" data-landing-now>
          {view.finished ? `Done. ${sc.outcome.next}` : now}
        </p>
        <span className="font-mono text-[12px] text-steel">Step {player.pos} of {player.total}</span>
      </div>
    </div>
  );
}
