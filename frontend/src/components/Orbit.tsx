import { useParallax } from "../motion";
import { symbolFor, useTheme } from "../theme";

// Orbit diagram (original artwork, M6g motion inspired by mission-control dashboards): Bridger's mark at the centre,
// three simulated agencies on fixed nodes. The outer ticked ring turns slowly (90 s), the dotted middle ring turns the
// other way (120 s), the hub ring breathes, and small lime pulses travel along each connector from agency to hub,
// staggered, with a brief hub glow on arrival. Transform/opacity only; static under prefers-reduced-motion and paused
// while the tab is hidden (index.css). Node cards are HTML sized to their content (no clipped labels) and scale with
// the orbit through container units, so they stay inside its bounds from phone to desktop width.

type Status = "UP" | "UNAVAILABLE" | "UNKNOWN";

const C = 220;
const R = 150;
const HUB = 46;
const NODES = [
  { id: "KWIRS", label: "KW-IRS", role: "REVENUE", angle: -90, delay: "0s" },
  { id: "VIO", label: "VIO", role: "COMPETENCY", angle: 35, delay: "2s" },
  { id: "FRSC", label: "FRSC", role: "LICENSING", angle: 145, delay: "4s" },
].map((n) => {
  const a = (n.angle * Math.PI) / 180;
  return { ...n, x: C + R * Math.cos(a), y: C + R * Math.sin(a) };
});

const STATUS_TEXT: Record<Status, string> = { UP: "UP", UNAVAILABLE: "DOWN", UNKNOWN: "UNKNOWN" };
const pct = (v: number) => `${((v / 440) * 100).toFixed(3)}%`;

export default function Orbit({ statuses = {} }: { statuses?: Record<string, Status> }) {
  const { theme } = useTheme();
  const parallax = useParallax<HTMLDivElement>(8);
  return (
    <div ref={parallax} data-orbit className="orbit relative mx-auto aspect-square w-full max-w-[440px]" role="img"
         aria-label={`Bridger coordinating three simulated agencies: ${NODES.map((n) => `${n.label} ${statuses[n.id] ?? "status unknown"}`).join(", ")}`}>
      <svg viewBox="0 0 440 440" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        <defs>
          <radialGradient id="orbit-hub-glow">
            <stop offset="0%" style={{ stopColor: "var(--ion-fill)" }} stopOpacity="0.75" />
            <stop offset="100%" style={{ stopColor: "var(--ion-fill)" }} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* outer ticked ring: slow turn */}
        <g className="orbit-outer">
          <circle cx={C} cy={C} r={205} fill="none" style={{ stroke: "var(--grid)" }} />
          {Array.from({ length: 48 }, (_, i) => {
            const a = (i / 48) * Math.PI * 2;
            const r2 = i % 4 === 0 ? 213 : 209;
            return <line key={i} x1={C + 205 * Math.cos(a)} y1={C + 205 * Math.sin(a)} x2={C + r2 * Math.cos(a)} y2={C + r2 * Math.sin(a)} style={{ stroke: "var(--lines)" }} />;
          })}
        </g>
        {/* dotted middle ring: counter-turn */}
        <g className="orbit-mid">
          <circle cx={C} cy={C} r={R} fill="none" style={{ stroke: "var(--lines)" }} strokeDasharray="2 6" />
        </g>
        <circle cx={C} cy={C} r={70} fill="none" style={{ stroke: "var(--grid)" }} />

        {/* connectors and travelling pulses (agency -> hub) */}
        {NODES.map((n) => {
          const dx = n.x - C, dy = n.y - C;
          const k = HUB / R;
          return (
            <g key={n.id}>
              <line x1={C + dx * k} y1={C + dy * k} x2={n.x} y2={n.y} style={{ stroke: "var(--ion)" }} strokeOpacity="0.4" strokeDasharray="3 5" />
              <circle cx={C} cy={C} r="3.5" className="orbit-pulse" data-orbit-pulse
                      style={{ fill: "var(--ion-fill)", stroke: "var(--ion)", strokeWidth: 1, animationDelay: n.delay,
                               ["--x0" as string]: `${dx.toFixed(1)}px`, ["--y0" as string]: `${dy.toFixed(1)}px`,
                               ["--x1" as string]: `${(dx * k).toFixed(1)}px`, ["--y1" as string]: `${(dy * k).toFixed(1)}px` }} />
            </g>
          );
        })}

        {/* hub: glow on arrival, breathing ring, Bridger mark */}
        <circle cx={C} cy={C} r={74} fill="url(#orbit-hub-glow)" className="orbit-hub-glow" />
        <circle cx={C} cy={C} r={HUB} className="orbit-hub" style={{ fill: "var(--surface)", stroke: "var(--ion)" }} strokeOpacity="0.7" />
        <image href={symbolFor(theme)} x={C - 20} y={C - 25} width="40" height="50" />
      </svg>

      {NODES.map((n) => {
        const status = (statuses[n.id] as Status | undefined) ?? "UNKNOWN";
        return (
          <div key={n.id} data-orbit-node data-status={status} className="orbit-node" style={{ left: pct(n.x), top: pct(n.y) }}>
            <span className="orbit-node-title">{n.label}</span>
            <span data-orbit-label className="orbit-node-status">
              <i aria-hidden className="orbit-dot" />
              {STATUS_TEXT[status]} · {n.role}
            </span>
          </div>
        );
      })}
    </div>
  );
}
