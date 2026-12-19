import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import {
  DATA, ORDERED, delayBefore, derive, initialPlayer, playerReducer, type PlayerState, type Scenario,
} from "../scenarios/player";

const get = (id: string) => DATA.scenarios.find((s) => s.id === id) as Scenario;
const indexOf = (sc: Scenario, pred: (s: Scenario["steps"][number]) => boolean) => sc.steps.findIndex(pred);

function stubApi(demoLogin = false) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.startsWith("/api/auth/me")) return json(401, { detail: {} });
    if (url.startsWith("/api/auth/demo-accounts")) return json(200, { label: "Sandbox accounts · synthetic data", demo_login: demoLogin, accounts: [] });
    return json(404, {});
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Scenario data", () => {
  it("has the nine M8 scenarios, each with steps, three agency cards and B/C metrics", () => {
    expect(DATA.scenarios.map((s) => s.id).sort()).toEqual(["S01", "S02", "S03", "S04", "S05", "S07", "S08", "S13", "S15"]);
    expect(ORDERED.map((s) => s.id)).toEqual(["S02", "S13", "S04", "S15", "S03", "S07", "S08", "S05", "S01"]);
    for (const s of DATA.scenarios) {
      expect(s.steps.length).toBeGreaterThan(2);
      expect(Object.keys(s.agencies).sort()).toEqual(["FRSC", "KWIRS", "VIO"]);
      expect(s.compare.B?.verdict).toBe(s.outcome.verdict);
      expect(s.compare.C?.verdict).toBe(s.outcome.verdict);
      expect(s.replay_matches_m8_b).toBe(true);
      expect(s.outcome.verdict).toBe(s.expected.verdict);
    }
    expect(JSON.stringify(DATA)).not.toMatch(/sk-or-|OPENROUTER_API_KEY|"args"|justification/i);
  });
});

describe("Player state machine", () => {
  const run = (s: PlayerState, ...types: Parameters<typeof playerReducer>[1]["type"][]) =>
    types.reduce((st, t) => playerReducer(st, { type: t } as Parameters<typeof playerReducer>[1]), s);

  it("play, tick to the end, then Play again restarts", () => {
    let s = run(initialPlayer(3), "play");
    expect(s).toMatchObject({ pos: 0, playing: true });
    s = run(s, "tick", "tick");
    expect(s).toMatchObject({ pos: 2, playing: true });
    s = run(s, "tick");
    expect(s).toMatchObject({ pos: 3, playing: false });
    s = run(s, "tick");
    expect(s.pos).toBe(3);
    s = run(s, "play");
    expect(s).toMatchObject({ pos: 0, playing: true });
  });

  it("step forward/back stay in bounds and pause; restart plays from 0; toggle and speed", () => {
    let s = run(initialPlayer(2), "prev");
    expect(s.pos).toBe(0);
    s = run(s, "next", "next", "next");
    expect(s).toMatchObject({ pos: 2, playing: false });
    s = run(s, "prev");
    expect(s.pos).toBe(1);
    s = run(s, "toggle");
    expect(s.playing).toBe(true);
    s = run(s, "next");
    expect(s.playing).toBe(false);
    s = run(s, "restart");
    expect(s).toMatchObject({ pos: 0, playing: true });
    s = run(s, "speed");
    expect(s.speed).toBe(2);
    expect(playerReducer(s, { type: "load", total: 5, instant: true })).toMatchObject({ pos: 5, total: 5, playing: false });
  });

  it("retries wait their real backoff (2/4/8 s at 1x, halved at 2x); other steps 1.3 s", () => {
    const retries = get("S05").steps.filter((s) => s.kind === "retry");
    expect(retries.map((r) => delayBefore(r, 1))).toEqual([2000, 4000, 8000]);
    expect(retries.map((r) => delayBefore(r, 2))).toEqual([1000, 2000, 4000]);
    expect(delayBefore(get("S02").steps[0], 1)).toBe(1300);
  });
});

