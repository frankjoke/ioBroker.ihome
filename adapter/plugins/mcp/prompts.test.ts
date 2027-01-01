import { describe, expect, it } from "vitest";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerMcpPrompts } from "./tools";

type PromptCallback = (args: Record<string, unknown>) => {
  messages: Array<{ role: string; content: { type: string; text: string } }>;
};

function setup() {
  const prompts = new Map<
    string,
    { config: Record<string, unknown>; callback: PromptCallback }
  >();
  const fake = {
    registerPrompt(
      name: string,
      config: Record<string, unknown>,
      callback: PromptCallback,
    ) {
      prompts.set(name, { config, callback });
    },
  } as unknown as McpServer;
  registerMcpPrompts(fake);
  return { prompts };
}

describe("iHome MCP prompts", () => {
  it("registers the seven read-only prompts", () => {
    const { prompts } = setup();
    expect([...prompts.keys()]).toEqual([
      "overview",
      "find",
      "trace-state",
      "inspect-tile",
      "diagnose-logic",
      "explain-state",
      "audit-config",
    ]);
    for (const entry of prompts.values()) {
      expect(entry.config.title).toBeTruthy();
      expect(entry.config.description).toBeTruthy();
    }
  });

  it("overview asks for info, pages and logics without writes", () => {
    const { prompts } = setup();
    const result = prompts.get("overview")!.callback({});
    const text = result.messages[0].content.text;
    expect(text).toContain("ihome_info");
    expect(text).toContain("ihome_list_pages");
    expect(text).toContain("ihome_list_logics");
    expect(text).toMatch(/read-only/i);
  });

  it("find and trace-state include their arguments", () => {
    const { prompts } = setup();
    const find = prompts.get("find")!.callback({ query: "Waschm." });
    expect(find.messages[0].content.text).toContain('"Waschm."');
    expect(find.messages[0].content.text).toContain("ihome_search");

    const trace = prompts.get("trace-state")!.callback({
      stateId: "ihome.0.Logic.Helligkeit",
    });
    expect(trace.messages[0].content.text).toContain(
      "ihome.0.Logic.Helligkeit",
    );
    expect(trace.messages[0].content.text).toContain("ihome_state_references");
  });

  it("inspect-tile handles a page with or without a tile", () => {
    const { prompts } = setup();
    const whole = prompts.get("inspect-tile")!.callback({ page: "homepage" });
    expect(whole.messages[0].content.text).toContain("homepage");
    expect(whole.messages[0].content.text).not.toContain("Find the matching tile");

    const one = prompts.get("inspect-tile")!.callback({
      page: "homepage",
      tile: "Waschm.",
    });
    const text = one.messages[0].content.text;
    expect(text).toContain('tile "Waschm."');
    expect(text).toContain("Find the matching tile");
    expect(text).toContain("ihome_get_page");
  });

  it("diagnose-logic, explain-state and audit-config use the new read tools", () => {
    const { prompts } = setup();
    const diagnose = prompts.get("diagnose-logic")!.callback({
      logicId: "Fluter",
      lines: 25,
    });
    expect(diagnose.messages[0].content.text).toContain('"Fluter"');
    expect(diagnose.messages[0].content.text).toContain("ihome_logic_status");
    expect(diagnose.messages[0].content.text).toContain("ihome_validate_config");
    expect(diagnose.messages[0].content.text).toContain("ihome_get_log");
    expect(diagnose.messages[0].content.text).toContain('"limit": 25');
    expect(diagnose.messages[0].content.text).toMatch(/write tools/i);

    const explain = prompts.get("explain-state")!.callback({
      stateId: "zigbee.0.a4c138c5d74a7119.state",
    });
    expect(explain.messages[0].content.text).toContain(
      "zigbee.0.a4c138c5d74a7119.state",
    );
    expect(explain.messages[0].content.text).toContain("ihome_get_state_info");
    expect(explain.messages[0].content.text).toMatch(/read-only/i);

    const audit = prompts.get("audit-config")!.callback({});
    expect(audit.messages[0].content.text).toContain("ihome_validate_config");
    expect(audit.messages[0].content.text).toMatch(/read-only/i);
  });
});
