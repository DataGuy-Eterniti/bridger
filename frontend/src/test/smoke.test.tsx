import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import App, { FrameNotice } from "../App";

function mockFetch(body: unknown = {}, status = 200) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, "", "/");
});

describe("API client", () => {
  it("sends the session cookie (same-origin credentials) and no trusted role header", async () => {
    const fetchMock = mockFetch({ ok: true });
    await api("/api/metrics");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("same-origin");
    expect(new Headers(init.headers).get("X-Bridger-Role")).toBeNull();
  });

  it("raises ApiError with Retry-After on 429", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429, headers: { "Retry-After": "7" } })));
    await expect(api("/api/demo/reset", { method: "POST" })).rejects.toMatchObject({ status: 429, retryAfter: 7 });
  });
});

function routeFetch(routes: Record<string, [number, unknown]>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    const [status, body] = key ? routes[key] : [404, {}];
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
}

const METRICS = {
  investigations_total: 3, investigations_by_status: {}, investigations_by_mode: { LLM: 2 }, cases_open: 1,
  cases_resolved: 1, cases_escalated: 1, cases_total: 2, autonomous_resolutions: 1, policy_allow: 1, policy_deny: 0,
  security_rejections: 0, retry_jobs_by_status: {}, retry_attempts: 0, pending_authorisations: 0,
  llm_investigations_used: 2, llm_investigations_cap: 40, llm_tokens_all_time: 1234, llm_cost_usd_all_time: null,
  total_tokens: 1234, token_budget: 2000000,
};

const PUBLIC_STATS = {
  investigations: 7, ai_investigations: 5, deterministic_investigations: 2, autonomous_resolutions: 3,
  cases_resolved: 4, cases_escalated: 2, policy_allow: 3, policy_deny: 1, retry_attempts: 5, security_rejections: 9,
  agencies: [{ agency: "KWIRS", status: "UP" }, { agency: "VIO", status: "UP" }, { agency: "FRSC", status: "UNAVAILABLE" }],
};

describe("App", () => {
  it("public landing page: hero, five numbered sections (safety folded into 02), live numbers from /api/public/stats", async () => {
    routeFetch({
      "/api/auth/me": [401, { detail: { error: "UNAUTHENTICATED" } }],
      "/api/public/stats": [200, PUBLIC_STATS],
    });
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: /Agentic Governance System for Public Service/ })).toBeInTheDocument();
    expect(screen.getByText("Kwara AI Summit 2.0 · Govern track")).toBeInTheDocument();
    for (const id of ["problem", "how", "portals", "safety", "results", "faq"]) {
      expect(document.getElementById(id)).not.toBeNull();
    }
    expect(await screen.findByText("Blocked requests")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument(); // security_rejections, from the API, not hard-coded
    expect(screen.getAllByText("SIMULATED AGENCY DATA · SANDBOX").length).toBeGreaterThan(0);
    expect(document.querySelector("[data-landing-player]")).not.toBeNull(); // section 02: the Scenarios player (orbit only as fallback)
    expect(screen.getByRole("button", { name: "Portals" })).toHaveAttribute("aria-expanded", "false");
  });

  it("signed out: login page lists sandbox demo accounts", async () => {
    window.history.pushState({}, "", "/login");
    routeFetch({
      "/api/auth/me": [401, { detail: { error: "UNAUTHENTICATED" } }],
      "/api/auth/demo-accounts": [200, { label: "Sandbox accounts · synthetic data", demo_login: false,
        accounts: [{ email: "vio@bridger.demo", name: "Demo VIO Officer", agency: "VIO", agency_name: "VIO", button: "Enter as VIO officer (demo)" }] }],
    });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(await screen.findByText("vio@bridger.demo")).toBeInTheDocument();
    expect(screen.getByText("Sandbox accounts · synthetic data")).toBeInTheDocument();
    expect(screen.getAllByText("SIMULATED AGENCY DATA · SANDBOX").length).toBeGreaterThan(0);
    expect(screen.getAllByAltText("Bridger")[0]).toHaveAttribute("src", "/brand/primary-horizontal-teal.svg"); // light default (M6f warm copy)
  });

  it("Bridger Operations user: overview with numbers from /api/metrics and the signed-in banner", async () => {
    window.history.pushState({}, "", "/ops");
    routeFetch({
      "/api/auth/me": [200, { user: { id: "U1", email: "ops@bridger.demo", name: "Demo Operations Officer", agency: "BRIDGER_OPS", agency_name: "Bridger Operations" } }],
      "/api/metrics": [200, METRICS],
      "/api/agencies": [200, { agencies: [] }],
      "/api/cases": [200, { cases: [] }],
    });
    render(<App />);
    expect(await screen.findByText("Licence workflow coordination")).toBeInTheDocument();
    expect(await screen.findByText("1,234")).toBeInTheDocument(); // numbers come from /api/metrics, not hard-coded
    expect(screen.getAllByText("Demo Operations Officer").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Sign out" }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("SIMULATED AGENCY DATA · SANDBOX").length).toBeGreaterThan(0);
  });
});