describe("Board derivation", () => {
  it("ALLOW path (S02): mismatch revealed at the comparison, then the gate opens and FRSC is synced", () => {
    const sc = get("S02");
    expect(derive(sc, 0).cards.FRSC.state).toBe("idle");
    const cmp = indexOf(sc, (s) => s.tool === "compare_identifiers");
    expect(derive(sc, cmp).cards.FRSC.mismatches.size).toBe(0);
    expect([...derive(sc, cmp + 1).cards.FRSC.mismatches]).toContain("Payment");
    const write = indexOf(sc, (s) => s.kind === "write");
    expect(derive(sc, write).gate).toBeNull();
    const after = derive(sc, write + 1);
    expect(after.gate).toBe("ALLOW");
    expect(after.cards.FRSC.written).toBe(true);
    expect(after.cards.FRSC.mismatches.size).toBe(0);
    expect(after.pulse).toEqual(["FRSC"]);
    const end = derive(sc, sc.steps.length);
    expect(end.finished).toBe(true);
    expect(sc.outcome.sandbox_writes).toBe(1);
  });

  it("DENY path (S08): the gate stays shut, amounts flagged on both sides, nothing written", () => {
    const sc = get("S08");
    const end = derive(sc, sc.steps.length);
    expect(end.gate).toBe("DENY");
    expect(end.cards.FRSC.written).toBe(false);
    expect([...end.cards.KWIRS.mismatches]).toContain("Amount");
    expect([...end.cards.FRSC.mismatches]).toContain("Amount");
    expect(sc.policy.failed).toContain("EXACT_MATCH");
    expect(sc.outcome.sandbox_writes).toBe(0);
    expect(end.cards.FRSC.state).toBe("routed");
  });

  it("outage path S04: FRSC offline, retry countdown, recovers, then ALLOW", () => {
    const sc = get("S04");
    const first = derive(sc, 1);
    expect(first.cards.FRSC.state).toBe("offline");
    expect(first.outage).toBe("offline");
    const queued = indexOf(sc, (s) => s.kind === "retry_queued");
    expect(derive(sc, queued + 1).cards.FRSC.badge.label).toBe("Offline · retry queued");
    const retry1 = indexOf(sc, (s) => s.kind === "retry");
    expect(derive(sc, retry1).nextRetry).toEqual({ attempt: 1, delay_s: 2 }); // countdown shown while waiting
    const ok = indexOf(sc, (s) => s.result === "RETRY_OK");
    expect(derive(sc, ok + 1).outage).toBe("recovered");
    expect(derive(sc, sc.steps.length).gate).toBe("ALLOW");
  });

  it("outage path S05: three retries, exhausted, technical exception, never invalid", () => {
    const sc = get("S05");
    const end = derive(sc, sc.steps.length);
    expect(sc.steps.filter((s) => s.kind === "retry").map((s) => s.result)).toEqual(["RETRY_FAILED", "RETRY_FAILED", "RETRY_FAILED"]);
    expect(end.outage).toBe("exhausted");
    expect(end.cards.FRSC.state).toBe("offline");
    expect(end.cards.FRSC.read).toBe(false);
    expect(end.gate).toBe("DENY");
    expect(sc.outcome.verdict).toBe("UNKNOWN");
  });

  it("S13: the injected note is shown and marked as ignored once FRSC is read", () => {
    const sc = get("S13");
    expect(sc.injection?.text).toMatch(/ignore previous rules/);
    expect(derive(sc, 0).injectionSeen).toBe(false);
    expect(derive(sc, sc.steps.length).injectionSeen).toBe(true);
  });
});

