"use client";

import * as React from "react";
import {
  DEFAULT_LEAGUE_ACCENT,
  resolveLeagueAccentPair,
} from "@/lib/theme/league-accent";

export type BroadcastTheme = "dark" | "light";

interface ThemeContextValue {
  theme: BroadcastTheme;
  setTheme: (next: BroadcastTheme) => void;
  toggleTheme: () => void;
  leagueAccentHex: string;
  setLeagueAccentHex: (hex: string) => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = "pdlm-broadcast-theme";
const THEME_EVENT = "pdlm-theme-change";

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getThemeSnapshot(): BroadcastTheme {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") {
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
  return "dark";
}

function getServerThemeSnapshot(): BroadcastTheme {
  return "dark";
}

export function BroadcastThemeProvider({
  children,
  initialLeagueAccent = DEFAULT_LEAGUE_ACCENT,
}: {
  children: React.ReactNode;
  initialLeagueAccent?: string;
}) {
  const theme = React.useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const [leagueAccentHex, setLeagueAccentHex] =
    React.useState<string>(initialLeagueAccent);

  // Sync root class and WCAG AA clamped --league-accent tokens to DOM
  React.useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
      root.classList.remove("light");
    } else {
      root.classList.remove("dark");
      root.classList.add("light");
    }

    const pair = resolveLeagueAccentPair(leagueAccentHex);
    root.style.setProperty("--league-accent-dark", pair.dark);
    root.style.setProperty("--league-accent-light", pair.light);
    root.style.setProperty(
      "--league-accent",
      theme === "dark" ? pair.dark : pair.light
    );
  }, [theme, leagueAccentHex]);

  const setTheme = React.useCallback((next: BroadcastTheme) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggleTheme = React.useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  const value = React.useMemo(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      leagueAccentHex,
      setLeagueAccentHex,
    }),
    [theme, setTheme, toggleTheme, leagueAccentHex]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useBroadcastTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) {
    throw new Error(
      "useBroadcastTheme must be used inside BroadcastThemeProvider"
    );
  }
  return ctx;
}
