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

  it("light theme uses the participant's specified tokens", () => {
    const t = themes.light;
    expect([t.page, t.surface, t.text, t.secondary, t.ion, t["ion-fill"], t["on-ion"]]).toEqual(
      ["#f7f8fa", "#ffffff", "#0b1220", "#5b6472", "#0369a1", "#00c2ff", "#0b1220"]);
    expect([t.ok, t["ok-bg"], t.warn, t["warn-bg"], t.err, t["err-bg"], t.muted]).toEqual(
      ["#15803d", "#dcfce7", "#b45309", "#fef3c7", "#b91c1c", "#fee2e2", "#64748b"]);
  });

  it("unavailable/unknown chips always carry their own surface fill (muted text is never on the bare page)", () => {
    expect(TONE_CLASS.unknown).toContain("bg-surface");
    expect(TONE_CLASS.unknown).toContain("text-muted");
    expect(contrast(themes.light.muted, themes.light.surface)).toBeGreaterThanOrEqual(4.5);
  });
});
