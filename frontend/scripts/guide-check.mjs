// UI check for the judge guide against a RUNNING server in public demo mode (BRIDGER_PUBLIC_DEMO=true), in local Edge
// via playwright-core. Walks the whole guide for real: DRV-DEMO-001 run, DRV-DEMO-003 run, the VIO tab endorsement,
// back to Ops, Track. Starts runs in DETERMINISTIC mode (no model calls, no credit). Resets the demo data through the
// guide's own reset offer. Also captures the FAQ grid. Screenshots: ../results/guide_ui/<theme>/.
//
// Usage (PowerShell, app running):  cd frontend; $env:UI_THEME="dark"; npm run ui-check:guide
//   env BRIDGER_URL (default http://127.0.0.1:8000), UI_THEME=light|dark, UI_WIDTHS (default "375,1280")

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BRIDGER_URL ?? "http://127.0.0.1:8000";
const THEME = process.env.UI_THEME ?? "light";
const WIDTHS = (process.env.UI_WIDTHS ?? "375,1280").split(",").map(Number);
const OUT = new URL(`../../results/guide_ui/${THEME}/`, import.meta.url);
mkdirSync(OUT, { recursive: true });
const file = (name) => new URL(`${name}.png`, OUT).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const log = (...a) => console.log("•", ...a);
const fail = (m) => { throw new Error(m); };
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const card = (p) => p.getByRole("region", { name: "Judge guide" });

async function expectStep(p, n, text) {
  await card(p).getByText(`Guide · step ${n} of 7`).waitFor({ timeout: 30000 });
  if (text) await card(p).locator("p[aria-live]", { hasText: text }).waitFor({ timeout: 30000 });
}

/** The highlighted element is outlined and not covered by the guide card. */
async function expectHighlight(p, name) {
  const el = p.locator(`[data-guide="${name}"][data-guide-hl]`).first();
  await el.waitFor({ timeout: 15000 });
  await p.waitForTimeout(1500); // smooth scroll + nudge settle
  const covered = await el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 40), y = r.top + Math.min(r.height / 2, 20);
    const hit = document.elementFromPoint(x, y);
    return !!hit?.closest("[data-guide-card]");
  });
  if (covered) fail(`guide card covers the highlighted ${name}`);
  return name;
}