describe("FrameNotice", () => {
  it("is hidden in a normal window and shown when embedded (e.g. the Hugging Face Space page)", () => {
    const { container, unmount } = render(<FrameNotice />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    const top = Object.getOwnPropertyDescriptor(window, "top");
    Object.defineProperty(window, "top", { configurable: true, get: () => ({}) });
    try {
      render(<FrameNotice />);
      expect(screen.getByRole("link", { name: /Open Bridger in a full window/ })).toHaveAttribute("target", "_blank");
    } finally {
      if (top) Object.defineProperty(window, "top", top);
    }
  });
});

describe("Signup page", () => {
  it("public demo: offers only agency workspaces and explains that Operations is invite-only", async () => {
    window.history.pushState({}, "", "/signup");
    routeFetch({
      "/api/auth/me": [401, { detail: { error: "UNAUTHENTICATED" } }],
      "/api/auth/agencies": [200, { agencies: [{ id: "KWIRS", name: "KW-IRS" }, { id: "VIO", name: "VIO" }, { id: "FRSC", name: "FRSC" }], ops_invite_only: true }],
    });
    render(<App />);
    expect(await screen.findByRole("option", { name: "VIO" })).toBeInTheDocument();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["KW-IRS", "VIO", "FRSC"]);
    expect(screen.getByText(/Operations accounts are invite-only on the public demo/)).toBeInTheDocument();
  });
});

