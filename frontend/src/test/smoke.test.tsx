import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ROLE_HEADER, setRole } from "../api";
import App from "../App";

function mockFetch(body: unknown = {}, status = 200) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setRole("officer");
});

describe("API client", () => {
  it("sends the sandbox role header on every request", async () => {
    const fetchMock = mockFetch({ ok: true });
    setRole("citizen");
    await api("/api/citizen/applications/DRV-DEMO-001");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get(ROLE_HEADER)).toBe("citizen");

    setRole("officer");
    await api("/api/metrics");
    const [, init2] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(init2.headers).get(ROLE_HEADER)).toBe("officer");
  });

  it("raises ApiError with Retry-After on 429", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429, headers: { "Retry-After": "7" } })));
    await expect(api("/api/demo/reset", { method: "POST" })).rejects.toMatchObject({ status: 429, retryAfter: 7 });
  });
});

describe("App", () => {
  it("renders the shell with logo, sandbox badge and role switch", async () => {
    const metrics = {
      investigations_total: 3, investigations_by_status: {}, investigations_by_mode: { LLM: 2 }, cases_open: 1,
      cases_resolved: 1, cases_escalated: 1, cases_total: 2, autonomous_resolutions: 1, policy_allow: 1, policy_deny: 0,
      security_rejections: 0, retry_jobs_by_status: {}, retry_attempts: 0, pending_authorisations: 0,
      llm_investigations_used: 2, llm_investigations_cap: 40, llm_tokens_all_time: 1234, llm_cost_usd_all_time: null,
      total_tokens: 1234, token_budget: 2000000,
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const body = url.startsWith("/api/metrics") ? metrics : url.startsWith("/api/agencies") ? { agencies: [] } : { cases: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    render(<App />);
    expect(screen.getByAltText("Bridger")).toHaveAttribute("src", "/brand/primary-horizontal-reversed.svg");
    expect(screen.getAllByText("SIMULATED AGENCY DATA · SANDBOX").length).toBeGreaterThan(0);
    expect(screen.getByRole("group", { name: "Sandbox role" })).toBeInTheDocument();
    expect(await screen.findByText("Licence workflow coordination")).toBeInTheDocument();
    expect(await screen.findByText("1,234")).toBeInTheDocument(); // numbers come from /api/metrics, not hard-coded
  });
});
