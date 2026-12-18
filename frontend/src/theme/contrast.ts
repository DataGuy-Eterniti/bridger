// WCAG 2.x contrast helpers + the text/background pairs Bridger uses, checked against the real tokens in
// src/index.css for both themes (see src/test/contrast.test.ts; run alone with `npm run contrast`).

export type Tokens = Record<string, string>;

/** Extract `--name: #hex;` declarations from the light (:root) and dark ([data-theme="dark"]) blocks. */
export function parseThemes(css: string): { light: Tokens; dark: Tokens } {
  const block = (selector: RegExp): Tokens => {
    const m = css.match(selector);
    if (!m) throw new Error(`theme block not found: ${selector}`);
    const out: Tokens = {};
    for (const [, name, value] of m[1].matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[name] = value.toLowerCase();
    return out;
  };
  return {
    light: block(/:root,\s*\[data-theme="light"\]\s*\{([^}]*)\}/),
    dark: block(/\[data-theme="dark"\]\s*\{([^}]*)\}/),
  };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(fg: string, bg: string): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

/** [foreground token, background token, minimum ratio, where it is used] */
export const PAIRS: [string, string, number, string][] = [
  ["text", "page", 4.5, "body text on page"],
  ["text", "surface", 4.5, "text in cards"],
  ["text", "subtle", 4.5, "text on table heads / hovers"],
  ["text", "grid", 4.5, "text over grid-net lines"],
  ["secondary", "page", 4.5, "secondary text on page"],
  ["secondary", "surface", 4.5, "secondary text in cards"],
  ["secondary", "subtle", 4.5, "labels on table heads / empty states"],
  ["ion", "page", 4.5, "links, kickers, sandbox badge on page"],
  ["ion", "surface", 4.5, "links in cards"],
  ["ion", "subtle", 4.5, "links on subtle fills"],
  ["on-ion", "ion-fill", 4.5, "primary button text / AI badge"],
  ["ok", "ok-bg", 4.5, "confirmed chip"],
  ["warn", "warn-bg", 4.5, "pending/retrying chip"],
  ["err", "err-bg", 4.5, "exception chip / error box"],
  ["err", "surface", 4.5, "danger button / reasons text"],
  ["ok", "surface", 4.5, "success message on card"],
  // Muted (unavailable/unknown) text only ever appears inside a status chip, which always has its own surface
  // fill (ui.tsx TONE_CLASS.unknown includes bg-surface; guarded by a test). #64748B on the light page colour
  // would be 4.48:1, below AA, so it must never be placed directly on the page.
  ["muted", "surface", 4.5, "unavailable chip (own surface fill)"],
  ["ion", "page", 3, "hero key word (large text)"],
];

export function checkTheme(tokens: Tokens): { pair: string; ratio: number; min: number; ok: boolean }[] {
  return PAIRS.map(([fg, bg, min, where]) => {
    if (!tokens[fg] || !tokens[bg]) throw new Error(`missing token ${fg} or ${bg}`);
    const ratio = contrast(tokens[fg], tokens[bg]);
    return { pair: `${fg} on ${bg} (${where})`, ratio: Math.round(ratio * 100) / 100, min, ok: ratio >= min };
  });
}
