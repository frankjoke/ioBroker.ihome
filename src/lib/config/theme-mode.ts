// The browser-local UI theme modes, shared by the settings toggle and the
// display's view-mode context menu.

export type ThemeMode = "auto" | "light" | "dark";

export interface ThemeModeInfo {
  id: ThemeMode;
  label: string;
  icon: string;
}

export const THEME_MODES: readonly ThemeModeInfo[] = [
  { id: "auto", label: "Auto", icon: "brightness_auto" },
  { id: "light", label: "Light", icon: "light_mode" },
  { id: "dark", label: "Dark", icon: "dark_mode" },
];

export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === "light" || value === "dark" ? value : "auto";
}

export function themeModeInfo(mode: unknown): ThemeModeInfo {
  const id = normalizeThemeMode(mode);
  return THEME_MODES.find((entry) => entry.id === id) ?? THEME_MODES[0];
}

export function nextThemeMode(mode: unknown): ThemeMode {
  const current = normalizeThemeMode(mode);
  const index = THEME_MODES.findIndex((entry) => entry.id === current);
  return THEME_MODES[(index + 1) % THEME_MODES.length].id;
}

export function themeCycleLabel(mode: unknown): string {
  const current = themeModeInfo(mode);
  const next = themeModeInfo(nextThemeMode(mode));
  return `Theme: ${current.label} → ${next.label}`;
}
