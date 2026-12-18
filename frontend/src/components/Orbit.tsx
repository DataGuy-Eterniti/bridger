import { symbolFor, useTheme } from "../theme";

// Orbit diagram (original artwork): Bridger's mark at the centre, three agency nodes on a slowly rotating ring.
// Labels counter-rotate so they stay upright. Motion is disabled under prefers-reduced-motion (see index.css).

type Status = "UP" | "UNAVAILABLE" | "UNKNOWN";

const NODES = [
  { id: "KWIRS", label: "KW-IRS", role: "Revenue", angle: -90 },
  { id: "VIO", label: "VIO", role: "Competency", angle: 30 },
  { id: "FRSC", label: "FRSC", role: "Licensing", angle: 150 },
];
const C = 220;
const R = 150;

const STATUS_FILL: Record<Status, string> = { UP: "var(--ok)", UNAVAILABLE: "var(--muted)", UNKNOWN: "var(--muted)" };

export default function Orbit({ statuses = {} }: { statuses?: Record<string, Status> }) {
  const { theme } = useTheme();
  return (
    <svg viewBox="0 0 440 440" className="h-auto w-full max-w-[440px]" role="img"
         aria-label={`Bridger coordinating three simulated agencies: ${NODES.map((n) => `${n.label} ${statuses[n.id] ?? "status unknown"}`).join(", ")}`}>
      {/* rings */}
      {[70, R, 205].map((r, i) => (
        <circle key={r} cx={C} cy={C} r={r} fill="none" style={{ stroke: i === 1 ? "var(--lines)" : "var(--grid)" }} strokeDasharray={i === 1 ? "2 6" : undefined} />
      ))}
      {/* tick marks on the outer ring */}
      {Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2;
        const r1 = 205, r2 = i % 4 === 0 ? 213 : 209;
        return <line key={i} x1={C + r1 * Math.cos(a)} y1={C + r1 * Math.sin(a)} x2={C + r2 * Math.cos(a)} y2={C + r2 * Math.sin(a)} style={{ stroke: "var(--lines)" }} />;
      })}

      <g className="orbit-spin">
        {NODES.map((n) => {
          const a = (n.angle * Math.PI) / 180;
          const x = C + R * Math.cos(a);
          const y = C + R * Math.sin(a);
          const status = statuses[n.id] ?? "UNKNOWN";
          return (
            <g key={n.id}>
              <line x1={C} y1={C} x2={x} y2={y} style={{ stroke: "var(--ion)" }} strokeOpacity="0.4" strokeDasharray="3 5" />
              <circle cx={(C + x) / 2} cy={(C + y) / 2} r="2" style={{ fill: "var(--ion-fill)" }} className="blink" />
              <g className="orbit-counter">
                <rect x={x - 46} y={y - 26} width="92" height="52" rx="8"
                      style={{ fill: "var(--surface)", stroke: status === "UP" ? "var(--lines)" : "var(--muted)" }}
                      strokeDasharray={status === "UP" ? undefined : "3 3"} />
                <text x={x} y={y - 7} textAnchor="middle" style={{ fill: "var(--text)" }} fontFamily="IBM Plex Mono, monospace" fontSize="12" fontWeight="500">{n.label}</text>
                <rect x={x - 28} y={y + 5} width="6" height="6" style={{ fill: STATUS_FILL[status] }} />
                <text x={x - 18} y={y + 11} style={{ fill: "var(--secondary)" }} fontFamily="IBM Plex Mono, monospace" fontSize="9.5">{status === "UP" ? "UP" : status === "UNAVAILABLE" ? "DOWN" : "—"} · {n.role.toUpperCase().slice(0, 7)}</text>
              </g>
            </g>
          );
        })}
      </g>

      {/* centre: Bridger mark */}
      <circle cx={C} cy={C} r="46" style={{ fill: "var(--surface)", stroke: "var(--ion)" }} strokeOpacity="0.7" />
      <image href={symbolFor(theme)} x={C - 20} y={C - 25} width="40" height="50" />
    </svg>
  );
}
