/** The Workbench tabs: the old States page and Logic page combined. */

export type WorkbenchTab =
  | "states"
  | "variables"
  | "constants"
  | "options"
  | "logic"
  | "actions"
  | "functions";

export const WORKBENCH_TABS: readonly {
  id: WorkbenchTab;
  label: string;
  hint: string;
  icon: string;
}[] = [
  {
    id: "states",
    label: "States",
    hint: "Broker objects, settings and stored history.",
    icon: "database",
  },
  {
    id: "actions",
    label: "Actions",
    hint: "Computed values and reusable functions.",
    icon: "calculate",
  },
  {
    id: "logic",
    label: "Logic",
    hint: "Automations that react to events.",
    icon: "account_tree",
  },
  {
    id: "variables",
    label: "Variables",
    hint: "Friendly names for broker states.",
    icon: "label",
  },
  {
    id: "constants",
    label: "Constants",
    hint: "Fixed values that live only in iHome.",
    icon: "functions",
  },
  {
    id: "options",
    label: "Options",
    hint: "Shared settings for every iHome instance.",
    icon: "tune",
  },
  {
    id: "functions",
    label: "Functions",
    hint: "Callable code for actions and logic",
    icon: "function",
  },
];

const ids = new Set<string>(WORKBENCH_TABS.map((tab) => tab.id));

export function isWorkbenchTab(value: unknown): value is WorkbenchTab {
  return typeof value === "string" && ids.has(value);
}

/** An explicit valid tab wins, then a valid remembered one, else States. */
export function resolveWorkbenchTab(
  value: unknown,
  remembered?: unknown,
): WorkbenchTab {
  if (isWorkbenchTab(value)) return value;
  if (isWorkbenchTab(remembered)) return remembered;
  return "states";
}
