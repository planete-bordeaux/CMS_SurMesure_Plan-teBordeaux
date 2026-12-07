"use client";

import * as React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

export type ThemePreference = "light" | "dark" | "system";
export const THEME_COOKIE = "triaina-theme";

/** Applique le thème : classe sur <html> + cookie lu au rendu serveur (aucun flash). */
export function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  root.classList.remove("light", "dark", "system");
  root.classList.add(theme);
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
}

export function useTheme() {
  const [theme, setThemeState] = React.useState<ThemePreference>("system");
  React.useEffect(() => {
    const root = document.documentElement;
    setThemeState(root.classList.contains("dark") ? "dark" : root.classList.contains("light") ? "light" : "system");
  }, []);
  const setTheme = React.useCallback((next: ThemePreference) => {
    applyTheme(next);
    setThemeState(next);
  }, []);
  return { theme, setTheme };
}

const options = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
] as const;

/** Sélecteur segmenté Clair / Sombre / Système. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label={t("theme.label")}
      className={cn("inline-flex h-7 items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 ring-1 ring-border ring-inset", className)}
    >
      {options.map(({ value, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          title={t(`theme.${value}`)}
          onClick={() => setTheme(value)}
          data-focus-ring
          className={cn(
            "grid size-6 place-items-center rounded-md text-muted transition-all duration-150 focus-ring",
            "hover:text-foreground aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-sm",
          )}
        >
          <Icon className="size-3.5" />
          <span className="sr-only">{t(`theme.${value}`)}</span>
        </button>
      ))}
    </div>
  );
}