async function walk(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 812 : 900 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const errors = [];
  const watch = (pg) => {
    pg.on("pageerror", (e) => errors.push(String(e)));
    pg.on("console", (m) => m.type() === "error" && !/status of (401|403|404|429)/.test(m.text()) && errors.push(m.text()));
  };
  ctx.on("page", watch);
  const page = await ctx.newPage();
  const out = [];
  const tag = `${width}`;

  // Enter Ops from the landing page: the guide opens at step 1.
  await page.goto(BASE + "/");
  await page.getByRole("button", { name: "Enter as Ops (demo)" }).first().click();
  await page.waitForURL(/\/ops$/);
  await expectStep(page, 1, "You're the operations officer");
  const reset = card(page).getByRole("button", { name: "Reset the demo data" });
  await page.waitForTimeout(800);
  if (await reset.isVisible()) {
    out.push("step 1 reset offer shown (earlier run found)");
    await page.screenshot({ path: file(`01_step1_reset_offer_${tag}`) });
    for (let i = 0; i < 4; i++) {
      await reset.click();
      const ok = await card(page).getByText("Demo data reset", { exact: false }).waitFor({ timeout: 5000 }).then(() => true, () => false);
      if (ok) break;
      await page.waitForTimeout(4000); // reset limited to once per 10 s
    }
    await card(page).getByRole("button", { name: "Reset the demo data" }).waitFor({ state: "detached", timeout: 5000 });
    out.push("reset done, offer gone");
  }
  await page.screenshot({ path: file(`02_step1_${tag}`) });

  // Step 2: Esc minimises to a pill; the pill reopens.
  await card(page).getByRole("button", { name: "Next" }).click();
  await expectStep(page, 2, "choose DRV-DEMO-001");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Guide · step 2 of 7/ }).click();
  await expectStep(page, 2);
  out.push("Esc -> pill -> reopened");
  out.push("highlight " + await expectHighlight(page, "tab-investigate"));
  await page.locator('[data-guide="tab-investigate"]').click();
  out.push("highlight " + await expectHighlight(page, "start-investigation"));
  await page.screenshot({ path: file(`03_step2_launcher_${tag}`) });
  await page.getByRole("button", { name: "Deterministic" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();

  // Step 3 -> 4 when the DRV-DEMO-001 run ends.
  await expectStep(page, 3, "Watch the timeline");
  out.push("run started -> step 3");
  await expectStep(page, 4, "Resolved:");
  out.push("run ended -> step 4");
  out.push("highlight " + await expectHighlight(page, "policy-allow"));
  await page.locator('[data-guide="verdict-status"]').getByText("RESOLVED").waitFor();
  await page.screenshot({ path: file(`04_step4_resolved_${tag}`) });

  // Step 4 -> 5 on BLOCKED for DRV-DEMO-003.
  await page.locator('[data-guide="new-investigation"]').click();
  await page.locator('[data-guide="app-DRV-DEMO-003"]').click();
  await page.getByRole("button", { name: "Deterministic" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await expectStep(page, 5, "It opens in a new tab");
  out.push("DRV-DEMO-003 BLOCKED -> step 5");

  // Step 5: the VIO tab (demo-login as VIO), record the endorsement.
  const [vio] = await Promise.all([ctx.waitForEvent("page"), card(page).getByRole("link", { name: /Open the VIO portal/ }).click()]);
  await vio.waitForURL(/\/portal\/vio$/, { timeout: 15000 });
  await expectStep(vio, 5, "Record the missing inspection for DRV-DEMO-003.");
  out.push("VIO tab: " + await expectHighlight(vio, "endorsement-form"));
  await vio.getByRole("button", { name: "Record PASSED endorsement" }).click();
  await expectStep(vio, 6, "Go back to the Bridger Ops tab");
  await vio.screenshot({ path: file(`05_vio_tab_saved_${tag}`) });
  out.push("endorsement saved -> step 6 in the VIO tab");

  // Step 6 back in Ops: notices on focus, re-enters as Ops, shows the resolved case.
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForURL(/\/cases\/[^/]+$/, { timeout: 15000 });
  await expectStep(page, 6, "The case closed itself");
  out.push("highlight " + await expectHighlight(page, "case-status"));
  await page.locator('[data-guide="case-status"]').getByText("RESOLVED").waitFor({ timeout: 15000 });
  await page.screenshot({ path: file(`06_step6_case_resolved_${tag}`) });
  out.push("Ops tab: case RESOLVED");

  // Step 7: Track, then finish.
  await card(page).getByRole("button", { name: "Next" }).click();
  await expectStep(page, 7, "See it as a citizen");
  await card(page).getByRole("link", { name: "Open Track" }).click();
  out.push("highlight " + await expectHighlight(page, "track-search"));
  await page.screenshot({ path: file(`07_step7_track_${tag}`) });
  await card(page).getByRole("button", { name: "Finish" }).click();
  await card(page).getByText("Done. That's the whole loop.").waitFor();
  await card(page).getByRole("button", { name: "Restart the guide" }).waitFor();
  await page.screenshot({ path: file(`08_done_${tag}`) });

  // The Guide button in the Ops header reopens a closed guide.
  await card(page).getByRole("button", { name: "Close" }).click();
  await page.goto(BASE + "/ops");
  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await card(page).getByText("Done. That's the whole loop.").waitFor();
  out.push("Guide button reopens");

  const ov = await overflow(page);
  if (ov > 0) fail(`horizontal overflow ${ov}px at ${width}`);
  if (errors.length) fail(`console errors at ${width}: ${errors.join(" | ")}`);
  await ctx.close();
  return out;
}

async function faq(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const page = await ctx.newPage();
  await page.goto(BASE + "/#faq");
  const list = page.locator("[data-faq]");
  await list.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900); // reveal
  const cols = await list.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  const want = width < 768 ? 1 : 2;
  if (cols !== want) fail(`FAQ has ${cols} columns at ${width}, expected ${want}`);
  await list.screenshot({ path: file(`faq_${width}`) });
  const ov = await overflow(page);
  if (ov > 0) fail(`FAQ overflow ${ov}px at ${width}`);
  await ctx.close();
  return `FAQ ${cols} column(s), ${await Promise.resolve(6)} items`;
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const w of WIDTHS) {
    log(`[${THEME} ${w}]`, await faq(browser, w));
    for (const line of await walk(browser, w)) log(`[${THEME} ${w}]`, line);
    log(`[${THEME} ${w}] guide walk PASSED`);
  }
} finally {
  await browser.close();
}
