/** The Settings app's tabs, shared by the SPA host and the iPlugin tool. */

export type SettingsTab =
  | "interface"
  | "pages"
  | "code"
  | "templates"
  | "icons"
  | "connection"
  | "security"
  | "plugins";

export const SETTINGS_TABS: readonly {
  id: SettingsTab;
  label: string;
  hint: string;
  icon: string;
}[] = [
  {
    id: "interface",
    label: "Interface",
    hint: "Theme, colours, tile text and tile size.",
    icon: "palette",
  },
  {
    id: "pages",
    label: "Pages",
    hint: "Admin and plugin pages.",
    icon: "web",
  },
  {
    id: "code",
    label: "Code",
    hint: "Formula and function snippets.",
    icon: "code",
  },
  {
    id: "templates",
    label: "Templates",
    hint: "Device, logic, both and API templates.",
    icon: "dashboard_customize",
  },
  {
    id: "icons",
    label: "Icons",
    hint: "Default role and template icons.",
    icon: "emoji_emotions",
  },
  {
    id: "connection",
    label: "Connection",
    hint: "Broker address, admin page and namespace.",
    icon: "lan",
  },
  {
    id: "security",
    label: "Security",
    hint: "PIN, sessions, Caddy and phone push.",
    icon: "shield",
  },
  {
    id: "plugins",
    label: "Plugins",
    hint: "Installed iPlugins and the plugin manager.",
    icon: "extension",
  },
];

const ids = new Set<string>(SETTINGS_TABS.map((tab) => tab.id));

export function isSettingsTab(value: unknown): value is SettingsTab {
  return typeof value === "string" && ids.has(value);
}

/** An explicit valid tab wins, then a valid remembered one, then the old
 *  Setup view (one-time migration), else Interface. */
export function resolveSettingsTab(
  value: unknown,
  remembered?: unknown,
  legacy?: unknown,
): SettingsTab {
  if (isSettingsTab(value)) return value;
  if (isSettingsTab(remembered)) return remembered;
  if (isSettingsTab(legacy)) return legacy;
  return "interface";
}
