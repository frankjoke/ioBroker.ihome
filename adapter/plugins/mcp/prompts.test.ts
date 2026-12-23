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
  it("registers the four read-only prompts", () => {
    const { prompts } = setup();
    expect([...prompts.keys()]).toEqual([
      "overview",
      "find",
      "trace-state",
      "inspect-tile",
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
});
