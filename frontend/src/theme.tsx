import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export const THEME_KEY = "bridger.theme";

/** Saved choice wins; otherwise the OS preference; otherwise light (participant decision M6d). */
export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* storage unavailable */
  }
  try {
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
  } catch {
    /* no matchMedia */
  }
  return "light";
}

const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({ theme: "light", toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => initialTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === "light" ? "dark" : "light";
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

/** Theme-appropriate Bridger logo files (CLAUDE.md Brand). */
// M6f warm palette: recoloured copies of the logo kit (colours only; shapes identical to the originals).
export const logoFor = (theme: Theme) =>
  theme === "dark" ? "/brand/primary-horizontal-lime.svg" : "/brand/primary-horizontal-teal.svg";
export const symbolFor = (theme: Theme) => (theme === "dark" ? "/brand/symbol-lime.svg" : "/brand/symbol-teal.svg");
export const eventLogo = (name: "kwara-ai-summit" | "iih", theme: Theme) => `/event/${name}-${theme}.png`;
