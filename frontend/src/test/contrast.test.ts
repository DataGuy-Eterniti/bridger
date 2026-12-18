import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TONE_CLASS } from "../components/ui";
import { checkTheme, contrast, parseThemes } from "../theme/contrast";

describe("WCAG AA contrast of theme tokens (src/index.css)", () => {
  // Read the real stylesheet from disk (Vitest stubs CSS imports, including ?raw).
  const themes = parseThemes(readFileSync("src/index.css", "utf-8"));

  it("matches known reference ratios", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });

  for (const name of ["light", "dark"] as const) {
    it(`${name} theme: every text/background pair passes (4.5:1, 3:1 for large text)`, () => {
      const results = checkTheme(themes[name]);
      // Print the table so the run log doubles as evidence.
      console.log(`\n${name.toUpperCase()} theme contrast:\n` +
        results.map((r) => `  ${r.ok ? "PASS" : "FAIL"} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min}) ${r.pair}`).join("\n"));
      expect(results.filter((r) => !r.ok)).toEqual([]);
    });
  }

  it("light theme uses the participant's M6f warm tokens", () => {
    const t = themes.light;
    expect([t.page, t.surface, t.subtle, t.lines, t.text, t.secondary, t.ion, t["ion-fill"], t["on-ion"], t["pill-bg"]]).toEqual(
      ["#f6f6ef", "#ffffff", "#eef0e6", "#e1e4d8", "#0b2328", "#4e5f62", "#0e5a63", "#d4f53c", "#0b2328", "#eef9c7"]);
    expect([t.ok, t["ok-bg"], t.warn, t["warn-bg"], t.err, t["err-bg"], t.muted]).toEqual(
      ["#15803d", "#dcfce7", "#b45309", "#fef3c7", "#b91c1c", "#fee2e2", "#5f6b7e"]);
    expect([t["glow-a"], t["glow-b"]]).toEqual(["rgba:#d4f53c@0.30", "rgba:#0e5a63@0.10"]);
  });

  it("dark theme uses the participant's M6f warm tokens", () => {
    const t = themes.dark;
    expect([t.page, t.surface, t.lines, t.text, t.secondary, t.ion, t["ion-fill"]]).toEqual(
      ["#0b1f22", "#10292d", "#1f3b40", "#eef3ee", "#9fb2af", "#5ec4c9", "#d4f53c"]);
    expect([t.ok, t.warn, t.err, t.muted]).toEqual(["#4ade80", "#fbbf24", "#f87171", "#9fb2af"]);
    expect([t["glow-a"], t["glow-b"]]).toEqual(["rgba:#d4f53c@0.18", "rgba:#0e5a63@0.20"]);
  });

  it("unavailable chip passes on the bare page too since M6f (#5F6B7E fixes the earlier 4.48:1)", () => {
    expect(TONE_CLASS.unknown).toContain("text-muted");
    expect(contrast(themes.light.muted, themes.light.page)).toBeGreaterThanOrEqual(4.5);
  });
});
