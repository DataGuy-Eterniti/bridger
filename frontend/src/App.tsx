import { createContext, useContext, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, NavLink, Route, Routes } from "react-router-dom";
import { getRole, setRole as setApiRole, type Role } from "./api";
import { SandboxBadge } from "./components/ui";
import Audit from "./pages/Audit";
import CaseDetail from "./pages/CaseDetail";
import Cases from "./pages/Cases";
import Citizen from "./pages/Citizen";
import Investigate from "./pages/Investigate";
import Overview from "./pages/Overview";

const ROLE_KEY = "bridger.role";

function initialRole(): Role {
  try {
    const saved = localStorage.getItem(ROLE_KEY);
    if (saved === "officer" || saved === "citizen") return saved;
  } catch {
    /* storage unavailable: default */
  }
  return getRole();
}

const RoleContext = createContext<{ role: Role; setRole: (r: Role) => void }>({ role: "officer", setRole: () => {} });
export const useRole = () => useContext(RoleContext);

type NavItem = { to: string; label: string; end?: boolean };

const OFFICER_NAV: NavItem[] = [
  { to: "/", label: "Overview", end: true },
  { to: "/investigate", label: "Investigate" },
  { to: "/cases", label: "Cases" },
  { to: "/audit", label: "Audit trail" },
  { to: "/track", label: "Citizen tracker" },
];
const CITIZEN_NAV: NavItem[] = [{ to: "/track", label: "Track my application" }];

function RoleSwitch() {
  const { role, setRole } = useRole();
  return (
    <div role="group" aria-label="Sandbox role" className="flex items-center gap-2">
      <span className="eyebrow hidden sm:inline">Sandbox role</span>
      <div className="flex border border-line rounded-sm">
        {(["officer", "citizen"] as Role[]).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => setRole(r)}
            className={`heading px-3 py-1.5 text-[11px] ${role === r ? "bg-ion text-void" : "text-steel hover:text-text"}`}
          >
            {r}
          </button>
        ))}
      </div>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { role } = useRole();
  const nav = role === "officer" ? OFFICER_NAV : CITIZEN_NAV;
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:bg-ion focus:px-3 focus:py-2 focus:text-void">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-line bg-void/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <img src="/brand/primary-horizontal-reversed.svg" alt="Bridger" className="h-8 w-auto" />
            <span className="hidden md:inline-flex"><SandboxBadge /></span>
          </div>
          <RoleSwitch />
        </div>
        <div className="px-4 pb-3 md:hidden"><SandboxBadge /></div>
      </header>
      <div className="flex flex-1 flex-col md:flex-row">
        <nav aria-label="Main" className="border-b border-line md:w-56 md:shrink-0 md:border-b-0 md:border-r">
          <ul className="flex gap-1 overflow-x-auto px-3 py-2 md:flex-col md:px-3 md:py-6">
            {nav.map((n) => (
              <li key={n.to}>
                <NavLink
                  to={n.to}
                  end={n.end}
                  className={({ isActive }) =>
                    `heading block whitespace-nowrap border-l-2 px-3 py-2 text-[12px] ${isActive ? "border-ion text-ion" : "border-transparent text-steel hover:text-text"}`
                  }
                >
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10">{children}</main>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[12px] text-steel sm:px-6">
        <span>Bridger · Agentic AI for Government Interoperability · prototype</span>
        <SandboxBadge />
      </footer>
    </div>
  );
}

function OfficerOnly({ children }: { children: ReactNode }) {
  const { role } = useRole();
  return role === "officer" ? <>{children}</> : <Navigate to="/track" replace />;
}

export default function App() {
  const [role, setRoleState] = useState<Role>(() => {
    const r = initialRole();
    setApiRole(r);
    return r;
  });
  const setRole = (r: Role) => {
    setApiRole(r);
    setRoleState(r);
    try {
      localStorage.setItem(ROLE_KEY, r);
    } catch {
      /* ignore */
    }
  };
  return (
    <RoleContext.Provider value={{ role, setRole }}>
      <BrowserRouter>
        <Shell>
          {/* key={role}: every page refetches with the new role header when the role changes */}
          <Routes key={role}>
            <Route path="/" element={<OfficerOnly><Overview /></OfficerOnly>} />
            <Route path="/investigate" element={<OfficerOnly><Investigate /></OfficerOnly>} />
            <Route path="/investigate/:id" element={<OfficerOnly><Investigate /></OfficerOnly>} />
            <Route path="/cases" element={<OfficerOnly><Cases /></OfficerOnly>} />
            <Route path="/cases/:id" element={<OfficerOnly><CaseDetail /></OfficerOnly>} />
            <Route path="/audit" element={<OfficerOnly><Audit /></OfficerOnly>} />
            <Route path="/track" element={<Citizen />} />
            <Route path="/track/:id" element={<Citizen />} />
            <Route path="*" element={<Navigate to={role === "officer" ? "/" : "/track"} replace />} />
          </Routes>
        </Shell>
      </BrowserRouter>
    </RoleContext.Provider>
  );
}
