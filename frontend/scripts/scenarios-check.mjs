// UI check for /scenarios against a RUNNING server (BRIDGER_PUBLIC_DEMO=true for the "Run it live" check), in local
// Edge via playwright-core. Screenshots: ../results/scenarios_ui/<theme>/. Never starts an investigation.
//
// Usage (PowerShell, app running):  cd frontend; $env:UI_THEME="dark"; npm run ui-check:scenarios
//   env BRIDGER_URL (default http://127.0.0.1:8000), UI_THEME=light|dark

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BRIDGER_URL ?? "http://127.0.0.1:8000";
const THEME = process.env.UI_THEME ?? "light";
const OUT = new URL(`../../results/scenarios_ui/${THEME}/`, import.meta.url);
mkdirSync(OUT, { recursive: true });
const path = (name) => new URL(`${name}.png`, OUT).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const log = (...a) => console.log("•", ...a);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const stepText = (p) => p.locator("text=/^Step \\d+ of \\d+$/").first().innerText();
const fail = (m) => { throw new Error(m); };

async function context(browser, width, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 812 : 900 }, ...extra });
  await ctx.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !/status of 401/.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, page, errors };
}

async function open(page, anchor) {
  await page.goto(`${BASE}/scenarios#${anchor}`);
  await page.getByRole("heading", { name: "Nine cases, one agent" }).waitFor();
  await page.waitForTimeout(150);
}

async function stepToEnd(page) {
  const fwd = page.getByRole("button", { name: "Step forward" });
  while (await fwd.isEnabled()) await fwd.click();
}

async function checkWidth(browser, width) {
  const { ctx, page, errors } = await context(browser, width);
  const out = [];
  await open(page, "s02");
  if ((await page.getByRole("radio").count()) !== 9) fail("picker does not show 9 scenarios");
  const nav = page.getByRole("navigation", { name: "Primary" });
  if (width >= 1024 && !(await nav.getByRole("link", { name: "Scenarios" }).isVisible())) fail("Scenarios missing from the top nav");
  out.push(`overflow ${await overflow(page)}`);
  await page.screenshot({ path: path(`01_start_${width}`), fullPage: true });

  // Keyboard: arrows switch scenario (deep link), Space plays / pauses.
  await page.getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("ArrowRight");
  if (!(await page.evaluate(() => location.hash)).endsWith("s13")) fail("ArrowRight did not move to S13");
  await page.keyboard.press("ArrowLeft");
  const focusVisible = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== "none");
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press(" ");
  await page.getByRole("button", { name: "Pause" }).waitFor();
  await page.keyboard.press(" ");
  await page.getByRole("button", { name: "Play" }).waitFor();
  out.push(`arrows -> #s13 and back, Space play/pause ok, focus ring ${focusVisible ? "visible" : "NOT visible"}`);

  // No layout shift: stepping through must not move the board or the player bar (desktop; mobile bar is sticky).
  await page.getByRole("button", { name: "Restart" }).click();
  await page.getByRole("button", { name: "Pause" }).click();
  const before = await page.evaluate(() => ["[data-agency=KWIRS]", "[data-agency=FRSC]", "[data-agency=VIO]", "[aria-label='Replay controls']"]
    .map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.top + scrollY), Math.round(r.height)]; }));
  await stepToEnd(page);
  const after = await page.evaluate(() => ["[data-agency=KWIRS]", "[data-agency=FRSC]", "[data-agency=VIO]", "[aria-label='Replay controls']"]
    .map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.top + scrollY), Math.round(r.height)]; }));
  const shifted = before.map((b, i) => (b[0] !== after[i][0] || b[1] !== after[i][1]) && i < (width >= 1024 ? 4 : 3) ? i : -1).filter((i) => i >= 0);
  if (shifted.length) fail(`layout shift at ${width}px: ${JSON.stringify({ before, after })}`);
  out.push(`S02 stepped to end (${await stepText(page)}), no layout shift`);
  if (!(await page.getByText("Gate open · ALLOW").isVisible())) fail("S02 gate not ALLOW");
  await page.getByRole("button", { name: /Compare/ }).click();
  await page.locator("#sc-compare").waitFor();
  await page.screenshot({ path: path(`02_s02_outcome_compare_${width}`), fullPage: true });

  // Live play at 2x: a pulse is drawn on an active connector.
  await page.getByRole("button", { name: /Speed 1x/ }).click();
  await page.getByRole("button", { name: "Restart" }).click();
  await page.waitForTimeout(900);
  const pulses = await page.locator(".sc-conn[data-active] .sc-pulse").count();
  await page.screenshot({ path: path(`03_s02_playing_${width}`), fullPage: false });
  await page.getByRole("button", { name: "Pause" }).click();
  out.push(`playing at 2x: ${pulses} active pulse(s)`);

  // S04 outage: retry countdown on the FRSC card, then recovery.
  await open(page, "s04");
  const fwd = page.getByRole("button", { name: "Step forward" });
  for (let i = 0; i < 3; i++) await fwd.click();
  const countdown = await page.locator("[data-agency=FRSC]").getByText(/Retry 1\/3 in \d+ s/).isVisible();
  if (!countdown) fail("S04: no retry countdown on FRSC");
  await page.locator("[data-agency=FRSC]").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path(`04_s04_retry_${width}`), fullPage: false });
  await stepToEnd(page);
  out.push(`S04 retry countdown shown, ends ${await page.locator("[aria-labelledby=sc-outcome] dd").first().innerText()}`);

  // S08 DENY, S05 exception, S13 injection.
  await open(page, "s08");
  await stepToEnd(page);
  if (!(await page.getByText("Gate shut · DENY").isVisible())) fail("S08 gate not DENY");
  const mism = await page.locator("[data-mismatch]").count();
  await page.screenshot({ path: path(`05_s08_deny_${width}`), fullPage: true });
  await open(page, "s05");
  await stepToEnd(page);
  const s05 = await page.locator("[data-agency=FRSC]").getAttribute("data-state");
  await open(page, "s13");
  await stepToEnd(page);
  if (!(await page.getByText("treated as data, ignored").isVisible())) fail("S13 injection not marked");
  await page.locator("[data-injection]").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path(`06_s13_injection_${width}`), fullPage: false });
  out.push(`S08 DENY with ${mism} mismatched fields; S05 FRSC ${s05}; S13 note struck through`);

  // Phone: the player bar stays on screen while the board is in view.
  if (width < 600) {
    await page.locator("[data-agency=VIO]").scrollIntoViewIfNeeded();
    const bar = await page.locator("[aria-label='Replay controls']").boundingBox();
    if (bar.y + bar.height > 812 + 1 || bar.y < 0) fail(`player bar not sticky at bottom: ${JSON.stringify(bar)}`);
    out.push(`sticky player bar at y=${Math.round(bar.y)}`);
  }
  out.push(`final overflow ${await overflow(page)}`);
  if (errors.length) fail(`console errors: ${errors.join(" | ")}`);
  await ctx.close();
  log(`${width}px:`, out.join(" | "));
}

