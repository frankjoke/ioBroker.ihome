import { createServer, type Server } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { PluginApi } from "../plugin-api";
import type { PluginFactory } from "../plugin-host";
import {
  authorized,
  mcpConfigProblem,
  normalizeRequestPath,
  parseMcpSettings,
} from "./mcp/config";
import {
  registerMcpPrompts,
  registerMcpTools,
  type McpToolDeps,
} from "./mcp/tools";

function jsonResponse(
  res: import("node:http").ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

export function createMcpPlugins(
  version = "",
): Record<string, PluginFactory> {
  return {
    "mcp.server": (api: PluginApi) => {
      let server: Server | null = null;
      let handler: ReturnType<typeof createMcpHandler> | null = null;
      let settings: ReturnType<typeof parseMcpSettings> | null = null;

      function build(): void {
        const parsed = parseMcpSettings(api.settings);
        const problem = mcpConfigProblem(parsed);
        if (problem) throw new Error(problem);
        settings = parsed;
        const documents = {
          namespace: api.namespace,
          backupDir: parsed.backupDir,
          readState: (id: string) => api.state.get(id),
          writeState: (id: string, value: string) =>
            api.state.set(id, value, { ack: true }),
          now: () => Date.now(),
        };
        const deps: McpToolDeps = {
          api,
          version,
          allowWrites: parsed.allowWrites,
          server: { bind: parsed.bind, port: parsed.port, path: parsed.path },
          documents,
        };
        handler = createMcpHandler(
          () => {
            const mcp = new McpServer({ name: "ihome", version: version || "0" });
            registerMcpTools(mcp, deps);
            registerMcpPrompts(mcp);
            return mcp;
          },
          {
            legacy: "stateless",
            onerror: (error) => api.log.warn(`MCP server: ${error.message}`),
            logger: {
              debug: (message) => api.log.debug(`MCP: ${String(message)}`),
              warn: (message) => api.log.warn(`MCP: ${String(message)}`),
            },
          },
        );
      }

      async function stop(): Promise<void> {
        const closing = handler;
        handler = null;
        const active = server;
        server = null;
        if (closing) await closing.close().catch(() => {});
        if (active) {
          await new Promise<void>((resolve) => {
            active.close(() => resolve());
            active.closeAllConnections?.();
          });
        }
      }

      async function start(): Promise<void> {
        await stop();
        build();
        const activeSettings = settings!;
        const activeHandler = handler!;
        const nodeHandler = toNodeHandler(activeHandler);
        const next = createServer((req, res) => {
          // Reload closes listening sockets; no keep-alive means clients never
          // retry on a stale connection after a settings save.
          res.setHeader("connection", "close");
          const path = normalizeRequestPath(req.url);
          if (path !== activeSettings.path) {
            jsonResponse(res, 404, { error: "not found" });
            return;
          }
          if (!authorized(req.headers.authorization, activeSettings.token)) {
            jsonResponse(res, 401, { error: "unauthorized" }, {
              "www-authenticate": 'Bearer realm="iHome MCP"',
            });
            return;
          }
          Promise.resolve(nodeHandler(req, res)).catch((error: unknown) => {
            const message =
              error instanceof Error ? error.message : String(error);
            api.log.warn(`MCP request failed: ${message}`);
            if (!res.headersSent) jsonResponse(res, 500, { error: message });
            else res.end();
          });
        });
        await new Promise<void>((resolve, reject) => {
          const onError = (error: Error) => reject(error);
          next.once("error", onError);
          next.listen(activeSettings.port, activeSettings.bind, () => {
            next.removeListener("error", onError);
            resolve();
          });
        });
        next.on("error", (error) => api.log.error(`MCP server: ${error.message}`));
        server = next;
        api.log.info(
          `MCP server listening on http://${activeSettings.bind}:${activeSettings.port}${activeSettings.path} (writes ${activeSettings.allowWrites ? "enabled" : "disabled"})`,
        );
      }

      return {
        start,
        async stop() {
          await stop();
        },
        async reload() {
          await stop();
          await start();
        },
        async call() {
          const current =
            settings ?? parseMcpSettings(api.settings);
          return {
            ok: true,
            listening: server?.listening === true,
            bind: current.bind,
            port: current.port,
            path: current.path,
            allowWrites: current.allowWrites,
          };
        },
      };
    },
  };
}
