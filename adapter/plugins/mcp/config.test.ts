import { describe, expect, it } from "vitest";
import {
  authorized,
  mcpConfigProblem,
  normalizeRequestPath,
  parseMcpSettings,
} from "./config";

describe("parseMcpSettings", () => {
  it("uses loopback defaults with writes disabled", () => {
    expect(parseMcpSettings({})).toEqual({
      bind: "127.0.0.1",
      port: 8098,
      path: "/mcp",
      token: "",
      allowWrites: false,
      backupDir: "/opt/iobroker/iobroker-data/files/ihome.meta/mcp/backups",
    });
  });

  it("parses values and normalizes path", () => {
    expect(
      parseMcpSettings({
        bind: "0.0.0.0",
        port: "9000",
        path: "mcp/",
        token: "  secret ",
        allowWrites: true,
        backupDir: "/tmp/backups",
      }),
    ).toEqual({
      bind: "0.0.0.0",
      port: 9000,
      path: "/mcp",
      token: "secret",
      allowWrites: true,
      backupDir: "/tmp/backups",
    });
  });

  it("rejects invalid port and path", () => {
    expect(() => parseMcpSettings({ port: 0 })).toThrow();
    expect(() => parseMcpSettings({ port: 70000 })).toThrow();
    expect(() => parseMcpSettings({ port: 1.5 })).toThrow();
    expect(() => parseMcpSettings({ path: "/a b" })).toThrow();
    expect(() => parseMcpSettings({ path: "/../mcp" })).toThrow();
  });
});

describe("mcpConfigProblem", () => {
  it("allows loopback without token", () => {
    expect(mcpConfigProblem(parseMcpSettings({}))).toBeNull();
    expect(mcpConfigProblem(parseMcpSettings({ bind: "localhost" }))).toBeNull();
  });

  it("requires a token on a non-loopback bind", () => {
    const problem = mcpConfigProblem(parseMcpSettings({ bind: "0.0.0.0" }));
    expect(problem).toMatch(/token/i);
    expect(
      mcpConfigProblem(
        parseMcpSettings({ bind: "0.0.0.0", token: "secret" }),
      ),
    ).toBeNull();
  });
});

describe("authorized", () => {
  it("allows everything when no token is set", () => {
    expect(authorized(undefined, "")).toBe(true);
  });

  it("requires the exact bearer token", () => {
    expect(authorized("Bearer secret", "secret")).toBe(true);
    expect(authorized("bearer secret", "secret")).toBe(true);
    expect(authorized("Bearer other", "secret")).toBe(false);
    expect(authorized("Basic secret", "secret")).toBe(false);
    expect(authorized(undefined, "secret")).toBe(false);
  });
});

describe("normalizeRequestPath", () => {
  it("strips query and trailing slash", () => {
    expect(normalizeRequestPath("/mcp?x=1")).toBe("/mcp");
    expect(normalizeRequestPath("/mcp/")).toBe("/mcp");
    expect(normalizeRequestPath("/")).toBe("/");
    expect(normalizeRequestPath(undefined)).toBe("/");
  });
});
