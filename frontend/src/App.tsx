import type { ReactNode } from "react";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import type { Agency } from "./api";
import { AGENCY_TITLE, AuthProvider, PORTAL_PATH, useAuth } from "./auth";
import { ThemeProvider, eventLogo, logoFor, useTheme } from "./theme";
import Nav from "./components/Nav";
import { Kicker, Loading, SandboxBadge } from "./components/ui";
import { useMotionPauseWhenHidden } from "./motion";
import Audit from "./pages/Audit";
import CaseDetail from "./pages/CaseDetail";
import Cases from "./pages/Cases";
import Citizen from "./pages/Citizen";
import Investigate from "./pages/Investigate";
import Landing from "./pages/Landing";
import { Login, Signup } from "./pages/Login";
import Overview from "./pages/Overview";
import Portal from "./pages/Portal";
import Scenarios from "./pages/Scenarios";
import { GuideButton, GuideCard, GuideEnterVio, GuideProvider } from "./guide/Guide";

type NavItem = { to: string; label: string; end?: boolean; guide?: string };

const OPS_NAV: NavItem[] = [
  { to: "/ops", label: "Overview", end: true },
  { to: "/investigate", label: "Investigate", guide: "tab-investigate" },
  { to: "/cases", label: "Cases", guide: "tab-cases" },
  { to: "/audit", label: "Audit trail" },
  { to: "/track", label: "Citizen tracker", guide: "tab-track" },
];

function tabsFor(agency: Agency | undefined): NavItem[] {
  if (agency === "BRIDGER_OPS") return OPS_NAV;
  if (agency) return [{ to: PORTAL_PATH[agency], label: AGENCY_TITLE[agency] }, { to: "/track", label: "Citizen tracker" }];
  return [{ to: "/track", label: "Track an application" }, { to: "/login", label: "Officer sign in" }];
}

