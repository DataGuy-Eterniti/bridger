// End-to-end UI check against a RUNNING server (default http://127.0.0.1:8000), driven in the locally installed
// Microsoft Edge via playwright-core (no browser download). Screenshots go to ../results/<OUT_DIR>/.
//
// Flow (M6b): signed-out -> login -> Bridger Ops: reset demo, investigate DRV-DEMO-003 (AI by default) ->
// sign out -> VIO portal: live activity, record the endorsement -> case resolves -> public citizen tracker.
//
// Usage (PowerShell, app running):  cd frontend; npm run ui-check
//   env BRIDGER_URL, UI_MODE=llm|deterministic, UI_APP=DRV-DEMO-003, DEMO_ACCOUNT_PASSWORD, UI_OUT=m6b_ui

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BRIDGER_URL ?? "http://127.0.0.1:8000";
const MODE = process.env.UI_MODE ?? "llm";
const APP = process.env.UI_APP ?? "DRV-DEMO-003";
const OUT = new URL(`../../results/${process.env.UI_OUT ?? "m6b_ui"}/`, import.meta.url);
mkdirSync(OUT, { recursive: true });
const shot = async (page, name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.screenshot({ path: new URL(`${name}.png`, OUT).pathname.replace(/^\/([A-Za-z]:)/, "$1"), fullPage: true });
};
const log = (...a) => console.log("•", ...a);
const squash = (t, n = 300) => t.replace(/\s+/g, " ").trim().slice(0, n);

async function signIn(page, agencyName) {
  await page.goto(BASE + "/login");
  await page.getByRole("button", { name: `Use ${agencyName} demo account` }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Signed in as").waitFor();
  log(`Signed in via demo account "${agencyName}" ->`, new URL(page.url()).pathname, "|", squash(await page.getByRole("banner").innerText(), 160));
}

async function signOut(page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const consoleErrors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  // 1. Signed out -> login page with demo accounts
  await page.goto(BASE + "/");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  log("Signed out, / redirected to:", new URL(page.url()).pathname, "| demo label:",
      await page.getByText("Sandbox accounts · synthetic data").first().innerText());
  await page.getByLabel("Email").fill("ops@bridger.demo");
  await page.getByLabel("Password").fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  log("Wrong password ->", await page.getByRole("alert").innerText());
  await shot(page, "1_login");

  // 2. Bridger Operations: reset, then investigate
  await signIn(page, "Bridger Operations");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  log("Reset demo ->", await page.getByRole("status").filter({ hasText: /Demo reset|limited/ }).first().innerText());
  await page.getByText("No cases yet").waitFor();
  await page.getByRole("link", { name: "Investigate" }).click();
  await page.getByLabel(new RegExp(APP)).check();
  await page.getByRole("button", { name: MODE === "llm" ? "AI agent" : "Deterministic" }).click();
  await page.getByRole("button", { name: "Start investigation" }).click();
  await page.getByRole("heading", { name: "Verdict" }).waitFor({ timeout: 120_000 });
  const tools = await page.locator("ol[aria-live] li").filter({ hasText: "TOOL RESULT" }).locator("span.font-mono.text-text").allInnerTexts();
  log("Ops investigated", APP, "| badge:", await page.locator("text=/^AI · |DETERMINISTIC FALLBACK — not AI inference/").first().innerText());
  log("Tools in order:", tools.filter((t) => /^[a-z_]+$/.test(t)).join(" -> "));
  log("Verdict:", squash(await page.locator("section", { has: page.getByRole("heading", { name: "Verdict" }) }).innerText(), 260));
  await shot(page, "2_ops_investigation");
  await signOut(page);

  // 3. VIO portal
  await signIn(page, "VIO");
  await page.getByText("Live activity on your system").waitFor();
  await page.locator("ol[aria-live] li").first().waitFor({ timeout: 10_000 });
  log("VIO activity feed rows:", await page.locator("ol[aria-live] li").count(), "| first:",
      squash(await page.locator("ol[aria-live] li").first().innerText(), 140));
  await page.waitForFunction(() => (document.querySelector("input[placeholder='DRV-DEMO-003']")?.value ?? "") !== "");
  log("VIO summary tiles:", squash(await page.getByText("Open cases").locator("xpath=ancestor::div[contains(@class,'grid')][1]").innerText(), 220));
  log("VIO form prefilled with:", await page.getByLabel("Application ID").inputValue(), await page.getByLabel("Certificate ref").inputValue());
  await shot(page, "3_vio_portal_before");
  await page.getByLabel("Note").fill("Road test passed (sandbox demo)");
  await page.getByRole("button", { name: "Record PASSED endorsement" }).click();
  const result = await page.getByRole("status").filter({ hasText: "Endorsement" }).innerText();
  log("Endorsement result:", squash(result));
  await page.locator("tbody tr").filter({ hasText: APP }).getByText("RESOLVED").waitFor({ timeout: 10_000 });
  log("VIO case list now shows", APP, "case: RESOLVED");
  await shot(page, "4_vio_portal_after");

  // 4. Workspace separation in the UI
  await page.goto(BASE + "/cases");
  await page.waitForURL("**/portal/vio", { timeout: 5000 }).catch(() => {});
  log("VIO user opening /cases was redirected to:", new URL(page.url()).pathname);
  await signOut(page);

  // 5. Public citizen tracker (signed out)
  await page.goto(BASE + `/track/${APP}`);
  await page.locator("ol[aria-label='Application progress']").waitFor();
  log("Citizen (signed out):", squash(await page.locator("main section").first().innerText(), 260));
  await shot(page, "5_citizen_public");

  // 6. Phone width
  const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const p2 = await phone.newPage();
  await p2.goto(BASE + "/login");
  await p2.getByRole("heading", { name: "Sign in" }).waitFor();
  log("375 px login horizontal overflow (px):", await p2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
  await shot(p2, "6_mobile_login");
  await phone.close();

  const unexpected = consoleErrors.filter((e) => !/status of 401/.test(e));
  log("Browser console errors (excluding expected 401s from the signed-out session check / wrong password):",
      unexpected.length ? unexpected : "none");
} finally {
  await browser.close();
}
