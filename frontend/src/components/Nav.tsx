import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { PORTAL_PATH, useAuth } from "../auth";
import { logoFor, useTheme } from "../theme";
import { Icon } from "./icons";
import { BUTTON, buttonBase } from "./ui";

const PORTALS: { to: string; title: string; desc: string; icon: () => ReactNode }[] = [
  { to: "/ops", title: "Operations", desc: "Investigate, resolve and audit across agencies.", icon: Icon.Operations },
  { to: "/portal/kwirs", title: "KW-IRS portal", desc: "Payment records Bridger reads and reconciles.", icon: Icon.Revenue },
  { to: "/portal/vio", title: "VIO portal", desc: "Competency endorsements and cases routed to VIO.", icon: Icon.Inspection },
  { to: "/portal/frsc", title: "FRSC portal", desc: "Licence records and policy-checked payment syncs.", icon: Icon.Licence },
  { to: "/track", title: "Citizen tracker", desc: "Public status for an application. No sign-in.", icon: Icon.Citizen },
  { to: "/audit", title: "Audit trail", desc: "Append-only record of every decision and action.", icon: Icon.Audit },
];

const SECTIONS = [
  { hash: "#how", label: "How it works" },
  { hash: "#safety", label: "Safety" },
  { hash: "#results", label: "Results" },
  { hash: "#faq", label: "FAQ" },
];

function PortalsMenu({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <ul className="cells grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
      {PORTALS.map((p) => (
        <li key={p.to}>
          <Link to={p.to} onClick={onNavigate} className="group flex h-full gap-3 p-4 hover:bg-carbon focus-visible:bg-carbon">
            <span className="mt-0.5 text-steel group-hover:text-ion"><p.icon /></span>
            <span>
              <span className="block text-[14px] font-medium text-text">{p.title}</span>
              <span className="block text-[13px] text-steel">{p.desc}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Account({ compact = false }: { compact?: boolean }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Link to="/login" className={`${buttonBase} ${BUTTON.ghost} py-1.5`}>Sign in</Link>
        <Link to="/login" state={{ demo: true }} className={`${buttonBase} ${BUTTON.primary} py-1.5`}>Live demo</Link>
      </div>
    );
  }
  return (
    <div className={`flex ${compact ? "flex-col items-start" : "items-center"} gap-3`}>
      <span className={compact ? "text-[13px] text-steel" : "hidden max-w-[300px] truncate whitespace-nowrap text-[13px] text-steel xl:inline"}>
        Signed in as <span className="text-text">{user.name}</span> · <span className="font-mono text-[12px]">{user.agency_name}</span>
      </span>
      <div className="flex gap-2">
        <Link to={PORTAL_PATH[user.agency]} className={`${buttonBase} ${BUTTON.primary} py-1.5`}>Workspace</Link>
        <button type="button" className={`${buttonBase} ${BUTTON.ghost} py-1.5`}
                onClick={async () => { await logout(); navigate("/login"); }}>
          Sign out
        </button>
      </div>
    </div>
  );
}

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const next = theme === "light" ? "dark" : "light";
  return (
    <button type="button" onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}
            className="rounded-lg border border-line bg-surface p-2 text-steel hover:border-steel hover:text-text">
      {theme === "light" ? <Icon.Moon /> : <Icon.Sun />}
    </button>
  );
}

export default function Nav() {
  const { theme } = useTheme();
  const [portalsOpen, setPortalsOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPortalsOpen(false);
    setMobileOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (setPortalsOpen(false), setMobileOpen(false));
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setPortalsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, []);

  const link = "whitespace-nowrap rounded-md px-2.5 py-1.5 text-[14px] text-steel hover:text-text";
  return (
    <header role="banner" className="sticky top-0 z-30 border-b border-grid bg-void/90 backdrop-blur">
      <div ref={menuRef} className="relative">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" aria-label="Bridger home" className="shrink-0">
            <img src={logoFor(theme)} alt="Bridger" className="h-7 w-auto" />
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {SECTIONS.map((s) => <Link key={s.hash} to={{ pathname: "/", hash: s.hash }} className={link}>{s.label}</Link>)}
            <button type="button" aria-expanded={portalsOpen} aria-haspopup="true" onClick={() => setPortalsOpen((o) => !o)}
                    className={`${link} inline-flex items-center gap-1 ${portalsOpen ? "text-text" : ""}`}>
              Portals <span className={`transition-transform ${portalsOpen ? "rotate-180" : ""}`}><Icon.Chevron /></span>
            </button>
            <NavLink to="/scenarios" className={({ isActive }) => `${link} ${isActive ? "text-text" : ""}`}>Scenarios</NavLink>
          </nav>
          <div className="hidden items-center gap-2 lg:flex"><ThemeToggle /><Account /></div>
          <div className="flex items-center gap-2 lg:hidden">
            <ThemeToggle />
            <button type="button" className="rounded-lg border border-line bg-surface p-2 text-text" aria-expanded={mobileOpen}
                    aria-label={mobileOpen ? "Close menu" : "Open menu"} onClick={() => setMobileOpen((o) => !o)}>
              {mobileOpen ? <Icon.Close /> : <Icon.Menu />}
            </button>
          </div>
        </div>
        {portalsOpen && (
          <div className="card absolute inset-x-0 top-full hidden border-b border-line lg:block">
            <PortalsMenu onNavigate={() => setPortalsOpen(false)} />
          </div>
        )}
        {mobileOpen && (
          <div className="border-t border-grid lg:hidden">
            <nav aria-label="Mobile" className="flex flex-col px-2 py-2">
              {SECTIONS.map((s) => <Link key={s.hash} to={{ pathname: "/", hash: s.hash }} className={link}>{s.label}</Link>)}
              <Link to="/scenarios" className={link}>Scenarios</Link>
              <Link to="/track" className={link}>Track an application</Link>
            </nav>
            <p className="label border-t border-grid px-4 pt-3">Portals</p>
            <div className="px-0 py-2"><PortalsMenu onNavigate={() => setMobileOpen(false)} /></div>
            <div className="border-t border-grid px-4 py-3"><Account compact /></div>
          </div>
        )}
      </div>
    </header>
  );
}