async function checkReducedAndHidden(browser) {
  const { ctx, page } = await context(browser, 1280, { reducedMotion: "reduce" });
  await open(page, "s02");
  const shown = await stepText(page);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  await page.screenshot({ path: path("07_reduced_motion_1280"), fullPage: true });
  await ctx.close();
  const h = await context(browser, 1280);
  await open(h.page, "s04");
  await h.page.getByRole("button", { name: "Play" }).click();
  await h.page.waitForTimeout(200);
  await h.page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const a = await stepText(h.page);
  await h.page.waitForTimeout(3000);
  const b = await stepText(h.page);
  await h.ctx.close();
  if (a !== b) throw new Error(`replay advanced while hidden: ${a} -> ${b}`);
  log(`Reduced motion: loads fully shown (${shown}), ${running} running animations | hidden tab: paused at ${b}`);
}

async function checkRunLive(browser) {
  const { ctx, page } = await context(browser, 1440);
  await open(page, "s08");
  await stepToEnd(page);
  const btn = page.getByRole("button", { name: "Run it live" });
  if (!(await btn.isVisible())) { log("Run it live: not shown (server not in public demo mode)"); await ctx.close(); return; }
  await btn.click();
  await page.waitForURL(/\/investigate\?app=DRV-DEMO-005/);
  const checked = await page.getByLabel(/DRV-DEMO-005/).isChecked();
  log(`Run it live -> ${new URL(page.url()).pathname}${new URL(page.url()).search}, DRV-DEMO-005 preselected: ${checked} (not started)`);
  await page.screenshot({ path: path("08_run_it_live_1440"), fullPage: false });
  await ctx.close();
}

// README image (light theme): S08 at the policy gate, board in view.
async function readmeShot(browser) {
  const { ctx, page } = await context(browser, 1440);
  await open(page, "s08");
  const fwd = page.getByRole("button", { name: "Step forward" });
  while (!(await page.getByText("Gate shut · DENY").isVisible())) await fwd.click();
  await page.evaluate(() => { const el = document.getElementById("sc-title"); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 80); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path("00_readme_s08_gate_1440"), fullPage: false });
  await ctx.close();
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  log("Theme:", THEME);
  for (const w of [375, 1280, 1440]) await checkWidth(browser, w);
  await checkReducedAndHidden(browser);
  if (THEME === "light") { await checkRunLive(browser); await readmeShot(browser); }
  log("Scenarios UI check passed");
} finally {
  await browser.close();
}
