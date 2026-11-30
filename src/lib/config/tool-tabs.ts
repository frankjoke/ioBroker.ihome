import { SETTINGS_TABS } from "./settings-tabs";
import { WORKBENCH_TABS } from "./workbench-tabs";

/** The tab strip a tool puts into the main bar while it is open. */
export interface ToolTab {
  id: string;
  label: string;
  hint: string;
  icon?: string;
}

export function toolTabs(id: string): readonly ToolTab[] {
  if (id === "settings") return SETTINGS_TABS;
  if (id === "workbench") return WORKBENCH_TABS;
  return [];
}