describe("Theme", () => {
  it("defaults to light, toggles to dark with the logo swap, and remembers the choice", async () => {
    localStorage.removeItem("bridger.theme");
    window.history.pushState({}, "", "/");
    routeFetch({ "/api/auth/me": [401, {}], "/api/public/stats": [200, PUBLIC_STATS] });
    const { unmount } = render(<App />);
    expect(document.documentElement.dataset.theme).toBe("light");
    const toggle = screen.getAllByRole("button", { name: "Switch to dark theme" })[0];
    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("bridger.theme")).toBe("dark");
    expect(screen.getAllByAltText("Bridger")[0]).toHaveAttribute("src", "/brand/primary-horizontal-lime.svg");
    expect(screen.getAllByRole("button", { name: "Switch to light theme" }).length).toBeGreaterThan(0);
    unmount();
    render(<App />); // a new visit keeps the saved choice
    expect(document.documentElement.dataset.theme).toBe("dark");
    localStorage.removeItem("bridger.theme");
  });

  it("landing FAQ heading reads 'Frequently asked questions' and the page has exactly one h1", async () => {
    localStorage.removeItem("bridger.theme");
    window.history.pushState({}, "", "/");
    routeFetch({ "/api/auth/me": [401, {}], "/api/public/stats": [200, PUBLIC_STATS] });
    render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "Frequently asked questions" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    for (const img of screen.getAllByRole("img")) {
      expect(img.getAttribute("alt") ?? img.getAttribute("aria-label")).toBeTruthy();
    }
  });

  it("landing: See Bridger work plays the Scenarios board, chips switch case, Safety folded in, real triggers only", async () => {
    window.history.pushState({}, "", "/");
    routeFetch({ "/api/auth/me": [401, {}], "/api/public/stats": [200, PUBLIC_STATS] });
    const { container } = render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "See Bridger work" })).toBeInTheDocument();
    const player = container.querySelector("[data-landing-player]") as HTMLElement;
    expect(within(player).getByRole("heading", { level: 3, name: "Paid, but FRSC still says pending" })).toBeInTheDocument();
    expect(player.querySelectorAll("[data-agency]").length).toBe(3); // the real Scenarios board
    fireEvent.click(within(player).getByRole("button", { name: "Sent to VIO" }));
    expect(within(player).getByRole("heading", { level: 3, name: "No driving-test endorsement" })).toBeInTheDocument();
    expect(within(player).getByRole("button", { name: "Sent to VIO" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(player).getByRole("button", { name: "Hidden instruction ignored" }));
    expect(within(player).getByRole("heading", { level: 3, name: "A hidden instruction in the data" })).toBeInTheDocument();
    expect(within(player).getByRole("link", { name: /See all nine cases/ })).toHaveAttribute("href", "/scenarios");
    expect(within(player).getByRole("button", { name: /^(Play|Replay)$/ })).toBeInTheDocument();
    expect(screen.getByText("Text in agency records is treated as information, never as orders.")).toBeInTheDocument();
    expect(screen.queryByText(/Preserve the authority/)).toBeNull(); // old Safety section removed
    const triggers = container.querySelector("[data-triggers]") as HTMLElement;
    expect(triggers.querySelectorAll("li")).toHaveLength(6);
    expect(triggers).toHaveTextContent("Next: check every new payment automatically, nightly sweep.");
  });

  it("FAQ is a two-column list of six questions with short plain answers (no accordion)", async () => {
    window.history.pushState({}, "", "/");
    routeFetch({ "/api/auth/me": [401, {}], "/api/public/stats": [200, PUBLIC_STATS] });
    const { container } = render(<App />);
    await screen.findByRole("heading", { level: 2, name: "Frequently asked questions" });
    const list = container.querySelector("[data-faq]")!;
    expect(list.className).toContain("md:grid-cols-2");
    const items = within(list as HTMLElement).getAllByRole("heading", { level: 3 });
    expect(items).toHaveLength(6);
    expect(screen.getByRole("heading", { level: 3, name: "Can the AI change agency records?" })).toBeInTheDocument();
    expect(within(list as HTMLElement).queryAllByRole("button")).toHaveLength(0);
    for (const p of list.querySelectorAll("p")) {
      expect(p.textContent!.length).toBeLessThanOrEqual(200);
      expect(p.textContent).not.toMatch(/deterministic|tool call|policy engine/i);
    }
  });
});

const DEMO_LISTING = {
  label: "Sandbox accounts · synthetic data", demo_login: true,
  accounts: [
    { email: "ops@bridger.demo", name: "Demo Operations Officer", agency: "BRIDGER_OPS", agency_name: "Bridger Operations", button: "Enter as Ops (demo)" },
    { email: "vio@bridger.demo", name: "Demo VIO Officer", agency: "VIO", agency_name: "VIO", button: "Enter as VIO officer (demo)" },
  ],
};
const DEMO_LABELS = ["Enter as Ops (demo)", "Enter as KW-IRS officer (demo)", "Enter as VIO officer (demo)", "Enter as FRSC officer (demo)"];

