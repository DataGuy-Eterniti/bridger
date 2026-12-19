import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError, api, type Agency } from "../api";
import { PORTAL_PATH, useAuth } from "../auth";
import { Button } from "./ui";

/** GET /api/auth/demo-accounts. No password is ever part of it. */
export interface DemoAccounts {
  label: string;
  demo_login: boolean;
  accounts: { email: string; name: string; agency: Agency; agency_name: string; button: string }[];
}

export const DEMO_ORDER: Agency[] = ["BRIDGER_OPS", "KWIRS", "VIO", "FRSC"];
export const DEMO_BUTTON: Record<Agency, string> = {
  BRIDGER_OPS: "Enter as Ops (demo)",
  KWIRS: "Enter as KW-IRS officer (demo)",
  VIO: "Enter as VIO officer (demo)",
  FRSC: "Enter as FRSC officer (demo)",
};

/** Loads the demo listing once. undefined = loading, null = unavailable. */
export function useDemoAccounts(): DemoAccounts | null | undefined {
  const [demo, setDemo] = useState<DemoAccounts | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api<DemoAccounts>("/api/auth/demo-accounts")
      .then((d) => live && setDemo(d))
      .catch(() => live && setDemo(null));
    return () => {
      live = false;
    };
  }, []);
  return demo;
}

/** Which workspace a path belongs to (so a deep link survives a one-click sign-in into that workspace). */
export function workspaceOf(path: string): Agency | null {
  if (path.startsWith("/portal/kwirs")) return "KWIRS";
  if (path.startsWith("/portal/vio")) return "VIO";
  if (path.startsWith("/portal/frsc")) return "FRSC";
  if (/^\/(ops|investigate|cases|audit)(\/|$)/.test(path)) return "BRIDGER_OPS";
  return null;
}

function messageOf(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return "Too many attempts. Try again in a minute.";
  if (e instanceof ApiError && e.status === 404) return "One-click demo access is off on this server.";
  if (e instanceof ApiError) return e.message;
  return "Could not reach Bridger. Check the server is running.";
}

/**
 * One-click judge access (public demo only): each button starts a normal session for that workspace's seeded demo
 * account through POST /api/auth/demo-login. No password is checked, typed or shown.
 */
export function DemoButtons({ preferred, from, className = "" }: { preferred?: Agency; from?: string; className?: string }) {
  const { demoLogin } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<Agency | null>(null);
  const [error, setError] = useState<string | null>(null);
  const order = preferred ? [preferred, ...DEMO_ORDER.filter((a) => a !== preferred)] : DEMO_ORDER;
  const primary = preferred ?? "BRIDGER_OPS";

  const enter = async (role: Agency) => {
    setBusy(role);
    setError(null);
    try {
      const u = await demoLogin(role);
      navigate(from && workspaceOf(from) === u.agency ? from : PORTAL_PATH[u.agency], { replace: true });
    } catch (e) {
      setError(messageOf(e));
      setBusy(null);
    }
  };

  return (
    <div className={className} data-demo-access>
      <div className="grid gap-2 sm:grid-cols-2">
        {order.map((role) => (
          <Button key={role} variant={role === primary ? "primary" : "ghost"} disabled={busy !== null} onClick={() => void enter(role)}>
            {busy === role ? "Entering…" : DEMO_BUTTON[role]}
          </Button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 border border-err/60 px-3 py-2 text-[14px] text-err rounded-sm">{error}</p>}
    </div>
  );
}
