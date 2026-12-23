/** One configured adapter-side plugin, stored under `native.plugins`. */
/** The plugin API this adapter hosts; a file needing a newer one is refused. */
export const SUPPORTED_PLUGIN_API = 1;

import type { PluginSettingDef, SettingsTabDef } from "./settings-schema";
import { parseSettingsTabs, pluginSettingsSchema } from "./settings-schema";
import type { PluginContributions } from "./plugin-contributions";
import type { PluginCollection } from "./plugin-collection-types";

export type {
  ContributionItem,
  ContributionKind,
  ContributionSummary,
  PluginContributions,
  PluginSnippet,
} from "./plugin-contributions";
export {
  MAX_CONTRIBUTION,
  MAX_CONTRIBUTIONS_PER_KIND,
  MAX_PLUGIN_CONTRIBUTIONS,
  contributionSummary,
  pluginContributionsOf,
} from "./plugin-contributions";
export {
  MAX_SETTING_FIELDS,
  MAX_SETTINGS_DEPTH,
  MAX_SETTINGS_FIELDS_TOTAL,
  parseSettingsSchema,
  parseSettingsTabs,
  pluginSettingsSchema,
  settingsProblem,
} from "./settings-schema";
export type {
  SettingsArrayItem,
  SettingsField,
  SettingsFieldType,
  SettingsObjectSchema,
  SettingsTabDef,
} from "./settings-schema";
export type { PluginSettingDef } from "./settings-schema";

export interface AdapterPlugin {
  id: string;
  name: string;
  /** Plugin API the code needs; absent means 1. */
  api?: number;
  /** Display version from the manifest. */
  version?: string;
  enabled: boolean;
  builtin?: boolean;
  timeoutMs: number;
  /** Gates `api.log.debug`; info/warn/error always pass. */
  debug: boolean;
  /** Hidden from the Plugins list outside the local network. A visibility
   *  layer, not an authorisation boundary. */
  secured?: boolean;
  /** Long-form Markdown help. */
  help?: string;
  /** Markdown usage/payload examples. */
  usage?: string;
  /** Non-secret runtime settings, visible to the plugin as `api.settings`. */
  settings?: Record<string, unknown>;
  /** Optional form schema for the Plugins page. */
  settingsSchema?: PluginSettingDef[];
  /** Optional tab layout over the settings schema. */
  settingsTabs?: SettingsTabDef[];
  /** Retired: accepted from old manifests and ignored. */
  bundle?: PluginBundle;
  /** Templates and snippets the plugin owns while installed and enabled. */
  contributions?: PluginContributions;
  /** State declarations and logics the plugin owns while installed. */
  collection?: PluginCollection;
  /** Non-fatal manifest notes, e.g. a retired bundle field. */
  warnings?: string[];
  code?: string;
}

export interface PluginBundleControl {
  /** State path relative to the plugin base, or an absolute state id. */
  state: string;
  feature: string;
  label?: string;
  unit?: string;
  role?: string;
  type?: string;
  writable?: boolean;
  transform?: unknown;
}

export interface PluginBundleDevice {
  name?: string;
  type?: string;
  icon?: string;
  size?: { w: number; h: number };
  controls: PluginBundleControl[];
}

export interface PluginBundle {
  version: 1;
  device: PluginBundleDevice;
}

export interface BuiltinPluginDef {
  id: string;
  name: string;
  /** Default call timeout for this built-in (ms); falls back to the global. */
  timeoutMs?: number;
  /** Seed the built-in enabled (default true; false keeps it disabled until enabled). */
  defaultEnabled?: boolean;
  /** Seeded hidden from the UI outside the local network. An explicit
   *  `secured: false` from the Plugins page overrides it. */
  secured?: boolean;
  help?: string;
  usage?: string;
  settingsSchema?: PluginSettingDef[];
  settingsTabs?: SettingsTabDef[];
  /** Templates/functions/snippets built into the shipped plugin. */
  contributions?: PluginContributions;
}

export type PluginReply =
  { ok: true; result: unknown } | { ok: false; error: string };

export interface PluginMessage {
  id: string;
  payload?: unknown;
}

