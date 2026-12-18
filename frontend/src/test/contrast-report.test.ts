// Writes the contrast table to results/m6f_contrast.txt only when CONTRAST_REPORT=1 (npm run contrast:report).
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkTheme, parseThemes } from "../theme/contrast";

declare const process: { env: Record<string, string | undefined> };

it("writes the WCAG contrast evidence table when requested", () => {
  const themes = parseThemes(readFileSync("src/index.css", "utf-8"));
  const lines = ["Bridger WCAG AA contrast check (tokens parsed from frontend/src/index.css; checks in src/theme/contrast.ts)", ""];
  for (const name of ["light", "dark"] as const) {
    lines.push(`${name.toUpperCase()} theme`);
    for (const r of checkTheme(themes[name])) {
      lines.push(`  ${r.ok ? "PASS" : "FAIL"} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min}) ${r.pair}`);
    }
    lines.push("");
  }
  if (process.env.CONTRAST_REPORT === "1") writeFileSync("../results/m6f_contrast.txt", lines.join("\n"), "utf-8");
  expect(lines.some((l) => l.includes("FAIL"))).toBe(false);
});
