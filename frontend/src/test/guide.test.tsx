import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { GUIDE_KEY, INITIAL, guideReducer, loadGuide, saveGuide, targetsFor, type GuideState } from "../guide/guideState";
import { guideVisible } from "../guide/Guide";

const at = (step: number, extra: Partial<GuideState> = {}): GuideState => ({ ...INITIAL, step, ...extra });

describe("guide step logic", () => {
  it("Next / Back / Skip / Restart / minimise", () => {
    let s = guideReducer(INITIAL, { type: "next" });
    expect(s.step).toBe(2);
    s = guideReducer(s, { type: "back" });
    expect(s.step).toBe(1);
    expect(guideReducer(s, { type: "back" }).step).toBe(1);
    expect(guideReducer(at(7), { type: "next" })).toMatchObject({ step: 7, done: true });
    expect(guideReducer(at(7, { done: true }), { type: "back" })).toMatchObject({ step: 7, done: false });
    expect(guideReducer(at(4), { type: "skip" }).status).toBe("off");
    expect(guideReducer(at(4, { status: "off" }), { type: "reopen" })).toMatchObject({ step: 4, status: "open" });
    expect(guideReducer(at(4), { type: "minimise" }).status).toBe("min");
    expect(guideReducer(at(5, { caseId: "C1", done: true }), { type: "restart" })).toEqual(INITIAL);
  });

  it("auto-advances only on the matching run, from the matching step", () => {
    const started = { type: "signal" as const, signal: { kind: "run-started" as const, app: "DRV-DEMO-001", id: "INV-1" } };
    expect(guideReducer(at(2), started)).toMatchObject({ step: 3, invId: "INV-1" });
    expect(guideReducer(at(1), started).step).toBe(1); // a run before step 2 does not jump ahead
    expect(guideReducer(at(2), { type: "signal", signal: { kind: "run-started", app: "DRV-DEMO-005", id: "X" } }).step).toBe(2);

    const ended = (app: string, status: string | null, caseId: string | null = null) =>
      ({ type: "signal" as const, signal: { kind: "run-ended" as const, app, id: "INV", status, caseId } });
    expect(guideReducer(at(3), ended("DRV-DEMO-001", "RESOLVED")).step).toBe(4);
    expect(guideReducer(at(4), ended("DRV-DEMO-003", "RESOLVED")).step).toBe(4); // only BLOCKED advances step 4
    expect(guideReducer(at(4), ended("DRV-DEMO-003", "BLOCKED", "CASE-9"))).toMatchObject({ step: 5, caseId: "CASE-9" });

    const saved = { type: "signal" as const, signal: { kind: "endorsement-saved" as const, app: "DRV-DEMO-003" } };
    expect(guideReducer(at(5), saved).step).toBe(6);
    expect(guideReducer(at(2), saved).step).toBe(2);
    expect(guideReducer(at(5, { status: "off" }), saved).step).toBe(5); // skipped guide stays put
  });

  it("highlights the element each step points at, per page", () => {
    expect(targetsFor(at(2), "/ops")).toEqual(["tab-investigate"]);
    expect(targetsFor(at(2), "/investigate")).toEqual(["app-DRV-DEMO-001", "start-investigation"]);
    expect(targetsFor(at(3), "/investigate/INV-1")).toEqual(["timeline"]);
    expect(targetsFor(at(4), "/investigate/INV-1")).toContain("policy-allow");
    expect(targetsFor(at(4), "/investigate/INV-1")).toContain("verdict-status");
    expect(targetsFor(at(5), "/portal/vio")).toEqual(["endorsement-form"]);
    expect(targetsFor(at(6), "/cases/CASE-9")).toEqual(["case-status"]);
    expect(targetsFor(at(7, { done: true }), "/track")).toEqual([]);
  });

  it("is shown to Ops on every step, to the VIO tab on steps 5-6, never on the landing page", () => {
    expect(guideVisible(at(1), "BRIDGER_OPS", "/ops")).toBe(true);
    expect(guideVisible(at(1), "BRIDGER_OPS", "/")).toBe(false);
    expect(guideVisible(at(1, { status: "off" }), "BRIDGER_OPS", "/ops")).toBe(false);
    expect(guideVisible(at(5), "VIO", "/portal/vio")).toBe(true);
    expect(guideVisible(at(3), "VIO", "/portal/vio")).toBe(false);
    expect(guideVisible(at(7), undefined, "/scenarios")).toBe(true);
    expect(guideVisible(null, "BRIDGER_OPS", "/ops")).toBe(false);
  });

  it("persists in localStorage and survives bad data", () => {
    saveGuide(at(4, { status: "min", caseId: null }));
    expect(loadGuide()).toMatchObject({ step: 4, status: "min" });
    window.localStorage.setItem(GUIDE_KEY, "{not json");
    expect(loadGuide()).toBeNull();
    window.localStorage.setItem(GUIDE_KEY, JSON.stringify({ step: 99, status: "open" }));
    expect(loadGuide()?.step).toBe(7);
  });
});