export const BUILTIN_PLUGINS: readonly BuiltinPluginDef[] = [
  {
    id: "network.info",
    name: "Network device info",
    help: "Shows the network devices iHome knows about — configured under this plugin's Settings — or one device by its id, and wakes a device by id or MAC.",
    usage: [
      "**From a logic**",
      "",
      "```js",
      'call("network.info", options, (data, error) => {',
      '  if (error) return log("info failed: " + error);',
      '  set("0_userdata.0.tv.host", data.host);',
      "});",
      "```",
      "",
      "**Options**",
      "",
      "```ts",
      "{ id?: string } // optional: omit to list all network devices",
      "```",
      "",
      "Add the endpoints under **Settings → Endpoints**.",
      "",
      "**Hostnames instead of IPs**",
      "",
      "The **IP / host** field accepts a hostname such as `YogaFS25.fritz.box`. The adapter resolves it on every probe, so a changing DHCP lease does not matter as long as the router's DNS knows the name. Reserve a fixed lease, or use the router's hostname, when the name must stay stable.",
      "",
      "**ICMP or TCP?**",
      "",
      "| Device | Prefer | Why |",
      "| --- | --- | --- |",
      "| Router, NAS, Pi, Linux, printer | ICMP | Lightweight and usually answered. |",
      "| iPhone / iPad | TCP 62078 | Often ignores ICMP when locked; the lockdown port answers. |",
      "| Android phone / tablet | ICMP, else TCP | No universal port; some Wi-Fi stacks deprioritise ICMP in sleep. |",
      "| Windows PC | TCP 3389 or 445 | The Windows firewall commonly blocks ICMP. |",
      "| TV | TCP 8001 / 8002 / 3000 | More reliable than ICMP; when off, both fail — use Wake. |",
      "| Web / IoT device | TCP 80 or 443 | A listening service means the device is up. |",
      "",
      "ICMP reports the host; TCP reports the service, so a device that is on but has the service stopped looks offline with TCP. The two-failure debounce absorbs short Wi-Fi sleeps. Wake-on-LAN is independent of this choice; it needs the MAC.",
      "",
      "**MAC** — the search button next to the field reads the MAC from the local neighbour table while the device is online. Store it once for a device that is often off; a switched-off device with no cached entry cannot be discovered.",
      "",
      '**Wake a device** — `wake: true` (or `action: "wake"`) switches to Wake-on-LAN:',
      "",
      "```js",
      'call("network.info", { id: "WZ_TV", wake: true }, (data, error) => {',
      "  if (error) log(error);",
      "});",
      "",
      'call("network.info", { wake: true, mac: "CC:CD:11:12:80:88", ip: "192.168.178.23" }, (data, error) => {',
      "  if (error) log(error);",
      "});",
      "```",
      "",
      "A tracked id uses its host and MAC. Direct options: `mac` (required), `ip`/`host`, `broadcast`, `port` (default 9), `timeout` (ms). An IP cannot find the MAC of a switched-off device; WoL needs the MAC. The old `network.wake` calls still work as aliases.",
      "",
      "**From an HTML tile**",
      "",
      "```js",
      'const tv = await ihome.call("network.info", { id: "WZ_TV" });',
      'await ihome.call("network.info", { id: "WZ_TV", wake: true });',
      "```",
      "",
      "Without an `id` it returns `{ devices: [...] }`.",
    ].join("\n"),
    settingsSchema: [
      {
        name: "endpoints",
        label: "Endpoints",
        type: "array",
        description:
          "Devices to track on the local network; an empty list tracks nothing.",
        item: {
          fields: [
            {
              name: "id",
              label: "ID",
              type: "string",
              required: true,
              description:
                "Short id used by network.info and the network.wake alias, e.g. tv.",
            },
            {
              name: "name",
              label: "Name",
              type: "string",
              required: true,
              description: "Name returned with the device.",
            },
            {
              name: "host",
              label: "IP / host",
              type: "string",
              required: true,
              description: "IPv4/IPv6 address or hostname to probe.",
            },
            {
              name: "mac",
              label: "MAC (optional)",
              type: "string",
              lookup: "mac",
              description: "Needed to wake the device with Wake-on-LAN.",
            },
            {
              name: "interval",
              label: "Every (s)",
              type: "number",
              default: 60,
              description: "Seconds between probes (10–3600).",
            },
            {
              name: "timeout",
              label: "Timeout (s)",
              type: "number",
              default: 2,
              description: "Seconds per probe (1–30).",
            },
            {
              name: "port",
              label: "TCP port",
              type: "number",
              default: 0,
              description: "0 = ICMP ping; above 0 = TCP connect.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "http.in",
    name: "HTTP input",
    help: "Receives data from devices or webhooks and writes it to iHome states.",
    usage: [
      "**What it does**",
      "",
      "- The **Endpoints** tab holds one row per HTTP path; each row writes the request to iHome states.",
      "- The **Settings** tab holds the defaults: bind address, port and an optional default token.",
      "",
      "**Add an endpoint**",
      "",
      "1. Settings: `0.0.0.0` for LAN devices or `127.0.0.1` for proxy-only, a port (8095), optional default token.",
      "2. Endpoints -> **+ Add**: give a path (no leading slash) and a method.",
      "3. Pick one target mode:",
      "   - **Single target state** writes the whole request as JSON to one state; a logic/template distributes it.",
      "   - **Targets** writes values to states. `value` and `transform` are JS expressions; `$` is the request object.",
      "4. `reply` is the success body; `enabled` turns a configured endpoint off without deleting it.",
      "5. **Save** - the plugin restarts its listener with the new endpoints.",
      "",
      "**Weather station (GET)**",
      "",
      "```text",
      "http://iobroker:8095/easyweather?tempf=70&humidity=55",
      "```",
      "",
      "A target with `value: $.tempf` and `transform: (Number(value) - 32) * 5 / 9` writes °C.",
      "",
      "**Webhook (POST)**",
      "",
      "```text",
      'curl -X POST http://iobroker:8095/ifttt -H "Content-Type: application/json" -d \'{"kind":"test","tempf":70}\'',
      "```",
      "",
      "**Defaults and overrides**",
      "",
      "- An endpoint may override `bind`, `port`, `token` and `enabled`. Endpoints sharing a bind/port share one server.",
      "- `name`, `type`, `role` and `unit` are used only when the target state is missing; a missing `type` is inferred from the value.",
      "",
      "**Tokens**",
      "",
      "- Send the token as `?token=...` or `X-iHome-Token`.",
      "- An endpoint token overrides the default; an empty token means no token. Only leave a public endpoint tokenless on purpose.",
      "",
      "**Advanced**",
      "",
      "The settings value is the endpoint array itself. The editor has an *Edit as JSON* fallback for recovery. `reply` is preserved as stored (text or JSON) and edited there; JSON is never required.",
      "",
      "**Debug**",
      "",
      "Enable **Debug logs** to see each request, its status and the number of states written; request values are not logged.",
    ].join("\n"),
    settingsSchema: [
      {
        name: "bind",
        label: "Default bind address",
        type: "string",
        default: "0.0.0.0",
        description:
          "Used by endpoints without their own bind. 0.0.0.0 for LAN devices; 127.0.0.1 for proxy-only.",
      },
      {
        name: "port",
        label: "Default port",
        type: "number",
        default: 8095,
        description: "Used by endpoints without their own port.",
      },
      {
        name: "token",
        label: "Default token",
        type: "string",
        description:
          "Used by endpoints without their own token. Send it as ?token=... or X-iHome-Token.",
      },
      {
        name: "endpoints",
        label: "Endpoints",
        type: "array",
        item: {
          fields: [
            {
              name: "path",
              label: "Path",
              type: "string",
              required: true,
              description:
                "Request path without a leading slash, e.g. easyweather.",
            },
            {
              name: "method",
              label: "Method",
              type: "select",
              options: ["GET", "POST", "PUT", "PATCH", "DELETE"],
              default: "GET",
            },
            {
              name: "enabled",
              label: "Enabled",
              type: "boolean",
              default: true,
            },
            {
              name: "bind",
              label: "Bind address",
              type: "string",
              description: "Overrides the default bind for this endpoint.",
            },
            {
              name: "port",
              label: "Port",
              type: "number",
              description: "Overrides the default port for this endpoint.",
            },
            {
              name: "token",
              label: "Token",
              type: "string",
              description:
                "Overrides the default token; empty uses the default.",
            },
            {
              name: "target",
              label: "Single target state",
              type: "string",
              description:
                "Writes the whole request as JSON to one state. Use either this or Targets.",
            },
            {
              name: "targets",
              label: "Targets",
              type: "array",
              item: {
                fields: [
                  {
                    name: "state",
                    label: "State",
                    type: "string",
                    required: true,
                  },
                  { name: "name", label: "Name", type: "string" },
                  {
                    name: "type",
                    label: "Type",
                    type: "select",
                    options: ["number", "string", "boolean"],
                    default: "string",
                    description:
                      "State type when the state has to be created; inferred from the value when absent.",
                  },
                  { name: "role", label: "Role", type: "string" },
                  { name: "unit", label: "Unit", type: "string" },
                  {
                    name: "value",
                    label: "Value expression",
                    type: "string",
                    description:
                      "JS expression over $ (the request); defaults to $.",
                  },
                  {
                    name: "transform",
                    label: "Transform",
                    type: "string",
                    description:
                      "JS expression over value, e.g. (Number(value) - 32) * 5 / 9.",
                  },
                ],
              },
            },
          ],
          exactlyOne: ["target", "targets"],
        },
      },
    ],
    settingsTabs: [
      { id: "settings", label: "Settings", fields: ["bind", "port", "token"] },
      { id: "endpoints", label: "Endpoints", fields: ["endpoints"] },
    ],
  },
  {
    id: "history.at",
    name: "History value at time",
    timeoutMs: 15000,
    help: "Reads the last stored value at or before a timestamp from the history adapter already configured for that state. Read-only; it never writes history.",
    usage: [
      "**From a logic**",
      "",
      "```js",
      'call("history.at", { id: "0_userdata.0.Zaehler.TVerbrauch", at: Date.now() - 86400000 }, (row, error) => {',
      '  if (error) return log("history failed: " + error);',
      '  log(row ? row.val : "no sample");',
      "});",
      "```",
      "",
      "The adapter is taken from the state's `common.custom` history configuration (`history.*`, `influxdb.*` or `sql.*`). Pass `adapter` explicitly to override it.",
      "",
      "Returns `{ val, ts, adapter }`, or `null` when no sample exists before `at`.",
    ].join("\n"),
  },
  {
    id: "technitium",
    name: "Technitium DNS",
    timeoutMs: 10000,
    secured: true,
    help: "Temporarily pauses Technitium's block lists for a number of minutes. The API token is read from /etc/ihome/technitium.token or TECHNITIUM_TOKEN, never from a state or the browser.",
    usage: [
      "**From an HTML tile or logic**",
      "",
      "```js",
      'const result = await ihome.call("technitium", { minutes: 2 });',
      '// or, from a logic: call("technitium", { minutes: 2 }, callback)',
      "```",
      "",
      "Returns `{ ok: true, minutes, till }`. `minutes` is clamped to 1…60.",
      "",
      "The token file is `/etc/ihome/technitium.token`; `TECHNITIUM_TOKEN` overrides it. The URL defaults to `http://127.0.0.1:5380`; `TECHNITIUM_URL` overrides it.",
    ].join("\n"),
  },
  {
    id: "telegram",
    name: "Telegram",
    timeoutMs: 10000,
    secured: true,
    help: "Sends messages through a Telegram bot using the official Bot API. Configure the bot token and default chat ID under Settings; keep the token private because it controls the bot.",
    usage: [
      "**Setup**",
      "",
      "1. Create a bot with **@BotFather** (`/newbot`) and copy the HTTP API token.",
      "2. Open the bot in Telegram, press **Start** and send a message.",
      "3. Paste the token under **Settings**, press **Detect chat ID** or enter a known chat ID, then **Send test message** to verify and save/enable the plugin.",
      "",
      "**From a logic**",
      "",
      "```js",
      'call("telegram", { text: "Heizung: Fenster offen" }, (data, error) => {',
      '  if (error) log("telegram: " + error, "warn");',
      "});",
      "```",
      "",
      "**From an HTML tile**",
      "",
      "```js",
      'await ihome.call("telegram", { text: "Hello" });',
      "```",
      "",
      "**Options**",
      "",
      "- `text` (required): message text.",
      "- `chatId`: override the default chat ID.",
      "- `parseMode`: `HTML` or `MarkdownV2` (overrides the setting).",
      "- `silent`: `true` sends without a notification sound.",
      "",
      "**Template and function**",
      "",
      "- **Templates → Logic → Telegram notification** sends the new value of a chosen state whenever it changes.",
      "- The callable function `TelegramSend(text)` is offered in the code picker as `fn(\"TelegramSend\", text)`; it schedules the plugin call and returns immediately.",
      "",
      "A bot can only message a user who pressed Start or a group it was added to. If Telegram returns 409, another client (such as the old ioBroker Telegram adapter) is still polling the bot token.",
    ].join("\n"),
    settingsSchema: [
      {
        name: "token",
        label: "Bot token",
        type: "string",
        required: true,
        placeholder: "123456789:AA…",
        description:
          "HTTP API token from @BotFather. Stored in the plugin settings; keep backups private.",
      },
      {
        name: "chatId",
        label: "Default chat ID",
        type: "string",
        required: true,
        lookup: "telegram-chat",
        action: "telegram-test",
        placeholder: "123456789",
        description:
          "Private chat id (positive) or group id (negative). Send the bot a message, then press Detect chat ID, or send a test message including this chat ID.",
      },
      {
        name: "parseMode",
        label: "Parse mode",
        type: "select",
        options: ["HTML", "MarkdownV2"],
        placeholder: "Plain text",
        description:
          "How Telegram interprets formatting in message text. Leave empty for plain text.",
      },
      {
        name: "silent",
        label: "Silent messages",
        type: "boolean",
        default: false,
        description: "Send messages without a notification sound.",
      },
    ],
    contributions: {
      logic: [
        {
          id: "telegram-notification",
          name: "Telegram notification",
          description:
            "Sends the new state value to Telegram whenever the selected state changes.",
          help: "Sends a message through the enabled Telegram plugin whenever the trigger state changes. The message starts with `iHome: ` and includes the new value. Apply the template, then edit the logic to change the text, add a condition, or choose another trigger.",
          params: [
            {
              name: "trigger",
              label: "Trigger state",
              type: "state",
              description: "The state whose changes send a Telegram message.",
            },
          ],
          logic: {
            id: "telegram-notification",
            name: "Telegram notification",
            kind: "function",
            inputs: {
              trigger: {
                from: { type: "state", ref: "{{trigger}}" },
                kind: "event",
              },
            },
            mode: "statements",
            expr: {
              code: 'call("telegram", { text: "iHome: " + String(get("trigger")) }, (data, error) => {\n  if (error) log("Telegram: " + error, "warn");\n});',
            },
          },
        },
      ],
      functions: [
        {
          id: "send-message",
          name: "TelegramSend",
          description:
            "Send a Telegram message through the Telegram plugin.",
          mode: "statements",
          callable: true,
          params: ["text"],
          code: 'call("telegram", { text: String(text) }, (data, error) => {\n  if (error) log("Telegram: " + error, "warn");\n});\nreturn true;',
        },
      ],
    },
  },
  {
    id: "mcp.server",
    name: "MCP server",
    defaultEnabled: false,
    timeoutMs: 20000,
    secured: true,
    help: "Exposes iHome-specific tools over the Model Context Protocol on its own streamable-HTTP endpoint. Disabled by default; enable it here and add the URL to your coding agent. Install iobroker.mcp alongside for generic ioBroker states and objects.",
    usage: [
      "**What it does**",
      "",
      "- Runs a Model Context Protocol server (spec 2026-07-28, with 2025-era client compatibility) on its own HTTP port.",
      "- Exposes iHome tools only (`ihome_*`): pages/sections/tiles/slots, logics/actions, variables, functions, options, overrides, templates and state references.",
      "- Generic ioBroker tools (states, objects, admin) stay with `iobroker.mcp`; configure both MCP servers side by side.",
      "- Devices/legacy `deviceList`, templates, users/security, plugins and Caddy are read-only or not exposed.",
      "",
      "**Enable**",
      "",
      "1. Keep **Allow writes** off for a read-only server, or turn it on when the agent may edit configuration.",
      "2. Defaults: bind `127.0.0.1`, port `8098`, path `/mcp`, no token. A non-loopback bind requires a bearer token and refuses to start without one.",
      "3. Save/enable the plugin, then connect a client.",
      "",
      "**MCP client configuration**",
      "",
      "```json",
      "{",
      '  "mcpServers": {',
      '    "ihome": { "type": "http", "url": "http://127.0.0.1:8098/mcp" },',
      '    "iobroker": { "type": "http", "url": "http://127.0.0.1:8011/mcp" }',
      "  }",
      "}",
      "```",
      "",
      "With a token set, send `Authorization: Bearer <token>` (client-specific headers field; in OpenCode add `\"oauth\": false` and `\"headers\": { \"Authorization\": \"Bearer {env:IHOME_MCP_TOKEN}\" }`). OpenCode V2 example in `~/.config/opencode/opencode.json`:",
      "",
      "```jsonc",
      "{",
      '  "$schema": "https://opencode.ai/config.json",',
      '  "mcp": {',
      '    "servers": {',
      '      "ihome": { "type": "remote", "url": "http://127.0.0.1:8098/mcp" },',
      '      "iobroker": { "type": "remote", "url": "http://127.0.0.1:8011/mcp" }',
      "    }",
      "  }",
      "}",
      "```",
      "",
      "**Prompts (OpenCode slash commands)**",
      "",
      "- `/ihome:overview` — counts and IDs for pages, logics, variables and options.",
      "- `/ihome:find <query>` — search pages, tiles, logics, variables, functions, options.",
      "- `/ihome:trace-state <stateId>` — where a broker state is referenced.",
      "- `/ihome:inspect-tile <page> [tile]` — page/tile slots, sources, sparklines and rules.",
      "",
      "**Writes and safety**",
      "",
      "- Writes are refused unless **Allow writes** is on.",
      "- Every write reads and validates the full document first, saves a JSON snapshot under **Backup folder** (newest 20 per document), then writes the config state.",
      "- Logics and variables reload through the adapter's existing config subscriptions.",
      "- `ihome_info` shows server state and document counts; `ihome_state_references` finds what references a state id.",
    ].join("\n"),
    settingsSchema: [
      {
        name: "bind",
        label: "Bind address",
        type: "string",
        default: "127.0.0.1",
        description:
          "Listen address. Default 127.0.0.1 (local only). Non-loopback requires a token.",
      },
      {
        name: "port",
        label: "Port",
        type: "number",
        default: 8098,
        description: "TCP port for the streamable HTTP MCP endpoint.",
      },
      {
        name: "path",
        label: "Path",
        type: "string",
        default: "/mcp",
        description: "HTTP path of the MCP endpoint.",
      },
      {
        name: "token",
        label: "Bearer token (optional)",
        type: "string",
        description:
          "When set, every request needs Authorization: Bearer <token>. Required when bind is not loopback.",
      },
      {
        name: "allowWrites",
        label: "Allow writes",
        type: "boolean",
        default: false,
        description:
          "Let tools edit logics, variables, pages/sections/tiles, functions and options. Read tools always work.",
      },
      {
        name: "backupDir",
        label: "Backup folder",
        type: "string",
        default:
          "/opt/iobroker/iobroker-data/files/ihome.meta/mcp/backups",
        description:
          "Folder for pre-change JSON snapshots. Newest 20 snapshots per document are kept.",
      },
    ],
  },
];

/** Ids kept only as call aliases (`network.wake` → `network.info`); a user
 *  plugin must not take them. */
const RETIRED_PLUGIN_IDS = new Set(["network.wake"]);

/** Retired built-ins: valid for an existing config entry (migration
 *  fallback) but never seeded for new installs. */
export const LEGACY_BUILTIN_PLUGINS: readonly BuiltinPluginDef[] = [
  {
    id: "external-access",
    name: "Caddy services",
    timeoutMs: 20_000,
    secured: true,
    help: "Caddy logins and public routes: users are stored as bcrypt hashes, services.json turns http.in webhooks, local proxies and root site services into generated snippets your Caddyfile imports. It never edits the Caddyfile and only reloads Caddy when you press the button.",
    usage: [
      "**What it does**",
      "",
      "- Stores the Caddy Basic-Auth users in `users.json` (bcrypt only) and writes `caddy-users.conf`.",
      "- Stores public services in `services.json` and writes `caddy-services.conf` (webhooks/proxies) plus `caddy-sites.conf` (root sites on their own port).",
      "- Runs `caddy validate` before `caddy reload`, and only when you press the button.",
      "",
      "**Caddyfile (once)**",
      "",
      "```",
      "home.example.com {",
      "    import /opt/iobroker/iobroker-data/files/ihome.meta/external-access/caddy-services.conf",
      "",
      "    handle {",
      "        basic_auth {",
      "            import /opt/iobroker/iobroker-data/files/ihome.meta/external-access/caddy-users.conf",
      "        }",
      "        reverse_proxy 127.0.0.1:8082",
      "    }",
      "}",
      "```",
      "",
      "The services import must come **before** the catch-all `handle` (Caddy `handle`",
      "blocks are first-match). The card writes `caddy-services.conf`; never edit the",
      "Caddyfile from this plugin. The snippet uses `basic_auth` (Caddy 2.8+); on older",
      "Caddy use `basicauth` in your own Caddyfile.",
      "",
      "**Webhook service**",
      "",
      "Exposes one `http.in` endpoint without Basic Auth, protected only by its token:",
      "`https://…/phone-event?token=…`. The token stays in the `http.in` plugin settings;",
      "rotate it in the card and copy the new link.",
      "",
      "**Proxy service**",
      "",
      "Exposes a local upstream behind the Basic-Auth users, e.g. `/opencode` →",
      "`127.0.0.1:49374`. `strip prefix` turns `/opencode/*` into `/*` for the app.",
      "Only loopback and private upstreams are accepted.",
      "",
      "**Site service**",
      "",
      "Exposes an upstream at its own root on a dedicated port, for apps that do not",
      "support a subpath (e.g. OpenCode's web UI). Pick `Basic Auth` or `upstream auth`",
      "(the app authenticates itself, e.g. OpenCode's pairing links). The card shows the",
      "link `https://<host>:<port>/`. Import `caddy-sites.conf` once at the **top level**",
      "of the Caddyfile (outside the site block) and forward the port in the router. The",
      "site address uses the hostname from the public URL.",
      "",
      "Never expose ioBroker Admin, the ioBroker socket or Caddy's own admin API as a",
      "service.",
      "",
      "Use `https://…` for external access. `tls internal` instead of a public domain",
      "works for a LAN-only HTTPS setup (the browser warns about the local CA).",
      "",
      "**Install Caddy**",
      "",
      "- Linux: https://caddyserver.com/docs/install#debian-ubuntu-raspbian (apt repo), then `systemctl enable --now caddy`.",
      "- Windows: `winget install CaddyServer.Caddy` or `choco install caddy`; run `caddy run --config C:/caddy/Caddyfile` as a service.",
      "- macOS: `brew install caddy`; `brew services start caddy`.",
      "",
      "**Verify**",
      "",
      "```",
      "caddy validate --config /etc/caddy/Caddyfile",
      "caddy reload  --config /etc/caddy/Caddyfile",
      "curl -I https://home.example.com/ihome/",
      "```",
      "",
      "Router: forward TCP 443 (and 80 for the ACME challenge) to the host running Caddy.",
      "The user list here is only the Basic-Auth list; it does not create ioBroker users.",
    ].join("\n"),
    settingsSchema: [
      {
        name: "dir",
        label: "Data folder",
        type: "string",
        description:
          "Absolute folder for users.json, services.json and the generated snippets, e.g. /opt/iobroker/iobroker-data/files/ihome.meta/external-access",
      },
      {
        name: "caddyConfig",
        label: "Caddyfile",
        type: "string",
        default: "/etc/caddy/Caddyfile",
        description: "Used by the validate and reload commands.",
      },
      {
        name: "reloadCommand",
        label: "Reload command",
        type: "string",
        description:
          "Empty runs: caddy reload --config <Caddyfile>. Set it when Caddy is managed differently.",
      },
      {
        name: "publicUrl",
        label: "Public URL",
        type: "string",
        description:
          "Checked for status only, e.g. https://home.example.com/ihome/",
      },
      {
        name: "opencodePasswordFile",
        label: "OpenCode password file",
        type: "string",
        default: "/opt/iobroker/opencode-password",
        description:
          "Used by the Pair device action; read from disk and never returned.",
      },
    ],
  },
];

export const DEFAULT_PLUGIN_TIMEOUT_MS = 5000;
export const MIN_PLUGIN_TIMEOUT_MS = 100;
export const MAX_PLUGIN_TIMEOUT_MS = 30_000;
export const MAX_PLUGIN_CODE = 200_000;
export const MAX_PLUGIN_HELP = 20_000;
export const MAX_PLUGIN_USAGE = 20_000;
export const MAX_PLUGIN_SETTINGS = 20_000;

const ID = /^[a-z][a-z0-9._-]{0,63}$/;

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function timeoutOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_PLUGIN_TIMEOUT_MS;
  }
  return Math.min(
    MAX_PLUGIN_TIMEOUT_MS,
    Math.max(MIN_PLUGIN_TIMEOUT_MS, Math.round(value)),
  );
}

function textOf(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text && text.length <= max ? text : undefined;
}

function jsonish(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function jsonValue(value: unknown): boolean {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(jsonValue);
  if (record(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    return Object.values(value).every(jsonValue);
  }
  return false;
}

export function pluginSettings(
  value: unknown,
): Record<string, unknown> | undefined {
  const parsed = jsonish(value);
  if (!record(parsed)) return undefined;
  try {
    if (
      JSON.stringify(parsed).length > MAX_PLUGIN_SETTINGS ||
      !Object.values(parsed).every(jsonValue)
    ) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export const MAX_PLUGIN_BUNDLE = 50_000;
const MAX_BUNDLE_CONTROLS = 100;

/** Strict shape for a plugin's declarative device; `undefined` means invalid. */
export function pluginBundleOf(value: unknown): PluginBundle | undefined {
  if (!record(value) || value.version !== 1) return undefined;
  if (JSON.stringify(value).length > MAX_PLUGIN_BUNDLE) return undefined;
  if (!record(value.device)) return undefined;
  const device = value.device;
  if (!Array.isArray(device.controls)) return undefined;
  if (
    device.controls.length < 1 ||
    device.controls.length > MAX_BUNDLE_CONTROLS
  ) {
    return undefined;
  }
  const controls: PluginBundleControl[] = [];
  for (const raw of device.controls) {
    if (!record(raw)) return undefined;
    const state = textOf(raw.state, 200);
    const feature = textOf(raw.feature, 80);
    if (!state || !feature) return undefined;
    const control: PluginBundleControl = { state, feature };
    if (raw.label !== undefined) {
      const label = textOf(raw.label, 80);
      if (!label) return undefined;
      control.label = label;
    }
    if (raw.unit !== undefined) {
      const unit = textOf(raw.unit, 40);
      if (!unit) return undefined;
      control.unit = unit;
    }
    if (raw.role !== undefined) {
      const role = textOf(raw.role, 80);
      if (!role) return undefined;
      control.role = role;
    }
    if (raw.type !== undefined) {
      const type = textOf(raw.type, 40);
      if (!type) return undefined;
      control.type = type;
    }
    if (raw.writable !== undefined) {
      if (typeof raw.writable !== "boolean") return undefined;
      control.writable = raw.writable;
    }
    if (raw.transform !== undefined) {
      if (!record(raw.transform)) return undefined;
      control.transform = raw.transform;
    }
    controls.push(control);
  }
  const result: PluginBundleDevice = { controls };
  if (device.name !== undefined) {
    const name = textOf(device.name, 64);
    if (!name) return undefined;
    result.name = name;
  }
  if (device.type !== undefined) {
    const type = textOf(device.type, 40);
    if (!type) return undefined;
    result.type = type;
  }
  if (device.icon !== undefined) {
    const icon = textOf(device.icon, 200);
    if (!icon) return undefined;
    result.icon = icon;
  }
  if (device.size !== undefined) {
    if (!record(device.size)) return undefined;
    const w = device.size.w;
    const h = device.size.h;
    if (
      typeof w !== "number" ||
      typeof h !== "number" ||
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      w > 20 ||
      h < 1 ||
      h > 10
    ) {
      return undefined;
    }
    result.size = { w, h };
  }
  return { version: 1, device: result };
}

export function validPluginId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function builtinDef(
  id: string,
  builtins: readonly BuiltinPluginDef[],
): BuiltinPluginDef | undefined {
  return builtins.find((entry) => entry.id === id);
}

function validEntry(
  value: unknown,
  builtins: readonly BuiltinPluginDef[],
): AdapterPlugin | null {
  if (!record(value)) return null;
  const id = typeof value.id === "string" ? value.id : "";
  if (!validPluginId(id)) return null;
  if (RETIRED_PLUGIN_IDS.has(id)) return null;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name || name.length > 64) return null;
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") {
    return null;
  }

  const builtin = builtinDef(id, builtins);
  const settings = pluginSettings(value.settings);
  if (value.builtin === true) {
    // A retired built-in keeps validating until the migration turns it into a
    // file plugin; a user entry must not use a shipped built-in id.
    const def = builtin ?? builtinDef(id, LEGACY_BUILTIN_PLUGINS);
    if (!def) return null;
    return {
      id,
      name: def.name,
      enabled: value.enabled !== false,
      builtin: true,
      timeoutMs: timeoutOf(value.timeoutMs),
      debug: value.debug === true,
      ...(typeof value.secured === "boolean" ? { secured: value.secured } : {}),
      ...(def.help ? { help: def.help } : {}),
      ...(def.usage ? { usage: def.usage } : {}),
      ...(def.settingsSchema ? { settingsSchema: def.settingsSchema } : {}),
      ...(def.settingsTabs ? { settingsTabs: def.settingsTabs } : {}),
      ...(def.contributions ? { contributions: def.contributions } : {}),
      ...(settings ? { settings } : {}),
      code: undefined,
    };
  }
  // A shipped builtin id is reserved for its implementation; a retired one
  // becomes an ordinary file plugin after the migration.
  if (builtin && !builtinDef(id, LEGACY_BUILTIN_PLUGINS)) return null;

  // Code may live in `ihome.meta/plugins/<id>/index.js`; the config entry
  // then carries only the runtime flags.
  let code: string | undefined;
  if (value.code !== undefined) {
    if (typeof value.code !== "string" || value.code.trim() === "") return null;
    if (value.code.length > MAX_PLUGIN_CODE) return null;
    code = value.code;
  }
  const help = textOf(value.help, MAX_PLUGIN_HELP);
  const usage = textOf(value.usage, MAX_PLUGIN_USAGE);
  const settingsSchema = pluginSettingsSchema(value.settingsSchema);
  const settingsTabs =
    value.settingsTabs === undefined
      ? undefined
      : settingsSchema
        ? parseSettingsTabs(value.settingsTabs, settingsSchema)
        : undefined;
  if (value.settingsTabs !== undefined && !settingsTabs) return null;
  const bundle =
    value.bundle === undefined ? undefined : pluginBundleOf(value.bundle);
  if (value.bundle !== undefined && !bundle) return null;
  return {
    id,
    name,
    enabled: value.enabled !== false,
    builtin: false,
    timeoutMs: timeoutOf(value.timeoutMs),
    debug: value.debug === true,
    ...(typeof value.secured === "boolean" ? { secured: value.secured } : {}),
    ...(help ? { help } : {}),
    ...(usage ? { usage } : {}),
    ...(settings ? { settings } : {}),
    ...(settingsSchema ? { settingsSchema } : {}),
    ...(settingsTabs ? { settingsTabs } : {}),
    ...(bundle ? { bundle } : {}),
    ...(code ? { code } : {}),
  };
}

/** The valid, unique plugin entries of a native config array. */
export function validAdapterPlugins(
  value: unknown,
  builtins: readonly BuiltinPluginDef[] = BUILTIN_PLUGINS,
  log?: (message: string) => void,
): AdapterPlugin[] {
  if (!Array.isArray(value)) {
    if (value !== undefined && value !== null) {
      log?.("plugin list: expected an array");
    }
    return [];
  }
  const seen = new Set<string>();
  const plugins: AdapterPlugin[] = [];
  for (const [index, entry] of value.entries()) {
    const plugin = validEntry(entry, builtins);
    if (!plugin) {
      const id =
        record(entry) && typeof entry.id === "string"
          ? entry.id
          : `#${index + 1}`;
      log?.(`plugin list: ignoring invalid entry ${id}`);
      continue;
    }
    if (seen.has(plugin.id)) {
      log?.(`plugin list: ignoring duplicate plugin ${plugin.id}`);
      continue;
    }
    seen.add(plugin.id);
    plugins.push(plugin);
  }
  return plugins;
}

/** Valid entries plus every missing builtin, enabled by default. */
export function seedBuiltinPlugins(
  value: unknown,
  builtins: readonly BuiltinPluginDef[] = BUILTIN_PLUGINS,
  log?: (message: string) => void,
): AdapterPlugin[] {
  const plugins = validAdapterPlugins(value, builtins, log);
  const ids = new Set(plugins.map((plugin) => plugin.id));
  for (const builtin of builtins) {
    if (ids.has(builtin.id)) continue;
    plugins.push({
      id: builtin.id,
      name: builtin.name,
      enabled: builtin.defaultEnabled !== false,
      builtin: true,
      timeoutMs: builtin.timeoutMs ?? DEFAULT_PLUGIN_TIMEOUT_MS,
      debug: false,
      ...(builtin.help ? { help: builtin.help } : {}),
      ...(builtin.usage ? { usage: builtin.usage } : {}),
      ...(builtin.secured ? { secured: true } : {}),
      ...(builtin.settingsSchema
        ? { settingsSchema: builtin.settingsSchema }
        : {}),
      ...(builtin.settingsTabs ? { settingsTabs: builtin.settingsTabs } : {}),
      ...(builtin.contributions ? { contributions: builtin.contributions } : {}),
      code: undefined,
    });
  }
  return plugins;
}

/**
 * The config to persist when seeding builtins: the raw entries stay untouched
 * (invalid ones are only ignored at runtime and logged), plus every missing
 * builtin. Never persist the filtered list, which would delete admin data.
 */
export function pluginConfigWithBuiltins(
  raw: unknown,
  builtins: readonly BuiltinPluginDef[] = BUILTIN_PLUGINS,
): unknown[] {
  const current = Array.isArray(raw) ? raw : [];
  // A built-in's secured default applies once; an explicit false from the
  // Plugins page stays in the raw entry and is never overwritten.
  const upgraded = current.map((value) => {
    if (!record(value)) return value;
    const def = builtins.find((builtin) => builtin.id === value.id);
    if (!def?.secured || value.secured !== undefined) return value;
    return { ...value, secured: true };
  });
  const validBuiltinIds = new Set(
    validAdapterPlugins(raw, builtins)
      .filter((plugin) => plugin.builtin)
      .map((plugin) => plugin.id),
  );
  const missing = builtins
    .filter((builtin) => !validBuiltinIds.has(builtin.id))
    .map((builtin) => ({
      id: builtin.id,
      name: builtin.name,
      enabled: builtin.defaultEnabled !== false,
      builtin: true,
      timeoutMs: builtin.timeoutMs ?? DEFAULT_PLUGIN_TIMEOUT_MS,
      debug: false,
      ...(builtin.secured ? { secured: true } : {}),
      code: undefined,
    }));
  return [...upgraded, ...missing];
}

/** The `plugin` message payload, or the reason it cannot be used. */
export function parsePluginMessage(
  value: unknown,
): { ok: true; message: PluginMessage } | { ok: false; error: string } {
  if (!record(value)) return { ok: false, error: "invalid plugin message" };
  const id = typeof value.id === "string" ? value.id.trim() : "";
  if (!id) return { ok: false, error: "plugin message needs an id" };
  return {
    ok: true,
    message: {
      id,
      ...(value.payload !== undefined ? { payload: value.payload } : {}),
    },
  };
}

export function pluginReply(result: unknown): PluginReply {
  return { ok: true, result };
}

export function pluginError(error: unknown): PluginReply {
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  };
}
