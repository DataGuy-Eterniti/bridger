import { fireEvent, render, screen } from "@testing-library/react";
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
  it("public landing page: hero, six numbered sections, live numbers from /api/public/stats", async () => {
    routeFetch({
      "/api/auth/me": [401, { detail: { error: "UNAUTHENTICATED" } }],
      "/api/public/stats": [200, PUBLIC_STATS],
    });
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: /Agentic coordination for government systems/ })).toBeInTheDocument();
    expect(screen.getByText("Kwara AI Summit 2.0 · Govern track")).toBeInTheDocument();
    for (const id of ["problem", "how", "portals", "safety", "results", "faq"]) {
      expect(document.getElementById(id)).not.toBeNull();
    }
    expect(await screen.findByText("Blocked requests")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument(); // security_rejections, from the API, not hard-coded
    expect(screen.getAllByText("SIMULATED AGENCY DATA · SANDBOX").length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: /FRSC UNAVAILABLE/ })).toBeInTheDocument(); // orbit statuses from the API
    expect(screen.getByRole("button", { name: "Portals" })).toHaveAttribute("aria-expanded", "false");
  });

  it("signed out: login page lists sandbox demo accounts", async () => {
    window.history.pushState({}, "", "/login");
    routeFetch({
      "/api/auth/me": [401, { detail: { error: "UNAUTHENTICATED" } }],
      "/api/auth/demo-accounts": [200, { label: "Sandbox accounts · synthetic data", password: "pw",
        accounts: [{ email: "vio@bridger.demo", name: "Demo VIO Officer", agency: "VIO", agency_name: "VIO" }] }],
    });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(await screen.findByText("vio@bridger.demo")).toBeInTheDocument();
    expect(screen.getByText("Sandbox accounts · synthetic data")).toBeInTheDocument();
    expect(screen.getAllByText("SIMULATED AGENCY DATA · SANDBOX").length).toBeGreaterThan(0);
    expect(screen.getAllByAltText("Bridger")[0]).toHaveAttribute("src", "/brand/primary-horizontal.svg"); // light default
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
    expect(screen.getAllByAltText("Bridger")[0]).toHaveAttribute("src", "/brand/primary-horizontal-reversed.svg");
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
        return new Response(JSON.stringify({ label: "Sandbox accounts · synthetic data", password: "pw", accounts: [] }), { status: 200 });
      }
      // Every portal call fails: the session was cleared (e.g. by a demo reset).
      return new Response(JSON.stringify({ detail: { error: "UNAUTHENTICATED" } }), { status: 401 });
    }));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument(); // dropped to /login
    expect(window.location.pathname).toBe("/login");
    const portalCalls = calls.filter((c) => c.startsWith("/api/portal")).length;
    await new Promise((r) => setTimeout(r, 1300));
    expect(calls.filter((c) => c.startsWith("/api/portal")).length).toBe(portalCalls); // no further polling
    meStatus = 401;
  });
});