/** Sub-header on every app screen: workspace kicker, tabs, and the SIMULATED badge. */
function WorkspaceBar() {
  const { user } = useAuth();
  const tabs = tabsFor(user?.agency);
  return (
    <div className="border-b border-grid">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3 sm:px-6">
        <Kicker index={user ? (user.agency === "BRIDGER_OPS" ? "OPS" : user.agency) : "PUBLIC"}>
          {user ? AGENCY_TITLE[user.agency] : "Public access"}
        </Kicker>
        <span className="flex flex-wrap items-center gap-2">
          {user?.agency === "BRIDGER_OPS" && <GuideButton />}
          <SandboxBadge />
        </span>
      </div>
      <nav aria-label="Main" className="overflow-x-auto px-2 sm:px-4">
        <ul className="flex gap-1" data-guide={user?.agency === "BRIDGER_OPS" ? "ops-tabs" : undefined}>
          {tabs.map((t) => (
            <li key={t.to}>
              <NavLink to={t.to} end={t.end} data-guide={t.guide}
                       className={({ isActive }) => `block whitespace-nowrap border-b-2 px-3 py-2.5 text-[14px] ${isActive ? "border-ion text-text" : "border-transparent text-steel hover:text-text"}`}>
                {t.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function Footer() {
  const { theme } = useTheme();
  return (
    <footer className="relative">
      <span aria-hidden className="crosshair -left-[6px] -top-[6px]" />
      <span aria-hidden className="crosshair -right-[6px] -top-[6px]" />
      <div className="cells grid-cols-1 md:grid-cols-[1.3fr_1fr]">
        <div className="p-6 sm:p-8">
          <img src={logoFor(theme)} alt="Bridger" className="h-7 w-auto" />
          <p className="mt-4 max-w-md text-[14px] text-steel">
            <span className="text-text">Agentic Governance System for Public Service.</span> Bridger connects existing agency systems without replacing them. Prototype built for the
            Kwara AI Summit 2.0 hackathon. Every agency integration is simulated with synthetic records; no real government
            API was accessed and no endorsement is implied.
          </p>
          <div className="mt-4"><SandboxBadge /></div>
          <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            <Link to="/scenarios" className="text-ion hover:underline">Scenarios</Link>
            <Link to="/track" className="text-ion hover:underline">Track an application</Link>
          </p>
        </div>
        <div className="p-6 sm:p-8">
          <p className="label">Acknowledgements</p>
          <div className="mt-4 flex flex-wrap items-center gap-6">
            <img src={eventLogo("kwara-ai-summit", theme)} alt="Kwara AI Summit 2.0" className="h-10 w-auto" />
            <img src={eventLogo("iih", theme)} alt="Ilorin Innovation Hub" className="h-10 w-auto" />
          </div>
          <p className="mt-4 text-[12px] text-steel">Event logos credit the hackathon only. Built by Adeniji Elijah Adetomiwa (@DataGuy-Eterniti).</p>
        </div>
      </div>
    </footer>
  );
}

function inFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true; // cross-origin parent: we are framed
  }
}

/** Hugging Face shows Spaces inside an iframe on huggingface.co. Session cookies (SameSite=Lax) are not sent from
 *  a cross-site frame, so sign-in only works in a full window on the *.hf.space URL. */
export function FrameNotice() {
  if (!inFrame()) return null;
  return (
    <div role="note" className="flex flex-wrap items-center justify-between gap-3 border-b border-grid bg-carbon px-4 py-2 text-[13px] text-steel sm:px-6">
      <span>Signing in needs a full window: this page is embedded in another site.</span>
      <a href={window.location.href} target="_blank" rel="noreferrer" className="font-mono text-[12px] text-ion hover:underline">
        Open Bridger in a full window ↗
      </a>
    </div>
  );
}

/** Full-width sandbox strip (M6f): always visible, both themes. */
function SandboxStrip() {
  return (
    <div role="note" className="bg-strip px-4 py-1.5 text-center font-mono text-[12px] tracking-[0.06em] text-striptext">
      <span className="text-stripaccent">SIMULATED AGENCY DATA</span> · <span className="text-stripaccent">SANDBOX</span> — synthetic records
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const location = useLocation();
  useMotionPauseWhenHidden(); // M6g: CSS animations pause while the tab is hidden
  const isLanding = location.pathname === "/";
  return (
    <div className="min-h-screen overflow-x-clip bg-void">
      <SandboxStrip />
      <div className="relative mx-auto flex min-h-screen max-w-[1200px] flex-col border-x border-grid">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-ionfill focus:px-3 focus:py-2 focus:text-onion">
          Skip to content
        </a>
        <FrameNotice />
        <Nav />
        {!isLanding && <WorkspaceBar />}
        <main id="main" className={`flex-1 ${isLanding ? "" : "border-b border-grid px-4 py-8 sm:px-6 lg:px-10"}`}>{children}</main>
        <Footer />
        <GuideCard />
      </div>
    </div>
  );
}

/** Only the given workspace may see this route; others go to their own home. Signed-out users see the sign-in
 *  screen in place (one-click demo buttons on the public demo), so /ops and /portal/* are sign-in pages too. */
function RequireWorkspace({ agency, children }: { agency: Agency; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="Checking session" />;
  if (!user) return <Login workspace={agency} />;
  if (user.agency !== agency) return <Navigate to={PORTAL_PATH[user.agency]} replace />;
  return <>{children}</>;
}

const ops = (el: ReactNode) => <RequireWorkspace agency="BRIDGER_OPS">{el}</RequireWorkspace>;

export default function App() {
  return (
    <ThemeProvider>
    <AuthProvider>
      <BrowserRouter>
        <GuideProvider>
        <Shell>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/ops" element={ops(<Overview />)} />
            <Route path="/investigate" element={ops(<Investigate />)} />
            <Route path="/investigate/:id" element={ops(<Investigate />)} />
            <Route path="/cases" element={ops(<Cases />)} />
            <Route path="/cases/:id" element={ops(<CaseDetail />)} />
            <Route path="/audit" element={ops(<Audit />)} />
            <Route path="/portal/kwirs" element={<RequireWorkspace agency="KWIRS"><Portal agency="KWIRS" /></RequireWorkspace>} />
            <Route path="/portal/vio" element={<RequireWorkspace agency="VIO"><Portal agency="VIO" /></RequireWorkspace>} />
            <Route path="/portal/frsc" element={<RequireWorkspace agency="FRSC"><Portal agency="FRSC" /></RequireWorkspace>} />
            <Route path="/scenarios" element={<Scenarios />} />
            <Route path="/guide/vio" element={<GuideEnterVio />} />
            <Route path="/track" element={<Citizen />} />
            <Route path="/track/:id" element={<Citizen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
        </GuideProvider>
      </BrowserRouter>
    </AuthProvider>
    </ThemeProvider>
  );
}
