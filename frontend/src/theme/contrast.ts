// WCAG 2.x contrast helpers + the text/background pairs Bridger uses, checked against the real tokens in
// src/index.css for both themes (see src/test/contrast.test.ts; run alone with `npm run contrast`).

export type Tokens = Record<string, string>;
export type Glows = Record<string, { hex: string; alpha: number }>;

/** Extract `--name: #hex;` declarations from the light (:root) and dark ([data-theme="dark"]) blocks. */
export function parseThemes(css: string): { light: Tokens; dark: Tokens } {
  const block = (selector: RegExp): Tokens => {
    const m = css.match(selector);
    if (!m) throw new Error(`theme block not found: ${selector}`);
    const out: Tokens = {};
    for (const [, name, value] of m[1].matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[name] = value.toLowerCase();
    // rgba() tokens (glows) are stored as "rgba:#rrggbb@alpha" and composited over a base for checks.
    for (const [, name, r, g, b, a] of m[1].matchAll(/--([a-z-]+):\s*rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)\s*;/g)) {
      const hex = "#" + [r, g, b].map((v) => Number(v).toString(16).padStart(2, "0")).join("");
      out[name] = `rgba:${hex}@${a}`;
    }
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

/** Composite a translucent colour over an opaque base (straight alpha). */
export function blend(top: string, alpha: number, base: string): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return "#" + [1, 3, 5].map((i) => Math.round(ch(top, i) * alpha + ch(base, i) * (1 - alpha)).toString(16).padStart(2, "0")).join("");
}

/** Resolve "page", or "page+glow-a" (glow composited over page at its peak). */
export function resolveColour(tokens: Tokens, spec: string): string {
  const [base, overlay] = spec.split("+");
  const baseHex = tokens[base];
  if (!baseHex || baseHex.startsWith("rgba:")) throw new Error(`missing opaque token ${base}`);
  if (!overlay) return baseHex;
  const raw = tokens[overlay];
  if (!raw?.startsWith("rgba:")) throw new Error(`missing glow token ${overlay}`);
  const [hex, a] = raw.slice(5).split("@");
  return blend(hex, Number(a), baseHex);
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
  ["muted", "page", 4.5, "unavailable text on page"],
  ["secondary", "pill-bg", 4.5, "pill badge text"],
  ["strip-text", "strip-bg", 4.5, "top sandbox strip text"],
  ["strip-accent", "strip-bg", 4.5, "top sandbox strip key words"],
  ["text", "page+glow-a", 4.5, "text over the lime glow (peak)"],
  ["secondary", "page+glow-a", 4.5, "secondary text over the lime glow (peak)"],
  ["ion", "page+glow-a", 4.5, "teal accent over the lime glow (peak)"],
  ["text", "page+glow-b", 4.5, "text over the teal glow (peak)"],
  ["secondary", "page+glow-b", 4.5, "secondary text over the teal glow (peak)"],
  ["ion", "page+glow-b", 4.5, "teal accent over the teal glow (peak)"],
  ["muted", "surface", 4.5, "unavailable chip"],
  // M6g glass event cards: translucent surface over the page. Over a glow the backdrop lies between page and
  // page+glow, both checked above, so the composite stays within these bounds.
  ["text", "page+glass", 4.5, "glass card event text"],
  ["secondary", "page+glass", 4.5, "glass card ILLUSTRATION label"],
  ["ion", "page", 3, "hero key word (large text)"],
  // Scenarios replay board: mismatched fields sit on the pending tint; the hub is a glass card.
  ["text", "warn-bg", 4.5, "scenario field value on the mismatch highlight"],
  ["secondary", "warn-bg", 4.5, "scenario field label on the mismatch highlight"],
  ["warn", "warn-bg", 4.5, "scenario mismatch note"],
  ["ok", "surface", 4.5, "scenario 'updated after policy ALLOW' note"],
];

export function checkTheme(tokens: Tokens): { pair: string; ratio: number; min: number; ok: boolean }[] {
  return PAIRS.map(([fg, bg, min, where]) => {
    const ratio = contrast(resolveColour(tokens, fg), resolveColour(tokens, bg));
    return { pair: `${fg} on ${bg} (${where})`, ratio: Math.round(ratio * 100) / 100, min, ok: ratio >= min };
  });
}
