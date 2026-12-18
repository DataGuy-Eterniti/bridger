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

const STATUS_FILL: Record<Status, string> = { UP: "#2BD47D", UNAVAILABLE: "#8A8F98", UNKNOWN: "#8A8F98" };

export default function Orbit({ statuses = {} }: { statuses?: Record<string, Status> }) {
  return (
    <svg viewBox="0 0 440 440" className="h-auto w-full max-w-[440px]" role="img"
         aria-label={`Bridger coordinating three simulated agencies: ${NODES.map((n) => `${n.label} ${statuses[n.id] ?? "status unknown"}`).join(", ")}`}>
      {/* rings */}
      {[70, R, 205].map((r, i) => (
        <circle key={r} cx={C} cy={C} r={r} fill="none" stroke={i === 1 ? "#24272D" : "#1A1C20"} strokeDasharray={i === 1 ? "2 6" : undefined} />
      ))}
      {/* tick marks on the outer ring */}
      {Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2;
        const r1 = 205, r2 = i % 4 === 0 ? 213 : 209;
        return <line key={i} x1={C + r1 * Math.cos(a)} y1={C + r1 * Math.sin(a)} x2={C + r2 * Math.cos(a)} y2={C + r2 * Math.sin(a)} stroke="#24272D" />;
      })}

      <g className="orbit-spin">
        {NODES.map((n) => {
          const a = (n.angle * Math.PI) / 180;
          const x = C + R * Math.cos(a);
          const y = C + R * Math.sin(a);
          const status = statuses[n.id] ?? "UNKNOWN";
          return (
            <g key={n.id}>
              <line x1={C} y1={C} x2={x} y2={y} stroke="#00C2FF" strokeOpacity="0.35" strokeDasharray="3 5" />
              <circle cx={(C + x) / 2} cy={(C + y) / 2} r="2" fill="#00C2FF" className="blink" />
              <g className="orbit-counter">
                <rect x={x - 46} y={y - 26} width="92" height="52" rx="4" fill="#0C0D10"
                      stroke={status === "UP" ? "#24272D" : "#8A8F98"} strokeDasharray={status === "UP" ? undefined : "3 3"} />
                <text x={x} y={y - 7} textAnchor="middle" fill="#F5F5F7" fontFamily="IBM Plex Mono, monospace" fontSize="12" fontWeight="500">{n.label}</text>
                <rect x={x - 28} y={y + 5} width="6" height="6" fill={STATUS_FILL[status]} />
                <text x={x - 18} y={y + 11} fill="#8A8F98" fontFamily="IBM Plex Mono, monospace" fontSize="9.5">{status === "UP" ? "UP" : status === "UNAVAILABLE" ? "DOWN" : "—"} · {n.role.toUpperCase().slice(0, 7)}</text>
              </g>
            </g>
          );
        })}
      </g>

      {/* centre: Bridger mark */}
      <circle cx={C} cy={C} r="46" fill="#000" stroke="#00C2FF" strokeOpacity="0.6" />
      <image href="/brand/symbol-reversed.svg" x={C - 20} y={C - 25} width="40" height="50" />
    </svg>
  );
}
