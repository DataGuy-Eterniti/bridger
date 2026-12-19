// End-to-end UI check against a RUNNING server (default http://127.0.0.1:8000), driven in the locally installed
// Microsoft Edge via playwright-core (no browser download). Screenshots go to ../results/<UI_OUT>/.
//
// Flow (M6c): public landing (+ Portals menu) -> login -> Bridger Ops: reset, golden path DRV-DEMO-001 (AI),
// case detail, audit, then DRV-DEMO-003 (AI) -> sign out -> VIO portal: record the endorsement -> case resolves ->
// public citizen tracker -> phone-width checks.
// M6g: orbit node labels never clip (scrollWidth <= clientWidth) and node cards stay inside the orbit at 1280, 1440,
// 1920 and 375 px; glass event cards show only at >= 1280 px and never overlap the hero copy; the page is scrolled
// through before full-page screenshots so scroll-revealed sections are captured.
//
// Usage (PowerShell, app running):  cd frontend; npm run ui-check
//   env BRIDGER_URL, UI_MODE=llm|deterministic, UI_THEME=light|dark, UI_OUT (default m6d_ui/<theme>)

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BRIDGER_URL ?? "http://127.0.0.1:8000";
const MODE = process.env.UI_MODE ?? "llm";
const THEME = process.env.UI_THEME ?? "light";
const OUT = new URL(`../../results/${process.env.UI_OUT ?? `m6d_ui/${THEME}`}/`, import.meta.url);
mkdirSync(OUT, { recursive: true });
// Scroll-reveal (M6g) only shows a section once it has entered the viewport: scroll through first.
const revealAll = (page) => page.evaluate(async () => {
  if (!document.querySelector("[data-reveal='pending']")) return;
  for (let y = 0; y < document.documentElement.scrollHeight; y += Math.round(window.innerHeight * 0.6)) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 60));
  }
  await new Promise((r) => setTimeout(r, 800));
});
const shot = async (page, name, fullPage = true) => {
  if (fullPage) await revealAll(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  return page.screenshot({ path: new URL(`${name}.png`, OUT).pathname.replace(/^\/([A-Za-z]:)/, "$1"), fullPage });
};
const log = (...a) => console.log("•", ...a);
const squash = (t, n = 300) => t.replace(/\s+/g, " ").trim().slice(0, n);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// M6g: orbit labels + node bounds, glass cards placement, at one viewport width.
async function checkLandingMotionLayout(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const page = await ctx.newPage();
  await page.goto(BASE + "/");
  await page.getByText("Blocked requests").waitFor();
  // With the participant's loop video present (public/media), section 02 shows the video instead of the orbit.
  let section02;
  if (await page.locator("[data-loop-video]").count()) {
    section02 = `loop video ${await checkLoopVideo(page)} (orbit replaced by the video)`;
  } else {
    const orbit = page.locator("[data-orbit]");
    await orbit.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const o = document.querySelector("[data-orbit]").getBoundingClientRect();
      return [...document.querySelectorAll("[data-orbit-node]")].map((n) => {
        const b = n.getBoundingClientRect();
        const l = n.querySelector("[data-orbit-label]");
        return { text: l.textContent.trim(), clipped: l.scrollWidth > l.clientWidth,
                 inside: b.left >= o.left - 0.5 && b.top >= o.top - 0.5 && b.right <= o.right + 0.5 && b.bottom <= o.bottom + 0.5 };
      });
    });
    const bad = r.filter((n) => n.clipped || !n.inside);
    if (r.length !== 3 || bad.length) throw new Error(`Orbit layout at ${width}px: ${JSON.stringify(r)}`);
    section02 = `orbit labels ${r.map((n) => n.text).join(" | ")} -> none clipped, all inside the orbit`;
  }
  const cards = page.locator("[data-glass-card]");
  const shown = await cards.first().isVisible();
  if (shown !== width >= 1280) throw new Error(`Glass cards visible=${shown} at ${width}px`);
  let clashes = [];
  if (shown) {
    await page.evaluate(() => window.scrollTo(0, 0));
    clashes = await page.evaluate(() => {
      const hero = document.querySelector("main > section");
      const copy = [hero.querySelector("h1"), hero.querySelector("h1 + p"), ...hero.querySelectorAll("a"), hero.querySelector("ol")]
        .filter(Boolean).map((e) => e.getBoundingClientRect());
      const hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      return [...document.querySelectorAll("[data-glass-card]")].flatMap((c, i) =>
        copy.filter((k) => hit(c.getBoundingClientRect(), k)).map(() => `card ${i}`));
    });
    if (clashes.length) throw new Error(`Glass cards overlap hero copy at ${width}px: ${clashes.join(", ")}`);
  }
  log(`${width} px:`, section02, "| glass cards:", shown ? "shown, no overlap with hero copy" : "hidden");
  await ctx.close();
}

