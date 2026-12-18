import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import App from "../App";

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

describe("App", () => {
  it("signed out: shows the login page with sandbox demo accounts and the sandbox badge", async () => {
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
    expect(screen.getByAltText("Bridger")).toHaveAttribute("src", "/brand/primary-horizontal-reversed.svg");
  });

  it("Bridger Operations user: overview with numbers from /api/metrics and the signed-in banner", async () => {
    routeFetch({
      "/api/auth/me": [200, { user: { id: "U1", email: "ops@bridger.demo", name: "Demo Operations Officer", agency: "BRIDGER_OPS", agency_name: "Bridger Operations" } }],
      "/api/metrics": [200, METRICS],
      "/api/agencies": [200, { agencies: [] }],
      "/api/cases": [200, { cases: [] }],
    });
    render(<App />);
    expect(await screen.findByText("Licence workflow coordination")).toBeInTheDocument();
    expect(await screen.findByText("1,234")).toBeInTheDocument(); // numbers come from /api/metrics, not hard-coded
    expect(screen.getByText("Demo Operations Officer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});