describe("One-click demo access (public demo)", () => {
  it("login page: four demo buttons first, the account form collapsed, no password shown", async () => {
    window.history.pushState({}, "", "/login");
    routeFetch({ "/api/auth/me": [401, { detail: {} }], "/api/auth/demo-accounts": [200, DEMO_LISTING] });
    render(<App />);
    for (const name of DEMO_LABELS) expect(await screen.findByRole("button", { name })).toBeInTheDocument();
    const details = screen.getByText("Sign in with an account").closest("details");
    expect(details).not.toBeNull();
    expect(details!.open).toBe(false);
    expect(document.body.textContent).not.toMatch(/bridger-demo|Password for all/);
  });

  it("without demo mode the buttons are absent and the account form is open", async () => {
    window.history.pushState({}, "", "/login");
    routeFetch({ "/api/auth/me": [401, { detail: {} }], "/api/auth/demo-accounts": [200, { ...DEMO_LISTING, demo_login: false }] });
    render(<App />);
    expect(await screen.findByText(/One-click demo access is on in the public demo/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enter as Ops (demo)" })).toBeNull();
    expect(screen.getByText("Sign in with an account").closest("details")!.open).toBe(true);
  });

  it("clicking a demo button calls POST /api/auth/demo-login with the role and opens that workspace", async () => {
    window.history.pushState({}, "", "/login");
    const posts: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
      if (init?.method === "POST") posts.push({ url, body: JSON.parse(String(init.body)) });
      if (url.startsWith("/api/auth/demo-login"))
        return json(200, { user: { id: "U3", email: "vio@bridger.demo", name: "Demo VIO Officer", agency: "VIO", agency_name: "VIO" } });
      if (url.startsWith("/api/auth/me")) return json(401, { detail: {} });
      if (url.startsWith("/api/auth/demo-accounts")) return json(200, DEMO_LISTING);
      return json(404, {});
    }));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Enter as VIO officer (demo)" }));
    await waitFor(() => expect(window.location.pathname).toBe("/portal/vio"));
    expect(posts).toContainEqual({ url: "/api/auth/demo-login", body: { role: "VIO" } });
    expect(posts.some((p) => JSON.stringify(p.body).includes("password"))).toBe(false);
  });

  it("/ops and /portal/frsc are sign-in pages when signed out, with that workspace's button first", async () => {
    for (const [path, first, eyebrow] of [["/ops", "Enter as Ops (demo)", "Bridger Operations"], ["/portal/frsc", "Enter as FRSC officer (demo)", "FRSC portal"]]) {
      window.history.pushState({}, "", path);
      routeFetch({ "/api/auth/me": [401, { detail: {} }], "/api/auth/demo-accounts": [200, DEMO_LISTING] });
      const view = render(<App />);
      expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
      expect(screen.getByText(eyebrow, { selector: "p" })).toBeInTheDocument();
      await screen.findByRole("button", { name: first }); // the demo listing loads after the heading
      const buttons = await within(document.querySelector("main [data-demo-access]") as HTMLElement).findAllByRole("button");
      expect(buttons.map((b) => b.textContent)[0]).toBe(first);
      expect(window.location.pathname).toBe(path);
      view.unmount();
    }
  });

  it("landing hero offers the four demo buttons", async () => {
    window.history.pushState({}, "", "/");
    routeFetch({ "/api/auth/me": [401, { detail: {} }], "/api/public/stats": [200, PUBLIC_STATS], "/api/auth/demo-accounts": [200, DEMO_LISTING] });
    render(<App />);
    for (const name of DEMO_LABELS) expect(await screen.findByRole("button", { name })).toBeInTheDocument();
    expect(screen.getByText("One-click demo access · no password")).toBeInTheDocument();
  });
});

describe("Session expiry", () => {
  it("a 401 on a signed-in request signs the user out and stops the portal polling", async () => {
    localStorage.removeItem("bridger.theme");
    window.history.pushState({}, "", "/portal/vio");
    let meStatus = 200;
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith("/api/auth/me")) {
        return new Response(JSON.stringify(meStatus === 200
          ? { user: { id: "U2", email: "vio@bridger.demo", name: "Demo VIO Officer", agency: "VIO", agency_name: "VIO" } }
          : { detail: {} }), { status: meStatus });
      }
      if (url.startsWith("/api/auth/demo-accounts")) {
        return new Response(JSON.stringify({ label: "Sandbox accounts · synthetic data", demo_login: true, accounts: [] }), { status: 200 });
      }
      // Every portal call fails: the session was cleared (e.g. by a demo reset).
      return new Response(JSON.stringify({ detail: { error: "UNAUTHENTICATED" } }), { status: 401 });
    }));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument(); // sign-in shown in place
    expect(window.location.pathname).toBe("/portal/vio");
    const portalCalls = calls.filter((c) => c.startsWith("/api/portal")).length;
    await new Promise((r) => setTimeout(r, 1300));
    expect(calls.filter((c) => c.startsWith("/api/portal")).length).toBe(portalCalls); // no further polling
    meStatus = 401;
  });
});

