import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError, api, type Agency } from "../api";
import { PORTAL_PATH, useAuth } from "../auth";
import { Button, Mono, PageTitle, Panel, input } from "../components/ui";

interface DemoAccounts {
  label: string;
  password: string;
  accounts: { email: string; name: string; agency: Agency; agency_name: string }[];
}


function messageOf(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return "Too many attempts. Try again in a few minutes.";
  if (e instanceof ApiError) return e.message;
  return "Could not reach Bridger. Check the server is running.";
}

export function Login() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<DemoAccounts | null>(null);

  useEffect(() => {
    api<DemoAccounts>("/api/auth/demo-accounts").then(setDemo).catch(() => setDemo(null));
  }, []);
  useEffect(() => {
    if (user) navigate(PORTAL_PATH[user.agency], { replace: true });
  }, [user, navigate]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(email, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== "/login" ? from : PORTAL_PATH[u.agency], { replace: true });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid max-w-5xl gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <PageTitle eyebrow="Officer workspaces" title="Sign in" />
        <form onSubmit={submit} className="space-y-4" noValidate>
          <label className="block"><span className="eyebrow">Email</span>
            <input className={input} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="block"><span className="eyebrow">Password</span>
            <input className={input} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {error && <p role="alert" className="border border-err/60 px-3 py-2 text-err rounded-sm">{error}</p>}
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={busy || !email || !password}>{busy ? "Signing in…" : "Sign in"}</Button>
            <Link to="/signup" className="text-[14px] text-ion hover:underline">Create an account</Link>
          </div>
        </form>
        <p className="mt-6 text-[13px] text-steel">
          Citizens do not need an account: <Link to="/track" className="text-ion hover:underline">track an application</Link>.
        </p>
      </div>

      <Panel title="Demo accounts" action={<span className="eyebrow">{demo?.label ?? "Sandbox accounts · synthetic data"}</span>}>
        {!demo && <p className="text-steel">Demo accounts unavailable.</p>}
        {demo && (
          <>
            <p className="text-[13px] text-steel">
              One account per workspace. Password for all: <Mono className="text-text">{demo.password}</Mono>
            </p>
            <ul className="mt-4 space-y-2">
              {demo.accounts.map((a) => (
                <li key={a.email} className="flex flex-wrap items-center justify-between gap-2 border border-grid p-3">
                  <span>
                    <span className="block text-[14px] font-medium text-text">{a.agency_name}</span>
                    <Mono className="text-steel">{a.email}</Mono>
                  </span>
                  <Button variant="ghost" ariaLabel={`Use ${a.agency_name} demo account`}
                          onClick={() => { setEmail(a.email); setPassword(demo.password); }}>
                    Use
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}

export function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "", agency: "VIO" as Agency });
  const [agencies, setAgencies] = useState<{ id: Agency; name: string }[]>([]);
  const [opsInviteOnly, setOpsInviteOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ agencies: { id: Agency; name: string }[]; ops_invite_only?: boolean }>("/api/auth/agencies")
      .then((r) => {
        setAgencies(r.agencies);
        setOpsInviteOnly(Boolean(r.ops_invite_only));
      })
      .catch(() => {});
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await signup(form.name, form.email, form.password, form.agency);
      navigate(PORTAL_PATH[u.agency], { replace: true });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <div className="max-w-xl">
      <PageTitle eyebrow="Sandbox account" title="Create an account" />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block"><span className="eyebrow">Full name</span>
          <input className={input} autoComplete="name" value={form.name} onChange={set("name")} required /></label>
        <label className="block"><span className="eyebrow">Email</span>
          <input className={input} type="email" autoComplete="email" value={form.email} onChange={set("email")} required /></label>
        <label className="block"><span className="eyebrow">Password (at least 10 characters)</span>
          <input className={input} type="password" autoComplete="new-password" minLength={10} value={form.password} onChange={set("password")} required /></label>
        <label className="block"><span className="eyebrow">Workspace</span>
          <select className={input} value={form.agency} onChange={set("agency")}>
            {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        {opsInviteOnly && (
          <p className="text-[12px] text-steel">Operations accounts are invite-only on the public demo. Use the Operations demo account on the sign-in page.</p>
        )}
        {error && <p role="alert" className="border border-err/60 px-3 py-2 text-err rounded-sm">{error}</p>}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create account"}</Button>
          <Link to="/login" className="text-[14px] text-ion hover:underline">I already have an account</Link>
        </div>
        <p className="text-[12px] text-steel">Sandbox only: accounts give access to simulated agency data. Do not use a real password you use elsewhere.</p>
      </form>
    </div>
  );
}
