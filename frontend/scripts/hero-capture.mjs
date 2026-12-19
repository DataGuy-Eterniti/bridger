// M6g: record ~10 s of the landing hero (glass event cards, grid pulses, parallax) and of the orbit in
// "How Bridger works", driven in the local Microsoft Edge via playwright-core against a RUNNING server.
// Frames come from the Chromium DevTools screencast and are encoded with a local ffmpeg (on PATH, or FFMPEG=...).
// Without ffmpeg it falls back to three screenshots one second apart. Output: ../results/<UI_OUT>/ (default m6g_ui).
//
// Usage (PowerShell, app running):  cd frontend; node scripts/hero-capture.mjs
//   env BRIDGER_URL (default http://127.0.0.1:8000), UI_THEME=light|dark, UI_OUT, CAPTURE_SECONDS (default 10)

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const BASE = process.env.BRIDGER_URL ?? "http://127.0.0.1:8000";
const THEME = process.env.UI_THEME ?? "light";
const SECONDS = Number(process.env.CAPTURE_SECONDS ?? 10);
const OUT = fileURLToPath(new URL(`../../results/${process.env.UI_OUT ?? "m6g_ui"}/`, import.meta.url));
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
mkdirSync(OUT, { recursive: true });
const hasFfmpeg = spawnSync(FFMPEG, ["-version"], { stdio: "ignore" }).status === 0;

async function record(page, name, drive) {
  if (!hasFfmpeg) {
    for (let i = 1; i <= 3; i++) {
      await page.screenshot({ path: join(OUT, `${name}_${THEME}_${i}.png`) });
      await page.waitForTimeout(1000);
    }
    console.log(`• ${name}: ffmpeg not found, saved 3 screenshots 1 s apart`);
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "bridger-capture-"));
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => {
    const file = join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 85, everyNthFrame: 1 });
  const t0 = Date.now();
  await drive(SECONDS * 1000);
  const left = SECONDS * 1000 - (Date.now() - t0);
  if (left > 0) await page.waitForTimeout(left);
  await cdp.send("Page.stopScreencast");
  await page.waitForTimeout(200);
  if (frames.length < 2) throw new Error(`${name}: screencast produced ${frames.length} frames`);
  // concat demuxer with real frame durations (the screencast only emits frames when something changes)
  const lines = [];
  frames.forEach((f, i) => {
    const next = frames[i + 1]?.t ?? f.t + 1 / 30;
    lines.push(`file '${f.file.replace(/\\/g, "/")}'`, `duration ${Math.max(0.001, next - f.t).toFixed(4)}`);
  });
  lines.push(`file '${frames.at(-1).file.replace(/\\/g, "/")}'`);
  const list = join(dir, "frames.txt");
  writeFileSync(list, lines.join("\n"));
  const mp4 = join(OUT, `${name}_${THEME}.mp4`);
  const enc = spawnSync(FFMPEG, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list,
    "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30",
    "-movflags", "+faststart", "-an", mp4], { encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  if (enc.status !== 0) throw new Error(`ffmpeg failed: ${enc.stderr}`);
  const span = frames.at(-1).t - frames[0].t;
  console.log(`• ${name}: ${frames.length} frames over ${span.toFixed(1)} s (${(frames.length / span).toFixed(1)} fps captured) -> ${mp4}`);
  await page.screenshot({ path: join(OUT, `${name}_${THEME}.png`) });
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((t) => { try { localStorage.setItem("bridger.theme", t); } catch {} }, THEME);
  const page = await ctx.newPage();
  await page.goto(BASE + "/");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForTimeout(600);

  // Hero: glass cards cycle every 2.5 s; the pointer drifts slowly so the parallax is visible.
  await record(page, "hero", async (ms) => {
    const steps = Math.floor(ms / 100);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      await page.mouse.move(640 + Math.cos(a) * 420, 400 + Math.sin(a) * 260);
      await page.waitForTimeout(100);
    }
  });

  // Section 02 "How Bridger works": the loop video when present (public/media), otherwise the orbit.
  const target = (await page.locator("[data-loop-video]").count()) ? "[data-loop-video]" : "[data-orbit]";
  await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: "center" }), target);
  await page.waitForTimeout(900);
  await record(page, target === "[data-orbit]" ? "orbit" : "loop_video", (ms) => page.waitForTimeout(ms));
} finally {
  await browser.close();
}