describe("VIO roadside verification panel", () => {
  it("starts a verification and shows the minimal result card", async () => {
    localStorage.removeItem("bridger.theme");
    window.history.pushState({}, "", "/portal/vio");
    const result = {
      request_id: "REQ-1", application_id: "DRV-DEMO-010", status: "COMPLETED", done: true, trigger: "VIO_ROADSIDE", mode: "LLM",
      progress: [{ step: 4, label: "Checked the FRSC licence record", outcome: "OK" }],
      result: { renewal_payment_confirmed: true, records_agree_across_agencies: true,
                licence: { licence_number: "KW-LIC-0010", licence_status: "VALID", licence_expiry: "2029-12-17", source: "FRSC (fresh read)" },
                case: { id: "CASE-X", status: "RESOLVED" }, time_taken_ms: 8200 },
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.startsWith("/api/auth/me")) return json({ user: { id: "U2", email: "vio@bridger.demo", name: "Demo VIO Officer", agency: "VIO", agency_name: "VIO" } });
      if (url === "/api/portal/vio/verifications" && init?.method === "POST") return json({ request_id: "REQ-1" }, 202);
      if (url.startsWith("/api/portal/vio/verifications/REQ-1")) return json(result);
      if (url.startsWith("/api/portal/summary")) return json({ agency: "VIO", agency_name: "VIO", cases: { open: 0, escalated: 0, resolved: 1, total: 1 }, approvals_waiting: 0, sandbox_health: { status: "UP", latency_ms: 3 }, automation_today: { bridger_actions_on_your_system: 1, policy_guarded_writes: 0, automatic_retries: 0 } });
      if (url.startsWith("/api/portal/cases")) return json({ cases: [] });
      if (url.startsWith("/api/portal/approvals")) return json({ approvals: [] });
      if (url.startsWith("/api/portal/activity")) return json({ events: [] });
      return json({}, 404);
    }));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Verify now" }));
    const card = await screen.findByTestId("roadside-result");
    expect(card).toHaveTextContent("Renewal payment confirmed");
    expect(card).toHaveTextContent("YES");
    expect(card).toHaveTextContent("VALID");
    expect(card).toHaveTextContent("CASE-X");
    expect(card).toHaveTextContent("8.2 s");
    expect(card.textContent?.toLowerCase()).not.toMatch(/fine|offence|penalt/);
  });
});

describe("M6f palette", () => {
  it("confirmed chips carry a check icon and every status chip has an icon plus a text label", async () => {
    const { Chip } = await import("../components/ui");
    const { container } = render(<div><Chip value="RESOLVED" /><Chip value="PENDING_SYNC" /><Chip value="CONFLICT" /><Chip value="UNAVAILABLE" /></div>);
    const chips = Array.from(container.querySelectorAll("[data-tone]"));
    expect(chips.map((c) => c.querySelector("svg")?.getAttribute("data-icon"))).toEqual(["check", "clock", "cross", "unknown"]);
    expect(chips.map((c) => c.textContent)).toEqual(["RESOLVED", "PENDING SYNC", "CONFLICT", "UNAVAILABLE"]);
  });

  it("shows the full-width sandbox strip on every screen", async () => {
    window.history.pushState({}, "", "/track");
    routeFetch({ "/api/auth/me": [401, {}] });
    render(<App />);
    const strip = screen.getByRole("note", { name: "" });
    expect(strip).toHaveTextContent("SIMULATED AGENCY DATA · SANDBOX — synthetic records");
  });
});
