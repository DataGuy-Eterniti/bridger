import type { ReactNode } from "react";
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import type { Agency } from "./api";
import { AGENCY_TITLE, AuthProvider, PORTAL_PATH, useAuth } from "./auth";
import { Loading, SandboxBadge } from "./components/ui";
import Audit from "./pages/Audit";
import CaseDetail from "./pages/CaseDetail";
import Cases from "./pages/Cases";
import Citizen from "./pages/Citizen";
import Investigate from "./pages/Investigate";
import { Login, Signup } from "./pages/Login";
import Overview from "./pages/Overview";
import Portal from "./pages/Portal";

type NavItem = { to: string; label: string; end?: boolean };

const OPS_NAV: NavItem[] = [
  { to: "/", label: "Overview", end: true },
  { to: "/investigate", label: "Investigate" },
  { to: "/cases", label: "Cases" },
  { to: "/audit", label: "Audit trail" },
  { to: "/track", label: "Citizen tracker" },
];

function navFor(agency: Agency | undefined): NavItem[] {
  if (agency === "BRIDGER_OPS") return OPS_NAV;
  if (agency) return [{ to: PORTAL_PATH[agency], label: AGENCY_TITLE[agency] }, { to: "/track", label: "Citizen tracker" }];
  return [{ to: "/track", label: "Track an application" }, { to: "/login", label: "Officer sign in" }];
}

function AccountBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) {
    return (
      <NavLink to="/login" className="heading border border-line px-3 py-1.5 text-[11px] text-text hover:border-ion hover:text-ion rounded-sm">
        Sign in
      </NavLink>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-[13px] text-steel">
        Signed in as <span className="text-text">{user.name}</span> · <span className="font-mono text-[12px]">{user.agency_name}</span>
      </span>
      <button
        type="button"
        onClick={async () => {
          await logout();
          navigate("/login");
        }}
        className="heading border border-line px-3 py-1.5 text-[11px] text-text hover:border-ion hover:text-ion rounded-sm"
      >
        Sign out
      </button>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const nav = navFor(user?.agency);
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:bg-ion focus:px-3 focus:py-2 focus:text-void">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-line bg-void/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <img src="/brand/primary-horizontal-reversed.svg" alt="Bridger" className="h-8 w-auto" />
            {user && user.agency !== "BRIDGER_OPS" && (
              <span className="heading border-l border-line pl-4 text-[13px] text-text">{AGENCY_TITLE[user.agency]}</span>
            )}
            <span className="hidden md:inline-flex"><SandboxBadge /></span>
          </div>
          <AccountBar />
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

/** Only the given workspace may see this route; others go to their own home, signed-out users to /login. */
function RequireWorkspace({ agency, children }: { agency: Agency; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading label="Checking session" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.agency !== agency) return <Navigate to={PORTAL_PATH[user.agency]} replace />;
  return <>{children}</>;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="Checking session" />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.agency !== "BRIDGER_OPS") return <Navigate to={PORTAL_PATH[user.agency]} replace />;
  return <Overview />;
}

const ops = (el: ReactNode) => <RequireWorkspace agency="BRIDGER_OPS">{el}</RequireWorkspace>;

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Shell>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/investigate" element={ops(<Investigate />)} />
            <Route path="/investigate/:id" element={ops(<Investigate />)} />
            <Route path="/cases" element={ops(<Cases />)} />
            <Route path="/cases/:id" element={ops(<CaseDetail />)} />
            <Route path="/audit" element={ops(<Audit />)} />
            <Route path="/portal/kwirs" element={<RequireWorkspace agency="KWIRS"><Portal agency="KWIRS" /></RequireWorkspace>} />
            <Route path="/portal/vio" element={<RequireWorkspace agency="VIO"><Portal agency="VIO" /></RequireWorkspace>} />
            <Route path="/portal/frsc" element={<RequireWorkspace agency="FRSC"><Portal agency="FRSC" /></RequireWorkspace>} />
            <Route path="/track" element={<Citizen />} />
            <Route path="/track/:id" element={<Citizen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
      </BrowserRouter>
    </AuthProvider>
  );
}