// Loop video in section 02: muted, looped, inline, preload none, decorative, poster first, plays only on screen.
async function checkLoopVideo(page) {
  const video = page.locator("[data-loop-video] video");
  const attrs = await video.evaluate((v) => ({ muted: v.muted, loop: v.loop, inline: v.playsInline, preload: v.preload,
    poster: v.getAttribute("poster"), hidden: v.getAttribute("aria-hidden"), paused: v.paused, t: v.currentTime }));
  if (!attrs.muted || !attrs.loop || !attrs.inline || attrs.preload !== "none" || !attrs.poster || attrs.hidden !== "true" || !attrs.paused || attrs.t !== 0)
    throw new Error(`Loop video attributes before scrolling: ${JSON.stringify(attrs)}`);
  const caption = await page.locator("[data-loop-video] figcaption").innerText();
  if (!/illustrative animation/i.test(caption)) throw new Error(`Loop video caption: ${caption}`);
  await page.evaluate(() => document.querySelector("[data-loop-video]").scrollIntoView({ block: "center" }));
  await page.waitForFunction(() => { const v = document.querySelector("[data-loop-video] video"); return !v.paused && v.currentTime > 0.5; }, null, { timeout: 15_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => document.querySelector("[data-loop-video] video").paused, null, { timeout: 5_000 });
  const box = await page.locator("[data-loop-video]").boundingBox();
  const vw = await page.evaluate(() => window.innerWidth);
  if (box.x < 0 || box.x + box.width > vw) throw new Error(`Loop video outside the viewport: ${JSON.stringify(box)}`);
  return `poster first, plays on screen, pauses off screen, ${Math.round(box.width)}x${Math.round(box.height)} px, caption "${caption}"`;
}

async function signIn(page, agencyName) {
  await page.goto(BASE + "/login");
  await page.getByRole("button", { name: `Use ${agencyName} demo account` }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Signed in as").first().waitFor();
  log(`Signed in as "${agencyName}" ->`, new URL(page.url()).pathname);
}

async function signOut(page) {
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
}

async function investigate(page, app) {
  await page.getByRole("link", { name: "Investigate", exact: true }).click();
  await page.getByLabel(new RegExp(app)).check();
  await page.getByRole("button", { name: MODE === "llm" ? "AI agent" : "Deterministic" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await page.getByRole("heading", { name: "Verdict" }).waitFor({ timeout: 120_000 });
  const tools = await page.locator("ol[aria-live] li").filter({ hasText: "TOOL RESULT" }).locator("span.font-mono.text-text").allInnerTexts();
  const verdict = page.locator("section", { has: page.getByRole("heading", { name: "Verdict" }) });
  const framed = await page.locator("div.rounded-lg", { has: page.locator("ol[aria-live]") }).count();
  log(`${app} | badge:`, await page.locator("text=/^AI · |DETERMINISTIC FALLBACK — not AI inference/").first().innerText(),
      "| timeline inside browser frame:", framed > 0);
  log("  tools:", tools.filter((t) => /^[a-z_]+$/.test(t)).join(" -> "));
  log("  verdict:", squash(await verdict.innerText(), 220));
  return verdict;
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const consoleErrors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  // 1. Public landing
  await page.goto(BASE + "/");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.getByText("Blocked requests").waitFor();
  log("Theme:", await page.evaluate(() => document.documentElement.dataset.theme), "| logo:",
      await page.getByRole("banner").getByAltText("Bridger").getAttribute("src"),
      "| toggle:", await page.getByRole("button", { name: /Switch to (dark|light) theme/ }).first().getAttribute("aria-label"));
  log("Landing h1:", await page.getByRole("heading", { level: 1 }).innerText(), "| h1 count:",
      await page.getByRole("heading", { level: 1 }).count(), "| FAQ h2:",
      await page.getByRole("heading", { level: 2, name: "Frequently asked questions" }).count());
  log("Grid-net layers on landing:", await page.locator(".grid-net").count());
  log("Landing kickers:", (await page.locator("main p.kicker").allInnerTexts()).map((k) => squash(k, 40)).join(" | "));
  if (await page.locator("[data-loop-video]").count()) log("Section 02 visual: loop video (public/media), orbit not shown");
  else log("Orbit:", await page.getByRole("img", { name: /Bridger coordinating/ }).getAttribute("aria-label"));
  log("Landing sandbox badges:", await page.getByText("SIMULATED AGENCY DATA · SANDBOX").count(), "| footer event logos:",
      await page.locator("footer img[src^='/event/']").count());
  await shot(page, "01_landing");
  await page.getByRole("button", { name: "Portals" }).click();
  log("Portals menu:", (await page.locator("header li a span.font-medium").allInnerTexts()).join(", "));
  await shot(page, "02_portals_menu", false);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Can the AI change agency records?" }).click();
  log("FAQ item expanded:", await page.getByRole("button", { name: "Can the AI change agency records?" }).getAttribute("aria-expanded"));
  for (const w of [1280, 1440, 1920, 375]) await checkLandingMotionLayout(browser, w);

  // 2. Ops: reset + golden path + 003
  await page.goto(BASE + "/login");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await shot(page, "03_login");
  await signIn(page, "Bridger Operations");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  log("Reset demo ->", await page.getByRole("status").filter({ hasText: /Demo reset|limited/ }).first().innerText());
  await page.getByText("No cases yet").waitFor();
  await shot(page, "04_ops_overview");
  const verdict001 = await investigate(page, "DRV-DEMO-001");
  await shot(page, "05_ops_investigation_001");
  await verdict001.locator("a[href^='/cases/']").first().click();
  await page.getByRole("heading", { name: "KW-IRS", exact: true }).waitFor();
  await page.waitForTimeout(400);
  log("Case detail history:", squash(await page.locator("section", { has: page.getByRole("heading", { name: "History" }) }).innerText(), 160));
  await shot(page, "06_case_detail_001");
  await page.getByRole("link", { name: "Audit trail", exact: true }).first().click();
  await page.locator("table").waitFor();
  log("Audit rows:", await page.locator("tbody tr").count());
  await shot(page, "07_audit");
  await investigate(page, "DRV-DEMO-003");
  await shot(page, "08_ops_investigation_003");
  await signOut(page);

  // 3. VIO portal: record the endorsement
  await signIn(page, "VIO");
  await page.getByText("Live activity on your system").waitFor();
  await page.locator("ol[aria-live] li").first().waitFor({ timeout: 10_000 });
  await page.waitForFunction(() => (document.querySelector("input[placeholder='DRV-DEMO-003']")?.value ?? "") !== "");
  log("VIO kicker:", squash(await page.locator("main p.kicker").first().innerText()), "| prefilled:",
      await page.getByLabel("Application ID", { exact: true }).inputValue(), await page.getByLabel("Certificate ref", { exact: true }).inputValue());
  await shot(page, "09_vio_portal_before");
  await page.getByLabel("Note", { exact: true }).fill("Road test passed (sandbox demo)");
  await page.getByRole("button", { name: "Record PASSED endorsement" }).click();
  log("Endorsement:", squash(await page.getByRole("status").filter({ hasText: "Endorsement" }).innerText()));
  await page.locator("tbody tr").filter({ hasText: "DRV-DEMO-003" }).getByText("RESOLVED").waitFor({ timeout: 10_000 });
  log("VIO case list: DRV-DEMO-003 RESOLVED");
  await shot(page, "10_vio_portal_after");
  await signOut(page);

  // 4. Public citizen tracker
  await page.goto(BASE + "/track/DRV-DEMO-003");
  await page.locator("ol[aria-label='Application progress']").waitFor();
  log("Citizen:", squash(await page.locator("main section").first().innerText(), 200));
  await shot(page, "11_citizen");

  // 5. Phone width
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await phone.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const p2 = await phone.newPage();
  await p2.goto(BASE + "/");
  await p2.getByText("Blocked requests").waitFor();
  log("375 px landing overflow (px):", await overflow(p2));
  await shot(p2, "12_mobile_landing");
  await p2.getByRole("button", { name: "Open menu" }).click();
  await shot(p2, "13_mobile_menu", false);
  await p2.goto(BASE + "/track/DRV-DEMO-001");
  await p2.locator("ol[aria-label='Application progress']").waitFor();
  log("375 px tracker overflow (px):", await overflow(p2), "| sandbox badge visible:",
      await p2.getByText("SIMULATED AGENCY DATA · SANDBOX").first().isVisible());
  await shot(p2, "14_mobile_tracker");
  await phone.close();

  const unexpected = consoleErrors.filter((e) => !/status of 401/.test(e));
  log("Browser console errors (excluding expected 401 from the signed-out session check):", unexpected.length ? unexpected : "none");
} finally {
  await browser.close();
}
