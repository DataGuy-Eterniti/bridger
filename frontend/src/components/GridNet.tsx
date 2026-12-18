// Soft lime/teal glow + grid-net background (original drawing): a 32 px square grid with dots at intersections, faded by a radial
// mask (index.css .grid-net), a few ion "+" crosshairs on intersections, and small ion pulses travelling slowly
// along grid lines. Sits behind content (z-0, pointer-events none, aria-hidden). Pulses stop under
// prefers-reduced-motion (CSS animations are disabled there).

const CELL = 32;
const CROSSES = [[3, 2], [9, 4], [17, 1], [26, 5], [31, 3], [13, 8]];
const PULSES_X = [{ row: 3, dur: "16s", delay: "0s" }, { row: 7, dur: "21s", delay: "-8s" }];
const PULSES_Y = [{ col: 21, dur: "14s", delay: "-4s" }];

export default function GridNet({ id, faint = false }: { id: string; faint?: boolean }) {
  return (
    <>
    <div aria-hidden className={`glow ${faint ? "faint" : ""}`} />
    <div aria-hidden className={`grid-net ${faint ? "faint" : ""}`}>
      <svg width="100%" height="100%" className="absolute inset-0">
        <defs>
          <pattern id={`${id}-cell`} width={CELL} height={CELL} patternUnits="userSpaceOnUse">
            <path d={`M ${CELL} 0 H 0 V ${CELL}`} fill="none" style={{ stroke: "var(--lines)" }} strokeWidth="1" />
            <circle cx="0.5" cy="0.5" r="1.1" style={{ fill: "var(--lines)" }} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id}-cell)`} />
        {CROSSES.map(([cx, cy]) => (
          <g key={`${cx}-${cy}`} style={{ stroke: "var(--cross)" }} strokeWidth="1">
            <line x1={cx * CELL - 5} y1={cy * CELL} x2={cx * CELL + 5} y2={cy * CELL} />
            <line x1={cx * CELL} y1={cy * CELL - 5} x2={cx * CELL} y2={cy * CELL + 5} />
          </g>
        ))}
      </svg>
      {PULSES_X.map((p) => (
        <div key={`x${p.row}`} className="travel-x absolute inset-x-0" style={{ top: p.row * CELL - 1, height: 3, ["--dur" as string]: p.dur, animationDelay: p.delay }}>
          <span className="block h-[3px] w-10 rounded-full" style={{ background: "linear-gradient(90deg, transparent, var(--pulse))" }} />
        </div>
      ))}
      {PULSES_Y.map((p) => (
        <div key={`y${p.col}`} className="travel-y absolute inset-y-0" style={{ left: p.col * CELL - 1, width: 3, ["--dur" as string]: p.dur, animationDelay: p.delay }}>
          <span className="block h-10 w-[3px] rounded-full" style={{ background: "linear-gradient(180deg, transparent, var(--pulse))" }} />
        </div>
      ))}
    </div>
    </>
  );
}
