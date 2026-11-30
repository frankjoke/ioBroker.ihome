// The tool the SPA currently hosts: its tabs live in the main bar while the
// tool is open, and a tab click is forwarded into the tool's iframe.
export interface ToolTab {
  id: string;
  label: string;
  hint?: string;
  icon?: string;
}

export interface ActiveTool {
  id: string;
  title: string;
  tabs: readonly ToolTab[];
  current: string;
  /** Switches the iframe to a tab; the host URL follows via the query message. */
  select: (tab: string) => void;
}

let active = $state<ActiveTool | null>(null);

export function getActiveTool(): ActiveTool | null {
  return active;
}

export function setActiveTool(tool: ActiveTool): void {
  active = tool;
}

export function setActiveToolTab(id: string, tab: string): void {
  if (active?.id === id) active.current = tab;
}

export function clearActiveTool(id: string): void {
  if (active?.id === id) active = null;
}