// ------------------------------------------------------------------ rendered

const OPS = { id: "u1", email: "ops@bridger.demo", name: "Ops Demo", agency: "BRIDGER_OPS" };
const DEMO_ON = { label: "Sandbox accounts · synthetic data", demo_login: true, accounts: [] };

function routeFetch(routes: Record<string, [number, unknown]>) {
  const fn = vi.fn(async (url: string, _init?: RequestInit) => {
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    const [status, body] = key ? routes[key] : url.startsWith("/api/cases") ? [200, { cases: [] }] : [200, {}];
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
});

describe("guide card", () => {
  it("opens for Ops in demo mode, offers a reset when DRV-DEMO-001 was already used, minimises on Esc", async () => {
    const fetchMock = routeFetch({
      "/api/auth/me": [200, { user: OPS }],
      "/api/auth/demo-accounts": [200, DEMO_ON],
      "/api/investigations?application_id=DRV-DEMO-001": [200, { investigations: [{ id: "INV-old" }] }],
      "/api/investigations?application_id=DRV-DEMO-003": [200, { investigations: [] }],
      "/api/demo/reset": [200, { ok: true }],
    });
    window.history.pushState({}, "", "/cases");
    render(<App />);
    const card = await screen.findByRole("region", { name: "Judge guide" });
    expect(card).toHaveTextContent("Guide · step 1 of 7");
    expect(card).toHaveTextContent("You're the operations officer");
    expect(loadGuide()).toMatchObject({ step: 1, status: "open" });

    fireEvent.click(await screen.findByRole("button", { name: "Reset the demo data" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => u === "/api/demo/reset" && i?.method === "POST")).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Open Investigate, choose DRV-DEMO-001, click Start.")).toBeInTheDocument();
    expect(loadGuide()?.step).toBe(2);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(await screen.findByRole("button", { name: /Guide · step 2 of 7/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Judge guide" })).toBeNull();
    expect(loadGuide()?.status).toBe("min");
  });

  it("is not shown when demo mode is off, and the Ops header has no Guide button", async () => {
    routeFetch({
      "/api/auth/me": [200, { user: OPS }],
      "/api/auth/demo-accounts": [200, { ...DEMO_ON, demo_login: false }],
    });
    window.history.pushState({}, "", "/cases");
    render(<App />);
    await screen.findByRole("link", { name: "Audit trail" });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("region", { name: "Judge guide" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Guide" })).toBeNull();
  });

  it("the Guide button reopens a skipped guide at the step it was on", async () => {
    saveGuide(at(4, { status: "off" }));
    routeFetch({ "/api/auth/me": [200, { user: OPS }], "/api/auth/demo-accounts": [200, DEMO_ON] });
    window.history.pushState({}, "", "/cases");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Guide" }));
    const card = await screen.findByRole("region", { name: "Judge guide" });
    expect(card).toHaveTextContent("Guide · step 4 of 7");
    expect(card).toHaveTextContent("Now try DRV-DEMO-003");
  });
});
