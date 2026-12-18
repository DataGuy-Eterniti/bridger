// End-to-end UI check against a RUNNING server (default http://127.0.0.1:8000), driven in the locally
// installed Microsoft Edge via playwright-core (no browser download). Saves screenshots to
// ../results/m6_ui/ and prints what it clicked and saw.
//
// Usage (PowerShell, app running):  cd frontend; npm run ui-check
//   env BRIDGER_URL=http://127.0.0.1:8000   UI_MODE=llm|deterministic   UI_APP=DRV-DEMO-001

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BRIDGER_URL ?? "http://127.0.0.1:8000";
const MODE = process.env.UI_MODE ?? "llm";
const APP = process.env.UI_APP ?? "DRV-DEMO-001";
const OUT = new URL("../../results/m6_ui/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const shot = async (page, name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.screenshot({ path: new URL(`${name}.png`, OUT).pathname.replace(/^\/([A-Za-z]:)/, "$1"), fullPage: true });
};
const log = (...a) => console.log("•", ...a);

const browser = await chromium.launch({ channel: "msedge", headless: true });
const consoleErrors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  // 1. Overview
  await page.goto(BASE + "/");
  await page.getByText("Licence workflow coordination").waitFor();
  await page.getByText("Agency connectors").waitFor();
  await page.locator("[data-tone]").first().waitFor();
  log("Overview loaded. Sandbox badges visible:", await page.getByText("SIMULATED AGENCY DATA · SANDBOX").count());
  log("Agency tiles:", (await page.locator("li:has(span.heading)").allInnerTexts()).slice(0, 3).map((t) => t.split("\n")[0] + " " + t.split("\n")[1]).join(" | "));

  // 2. Reset demo (two-step), then press again to see the rate-limit message
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  const resetMsg = await page.getByRole("status").filter({ hasText: /Demo reset|limited/ }).first().innerText();
  log("Reset demo ->", resetMsg);
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  log("Second reset (within 10 s) ->", await page.getByRole("status").filter({ hasText: /limited/ }).first().innerText());
  await page.getByText("No cases yet").waitFor();
  log("Recent cases after reset: empty state shown");
  await shot(page, "1_overview");

  // 3. Investigation (golden path)
  await page.getByRole("link", { name: "Investigate" }).click();
  await page.getByLabel(new RegExp(APP)).check();
  await page.getByRole("button", { name: MODE === "llm" ? "AI agent" : "Deterministic" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  log(`Started ${APP} in ${MODE} mode ->`, page.url());
  await page.getByRole("heading", { name: "Verdict" }).waitFor({ timeout: 120_000 });
  const badge = await page.locator("text=/^AI · |DETERMINISTIC FALLBACK — not AI inference/").first().innerText();
  const rows = await page.locator("ol[aria-live] > li").count();
  const policy = await page.locator("ol[aria-live] li", { hasText: "Policy ALLOW" }).count();
  const verdict = await page.locator("section", { has: page.getByRole("heading", { name: "Verdict" }) }).innerText();
  log("Mode badge:", badge, "| timeline rows:", rows, "| policy ALLOW rows:", policy);
  log("Verdict card:", verdict.replace(/\s+/g, " ").slice(0, 400));
  await shot(page, "2_investigation");

  // 4. Case detail via the verdict's case link
  const caseLink = page.locator("section", { has: page.getByRole("heading", { name: "Verdict" }) }).locator("a[href^='/cases/']");
  if (await caseLink.count()) {
    await caseLink.first().click();
    await page.getByText("Evidence · fresh read").waitFor();
    await page.getByRole("heading", { name: "KW-IRS", exact: true }).waitFor();
    await page.waitForTimeout(500);
    const history = await page.locator("section", { has: page.getByRole("heading", { name: "History" }) }).innerText();
    log("Case detail:", page.url().split("/").pop(), "| history:", history.replace(/\s+/g, " ").slice(0, 160));
    await shot(page, "3_case_detail");
  } else {
    log("Verdict has no case link (no case for this scenario).");
  }

  // 5. Audit
  await page.getByRole("link", { name: "Audit trail" }).click();
  await page.locator("table").waitFor();
  log("Audit rows:", await page.locator("tbody tr").count());
  await shot(page, "4_audit");

  // 6. Citizen role + tracker
  await page.getByRole("button", { name: "citizen" }).click();
  await page.getByRole("button", { name: "Check status" }).waitFor();
  log("Citizen nav items:", (await page.locator("nav[aria-label=Main] a").allInnerTexts()).join(", "));
  await page.getByLabel("Application ID").fill(APP);
  await page.getByRole("button", { name: "Check status" }).click();
  await page.locator("ol[aria-label='Application progress']").waitFor();
  const citizen = await page.locator("main section").first().innerText();
  log("Citizen view:", citizen.replace(/\s+/g, " ").slice(0, 300));
  log("Citizen view leaks evidence?", /KWIRS-PAY|13500|evidence|INV-/.test(citizen) ? "YES" : "no");
  await shot(page, "5_citizen");
  await page.goto(BASE + "/");
  await page.waitForURL("**/track", { timeout: 5000 }).catch(() => {});
  log("Citizen visiting / is redirected to:", new URL(page.url()).pathname);

  // 7. Phone width (375 px)
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const p2 = await phone.newPage();
  await p2.goto(BASE + "/");
  await p2.getByText("Licence workflow coordination").waitFor();
  const overflow = await p2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  log("375 px overview horizontal overflow (px):", overflow);
  await shot(p2, "6_mobile_overview");
  await phone.close();

  log("Browser console errors:", consoleErrors.length ? consoleErrors : "none");
} finally {
  await browser.close();
}