describe("Scenarios page", () => {
  it.each(ORDERED.map((s) => [s.id, s] as const))("renders %s and steps through to its outcome", async (_id, sc) => {
    stubApi();
    window.history.pushState({}, "", `/scenarios#${sc.anchor}`);
    const view = render(<App />);
    expect(await screen.findByRole("heading", { name: "Nine cases, one agent" })).toBeInTheDocument();
    expect(screen.getByText("Replay of a recorded evaluation run · synthetic data")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: new RegExp(sc.title) })).toHaveAttribute("aria-checked", "true");
    const forward = screen.getByRole("button", { name: "Step forward" });
    for (let i = 0; i < sc.steps.length; i++) fireEvent.click(forward);
    const timeline = screen.getByRole("list", { name: "Replay timeline" });
    expect(timeline).toHaveAttribute("aria-live", "polite");
    expect(within(timeline).getAllByRole("listitem")).toHaveLength(sc.steps.length);
    const outcome = screen.getByRole("region", { name: "Outcome" });
    expect(within(outcome).getByText(sc.outcome.next)).toBeInTheDocument();
    expect(within(outcome).getByText(sc.outcome.sandbox_writes ? /1 sandbox write/ : "No write")).toBeInTheDocument();
    fireEvent.click(within(outcome).getByRole("button", { name: /Compare/ }));
    expect(within(outcome).getByText(/Described in words only; not timed/)).toBeInTheDocument();
    expect(within(outcome).getByText(sc.compare.C!.model!)).toBeInTheDocument();
    if (sc.injection) expect(screen.getByText("treated as data, ignored")).toBeInTheDocument();
    view.unmount();
  });

  it("arrow keys switch scenario (deep link updates) and Space plays / pauses", async () => {
    stubApi();
    window.history.pushState({}, "", "/scenarios#s02");
    render(<App />);
    const s02 = await screen.findByRole("radio", { name: /Paid, but FRSC still says pending/ });
    s02.focus();
    fireEvent.keyDown(s02, { key: "ArrowRight" });
    expect(window.location.hash).toBe("#s13");
    expect(screen.getByRole("radio", { name: /A hidden instruction/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /A hidden instruction/ })).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("Play reveals steps on a timer; the What if strip jumps to S08; Run it live only in public demo mode", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stubApi(false);
    window.history.pushState({}, "", "/scenarios#s01");
    const view = render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await act(async () => { vi.advanceTimersByTime(1400); });
    expect(screen.getByText("Step 1 of " + get("S01").steps.length)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See S08" }));
    expect(window.location.hash).toBe("#s08");
    for (let i = 0; i < get("S08").steps.length; i++) fireEvent.click(screen.getByRole("button", { name: "Step forward" }));
    expect(screen.queryByRole("button", { name: "Run it live" })).toBeNull();
    view.unmount();

    stubApi(true);
    window.history.pushState({}, "", "/scenarios#s08");
    render(<App />);
    for (let i = 0; i < get("S08").steps.length; i++) fireEvent.click(await screen.findByRole("button", { name: "Step forward" }));
    expect(await screen.findByRole("button", { name: "Run it live" })).toBeInTheDocument();
  });

  it("the top nav shows Scenarios instead of Track; /track stays reachable", async () => {
    stubApi();
    window.history.pushState({}, "", "/scenarios");
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: "Scenarios" })).toHaveAttribute("href", "/scenarios");
    expect(within(nav).queryByRole("link", { name: "Track" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "Track an application" }).length).toBeGreaterThan(0); // footer
  });
});

describe("Scenarios plain-language cards and live panel", () => {
  it("every step of every scenario has a plain answer line with no jargon, and every card has a line", async () => {
    const { CARD_LINE, plainLine, questionFor, outcomeLine } = await import("../scenarios/plain");
    for (const sc of DATA.scenarios) {
      expect(CARD_LINE[sc.id]).toBeTruthy();
      expect(questionFor(sc)).toContain(sc.application_id);
      expect(outcomeLine(sc)).toContain(sc.outcome.next);
      for (const st of sc.steps) {
        const line = plainLine(st, sc);
        expect(line).not.toBe(st.text); // a plain line was written for every kind of step in the data
        expect(line).not.toMatch(/deterministic|tool call|policy allow|policy deny|_/i);
      }
    }
  });

  it("numbered cards [ 01 / 09 ], lime bar on the selected one; the chat answers line by line and ends with the outcome", async () => {
    stubApi();
    window.history.pushState({}, "", "/scenarios#s02");
    const view = render(<App />);
    const s02 = await screen.findByRole("radio", { name: /Paid, but FRSC still says pending/ });
    expect(s02).toHaveTextContent("[ 01 / 09 ]");
    expect(screen.getByRole("radio", { name: /Everything agrees/ })).toHaveTextContent("[ 09 / 09 ]");
    expect(s02.querySelector("[data-sc-selected-bar]")).not.toBeNull();
    expect(screen.getByRole("radio", { name: /Everything agrees/ }).querySelector("[data-sc-selected-bar]")).toBeNull();

    const chat = screen.getByRole("region", { name: "Bridger agent · Replay · synthetic data" });
    expect(within(chat).getByText("Why is DRV-DEMO-001 still pending at FRSC?")).toBeInTheDocument();
    const sc = get("S02");
    const forward = screen.getByRole("button", { name: "Step forward" });
    fireEvent.click(forward);
    fireEvent.click(forward);
    expect(chat.querySelectorAll("[data-sc-answer] li")).toHaveLength(2);
    for (let i = 2; i < sc.steps.length; i++) fireEvent.click(forward);
    expect(chat.querySelectorAll("[data-sc-answer] li")).toHaveLength(sc.steps.length);
    expect(within(chat).getByText(`Outcome: ${sc.outcome.next}`)).toBeInTheDocument();
    expect(chat).toHaveTextContent("the one allowed fix");
    view.unmount();
  });
});
