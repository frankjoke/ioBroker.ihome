# ioBroker.ihome

iHome is a dashboard adapter for ioBroker: a Svelte single-page app (installable as a PWA) for
monitoring and controlling your smart home, with pages, devices, templates and formulas.

The adapter itself is minimal — it owns the dashboard's JSON documents and exits. The UI is served
by the `web` adapter and talks to ioBroker over socket.io.

## Installation

Install from GitHub through the admin UI:

1. ioBroker Admin → **Adapters** → **Install from custom URL**
2. Enter `https://github.com/frankjoke/ioBroker.ihome`
3. Create an instance of `ihome` (there is no configuration dialog)

Then open:

- the **iHome dashboard** link on the admin/web start page, or
- `http://<ioBroker-host>:8082/ihome/index.html`

## Data

The dashboard stores its documents in the adapter's own namespace, as JSON states:

| State | Content |
|-------|---------|
| `ihome.0.config.pageList` | pages, sections, tiles and slots |
| `ihome.0.config.logicList` | logics/actions plus logic and API templates |
| `ihome.0.config.variableList` | global variables |
| `ihome.0.config.functionList` | reusable function snippets |
| `ihome.0.config.overrideList` | source repairs and derived values |
| `ihome.0.config.iconPool` | icon library and role/template defaults |

Tile and bundle templates live as one JSON file each under
`ihome.meta/templates/<kind>/<id>.json`; plugins live under
`ihome.meta/plugins/<id>/` (`plugin.json` + `index.js`).

The UI connects to socket.io on port `8081` of the host that served the page. For reverse-proxy or
non-standard setups, open the dashboard as `…/ihome/index.html?socket=wss://host/path/socket.io`.

## Push notifications

Push reaches an installed PWA even when it is closed. It needs HTTPS (the iobroker.pro page or a
local HTTPS proxy); on iOS 16.4+ the PWA must be added to the home screen.

1. Open iHome over HTTPS → **Server & Security** → **This phone** → **Enable notifications**.
   The adapter generates the VAPID pair on first start and stores the private key encrypted; no
   manual key setup is needed.
2. Send a test from the card, from a script, or from a logic:

```js
sendTo("ihome.0", "notify", { title: "Alarm", body: "Pump pressure low", level: "error" });
notify("Alarm", "Pump pressure low", "error"); // inside a logic
```

The lock-screen text is generic by default; add `showBody: true` to the `sendTo` payload to show the
full title and body. To rotate the VAPID keys later, use the instance config dialog
(**Push notifications**) or generate a pair with `npm run vapid`.

## Logic fetchJson

Inside a logic, `fetchJson` fetches JSON without blocking the event. The
callback runs later in the same logic, one request at a time:

```js
fetchJson("https://api.example/price", (data, error) => {
  if (error) return;
  set("0_userdata.0.Price", data.value);
});
```

`set("$self", value)` writes the logic's own output. Requests time out after
10 s; a logic waits on at most 10 requests. An optional third argument accepts
`{ method, headers, body }`.

## Device templates (API)

**Templates → API (Logic + Device)** defines a JS object once and generates the
states plus one machine for a JSON/HTTP device. The object has `params`, an
`itemList`, and pure `readRequest(params)` / `writeRequest(value, item, params)`
functions that return `{ url, options }`. Each item defines its state (`name`,
`type`, `role`, `unit`, `states`, `readOnly`, …) and its mapping (`source`,
`foreignWriteName`, `conversion`, `setConversion`, `updateAlways`, `ack`).

See [DEVICE-TEMPLATES.md](DEVICE-TEMPLATES.md) for the full field reference,
state-source mode, dotted-key paths and examples.

The apply form also has an optional **Device name**. When filled, a device is
created with controls from `itemList`; `deviceType` and per-item `feature`
choose the device type and visual preset. Empty means states and logic only.
Apply saves the current user-template definition first, so unsaved edits are
not silently lost.

The built-in **SHRDZM / MQTT electricity meter** is a state-source example: it
reads the SHRDZM JSON from an MQTT state, creates a `Meter` device with energy,
power, voltage and current, and needs no HTTP.

## Templates page

The cogs menu’s **Templates** page groups the reusable definitions by type:
Device (visual tile templates), Logic, Bundle, and API (Logic + Device).
Templates are stored as files under `ihome.meta/templates/<kind>/<id>.json`
(the file kind `device` holds the role-based tile templates); formulas and
functions are edited from their entry forms, and Device/Logic/Bundle/API
templates are applied from the list.

The generated states and logic are unlinked copies: editing the template later
does not touch them, and the template stays available for another device.
Applying again updates only states whose properties actually changed. Use a
`state` parameter for tokens so the secret is read at runtime instead of being
embedded in the logic document.

A template can also read one JSON state instead of polling HTTP:

```js
{
  readFrom: "state",
  params: [{ name: "source", label: "Source state", type: "state" }],
  itemList: [
    { name: "energy", type: "number", source: ["1.8.0"], readOnly: true },
    { name: "power", type: "number", source: ["1.7.0"], readOnly: true },
  ],
}
```

`source` is a dot path (`"data.power"`) or an array of exact keys
(`["1.8.0"]`) for JSON keys that contain dots. State templates are read-only:
the generated machine listens to the source state, parses a JSON string, and
updates the generated states with `ack: true`. No timer, HTTP or write rows.

## MCP server for coding agents

iHome includes a built-in **MCP server** plugin (`mcp.server`) that exposes
iHome-specific tools over its own streamable-HTTP endpoint. It is **disabled by
default**: enable it on the **Plugins** page, and configure it side by side
with the separate `iobroker.mcp` adapter for generic ioBroker states, objects
and admin topics.

- Default endpoint: `http://127.0.0.1:8098/mcp` (bind `127.0.0.1`, port `8098`,
  path `/mcp`). The server speaks the MCP `2026-07-28` revision and older
  `2025-*` streamable-HTTP clients from the same endpoint.
- **Allow writes** is off by default. Read tools always work; write tools refuse
  until it is enabled. Every write validates the complete document, saves a
  JSON snapshot under the configured backup folder (newest 20 per document),
  then writes the iHome config state. Writes cover logics/actions,
  pages/sections/tiles/slots, functions and options; devices/templates,
  users/security, plugins and Caddy stay read-only or out of scope.
- Optional bearer token: set **Bearer token** in the plugin settings and send
  `Authorization: Bearer <token>`. A non-loopback bind requires a token and
  refuses to start without one.
- Tools are prefixed `ihome_`: `ihome_info`, `ihome_search`,
  `ihome_list_pages`/`ihome_get_page`, `ihome_list_logics`/`ihome_get_logic`,
  `ihome_list_variables`/`ihome_get_variable`, `ihome_list_functions`,
  `ihome_list_options`, `ihome_list_overrides`, `ihome_list_templates`,
  `ihome_state_references`, `ihome_get_log`, `ihome_logic_status`,
  `ihome_validate_config`, `ihome_get_state_info`, `ihome_test_function`,
  guarded `ihome_test_logic`, and guarded upsert/delete tools for logics,
  pages, sections, tiles, functions and options. Variable names are read from
  state objects (`custom.ihome.variableName`) and edited in the state editor.
- Prompts (OpenCode slash commands): `/ihome:overview`,
  `/ihome:find <query>`, `/ihome:trace-state <stateId>`,
  `/ihome:inspect-tile <page> [tile]`, `/ihome:diagnose-logic <logicId>`,
  `/ihome:explain-state <stateId>` and `/ihome:audit-config`.

Generic MCP client configuration (for example Claude Desktop or another
coding agent):

```json
{
  "mcpServers": {
    "ihome": { "type": "http", "url": "http://127.0.0.1:8098/mcp" },
    "iobroker": { "type": "http", "url": "http://127.0.0.1:8011/mcp" }
  }
}
```

OpenCode V2 example (`~/.config/opencode/opencode.json`; `opencode mcp add
ihome --global --url http://127.0.0.1:8098/mcp` does the same):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "ihome": { "type": "remote", "url": "http://127.0.0.1:8098/mcp" },
      "iobroker": { "type": "remote", "url": "http://127.0.0.1:8011/mcp" }
    }
  }
}
```

For a token-protected endpoint add the header and disable OAuth:

```jsonc
{
  "type": "remote",
  "url": "http://127.0.0.1:8098/mcp",
  "oauth": false,
  "headers": { "Authorization": "Bearer {env:IHOME_MCP_TOKEN}" }
}
```

The plugin's own **Help/Usage** text repeats the same setup.

## Development

```bash
npm install
npm run dev      # dev server on :5173, against the broker in .env.development.local
npm run dev:iplugin -- settings  # HMR for one iPlugin (npm workspace)
npm run build    # writes the SPA to www/ (committed — it is what GitHub installs ship)
npm test         # vitest + package + integration tests
npm run check    # svelte-check
npm run lint     # eslint
```

For a quick UI-only deploy into a running broker (no adapter install; the files
land in its file storage and the web adapter serves them):

```bash
IOBROKER_MCP=http://<broker>:8082/mcp/ npm run deploy:www
```

`www/` is tracked on purpose: ioBroker installs from GitHub without building the frontend, so run
`npm run build` before committing UI changes.

iPlugins are npm workspaces under `iplugins/<id>/`: each has its own
`package.json`, `tsconfig.json` and Vite config, builds to
`www/iplugins/<id>.html`, and can run HMR with
`npm run dev:iplugin -- <id>`. Open `ihome.code-workspace` to edit a plugin in
its own VSCode folder.

Vite 8 runs **one dev server per project**: if it says another process holds
the project, stop that server first (or append `-- --bypass-lock`).

## Changelog
### 0.6.19 (2026-12-07)

Logic and Actions gained `$target` (the output's current value, state or memory) and one broker value cache for output writes, so an external switch no longer makes the next action skip its command. New logics start disabled, log-only saves do not restart the engine, and engine logs distinguish a full start, a restarted logic and other updates. Timers are no longer blocked by stale is/edge/ack filters; Timeout, Enter and Exit are state rows, and the state-id menu, ID-with-name labels, constants and room/function enum filters are available in the editors. The tile detail can be dragged by its header, and overrides that write read-only states now use ack=true. The Logic iPlugin waits for the object cache before mounting.

### 0.6.18 (2026-12-06)

Keeps the dashboard connected on a slow link: the SPA lets the socket reconnect itself, keeps cached values and only rebuilds the connection after a sustained outage. Logic state changes log every goto as a move with its event cause, detail buttons follow their slot rule's icon, colour and background, and timer rows ignore stale condition, edge and ack filters so a timer always fires unless its if condition says otherwise. Explicitly re-entering the current state runs its exit/enter code again.

### 0.6.17 (2026-12-05)

The States & Logic Workbench keeps the adapter log as a right-side split on wide screens and remembers Show log across Logic and Actions. Ago labels show half units and refresh every 5 s; machine rows use their state-transition time, and logic names in the state picker are sorted. The mobile state editor keeps list and detail visible, switch tiles use the active look, and logic variable inputs bound to another logic read the producer's output state before their first event.

### 0.6.15 (2026-12-02)

The States & Logic tool now uses CodeMirror for its code fields: syntax highlighting with an iHome palette, right-click and long-press actions (insert a state, comment, format the code), and editor settings under Settings → Interface (font, size, colour scheme, tab size, line numbers, wrap). The logic editor is reorganised: a state opens on Timeout, the machine's States are the first tab with a + State button, events carry log and continue on their line, and conditions live in a removable subpanel with a + Condition button. The output block shows the current value and target on one line. Settings also initialises the stores its tabs need, so template editors load and save, and applying a template opens the logic it created.

### 0.6.14 (2026-12-01)

The States & Logic Workbench gained a folding state detail: State, override and history lines carry their icon, live value and sparkline, with Save/Cancel on the line and a confirmation before a red trash. History offers a 2-day range, toasts name the item they saved, and overrides round their current value to the set decimals. On touch screens the cog menu opens a tool in a new tab with a dedicated button. The old States, Logic and Variables links redirect into the Workbench and deep links select the state or logic they name; the cog no longer lists the old pages. The Settings tool now initialises the stores its tabs need (templates, icons, pages, formulas, logic), so their editors load and save, and applying a template opens the logic or action it created.

### 0.6.13 (2026-12-01)

States and Logic now share one internal Workbench tool, opened from the cog menu under Tools. Its tabs are States, Actions, Logic, Variables and Constants, and they replace the main bar entries while it is open; the old States and Logic pages stay reachable in the cog menu as a fallback. Each tab scrolls its own list instead of the page, and all five use the same header row with icon, title, help and actions.

### 0.6.12 (2026-11-30)

The Connection tab now keeps the shaded page header with its icon and title, plus a short description above the broker form. The form stays permanently open; nothing else changed.

### 0.6.11 (2026-11-30)

Settings is now an internal iPlugin tool instead of an SPA page: the cog menu opens it under Tools, embedded or in its own tab, and its tabs replace the main bar entries while open. The Settings tool gathers Interface, Pages, Code, Templates, Icons, Connection, Security and Plugins, with a shared header row that folds out its description and keeps the page actions. Plugin management is native, the Pages editor lists Admin and plugin pages, and old /setup, /plugins, /templates and /formulas links redirect into it. Changes made in one tab reach other open apps live, old Setup state migrates once, and the standalone page connects immediately with the same config bar.

### 0.6.10 (2026-11-30)

Settings live in one place: the top bar is States, Logic and Setup. Setup now has Interface, Pages, Code, Templates, Icons, Connection, Security and Plugins tabs; About sits at the top of Interface and phone push in Security. The Pages tab lists admin and plugin pages, and the cog menu shows them again. Templates and Code keep the description beside the create/import buttons and put search, sort and source in one row. Web links work as tile and detail slots, +History adds points through the default history adapter, and history charts cap their samples with at most two parallel reads. The logic list scrolls on its own, keeps the open row visible, and solar history filters derived points.

### 0.6.9 (2026-11-29)

Fast startup and a self-healing connection: used states load in one bulk pass, sparklines wait for the main values, and the SPA retries a lost broker connection instead of staying red. The logic editor shows the full current value in a selectable field, clips long list readings, and lets number outputs choose a role and decimals. The States detail shows the last update time, age and ack. Test iPlugins are gone and a single iPlugin opens directly; cog-page tabs stay visible while scrolling.

### 0.6.8 (2026-11-29)

Normalizes the Plugins hub: Plugins is the primary entry, optional diagnostics and the Templates test are grouped under Optional, the old /iplugin URL uses the Plugins title, and a cog-menu separator keeps Setup after the plugin-page group.

### 0.6.7 (2026-11-29)

User Interface and Server & Security are merged into one Setup page with tabs Interface, Connection, Security, Phone and About, remembered per browser tab. The Plugins tab now hosts the iPlugins hub and the adapter-plugin manager; the separate iPlugins, User Interface and Server & Security menu entries are gone, while the old /ui and /server URLs still work. The plugin-page shortcut stays on the Plugins tab.

### 0.6.6 (2026-11-28)

Adds the first-party iPlugin platform: a cog-level iPlugins hub runs static Svelte pages beside the main UI, with a diagnostics reference plus optional Plugins and Templates test pages. Templates gained a built-in W → kW formula and a visible formula-syntax hint, and multistate states are now written as numbers with their `common.states` labels, avoiding ioBroker type warnings. Small buttons use 14 px icons so their height matches the compact controls. The toolchain is updated to Svelte 5.59, SvelteKit 3, Vite 8, TypeScript 6 and Vitest 5; the service worker was migrated and still keeps iPlugins out of the precache.

### 0.6.5 (2026-11-28)

The States editor can now write a live value with a type-aware field and an ack switch, and edits value labels with a shared **States (value → label)** row editor. Object and mixed data outputs are read-only and written with `ack`, and empty `common.states` are no longer created. Logic durations accept milliseconds (`100ms`, `1500ms`) for state timeouts and timer intervals. Forms use a framed property area, neutral buttons have a visible surface/border/hover, and override actions are compact.

### 0.6.4 (2026-11-27)

Logic writes can carry the source timestamp (`set(..., { ts })` / `state().set(..., { ts })`), so values from an API land at their own time and repeated hourly values are kept. Acknowledged writes (`ack: true`) may target read-only status states, while commands without `ack` stay refused. The history tab now anchors its range at the newest stored value, including planned future values. New timers default to a name from their schedule (`every2m`, `at20_30`, `astro_night`), and action code can ask for the next astro time with `astro("dawn", -50, fromMs?)`.

### 0.4.2 (2026-11-18)

Per-logic reload: saving a logic now restarts only the added, changed or removed logics; unchanged logics keep their `this`, memory output, machine state, `after` timers and task queues. State, memory and `$logic` references live in shared maps and equal timer schedules share one handle. Logic inputs gained `$value`/`$previous`/`$input`/`$source`, statement bodies, state collections and timer inputs. Configuration pages remember scroll, open row and active tab per browser tab. Template lists show descriptions (help as fallback) with the type as a tooltip; visual templates gained a Description field; Devices gained **From template** with the usual state picker.

### 0.4.0 (2026-11-16)

File-backed templates and plugins. User templates (device/tile and bundle) now live as one JSON file per template in the shared `ihome.meta` space (`templates/<kind>/<id>.json`) and user plugins as one folder each (`plugins/<id>/plugin.json` + `index.js`); the folders are the source of truth and the old state documents stay as a read-only backup. Runtime plugin flags (enabled, debug, timeout, settings) stay in the adapter config. The Plugins page edits a plugin's manifest and code in place, imports by writing the folder, and reloads, installs or removes a plugin without an adapter restart. Every file write is verified by reading it back and a failed write restores the previous file; a broken file is reported and never overwritten. Import and refresh are icon buttons in the Plugins header.

### 0.3.6 (2026-11-15)

Icon library v2 (Templates → Icons & Images): a keyword-tagged library of icons and images with on/off twin pairs, role and template defaults, one picker for every editor, an importer for MDI, broker objects and adapter folders (icon packs, iqontrol/images, meta spaces), local image uploads stored as files in the shared `ihome.meta` space with a library mirror, and copy-on-import so icons survive adapter updates.

### 0.3.5 (2026-11-14)

Device and tile templates: create a complete device from a template with role-based auto-fill, or create only a tile from a state; save any tile as a reusable template from the Slots line and apply a template to the current tile. The tile editor resumes at the last edited tile, lists select the next item after a delete, and badges gain rule colours/backgrounds plus an offline-since badge gated by `isOnline()`. Colour-temperature states now render as sliders.

### 0.3.4 (2026-11-13)

Cog menu instead of the configuration tab strip, plugin pages under Plugins (built-in Admin, iqontrol and custom links) embedded or in a new tab, frame-only embedded pages, fold-out User Interface/Server & Security forms, and the page name in the bar instead of a content title.

### 0.3.1 (2026-11-08)

Samsung TV remote: compact the Home/Zurück/Info buttons and move the connection status into the title.

### 0.3.0 (2026-11-08)

Plugins: a plugin API with `network.info`/`network.wake`, network device presence monitoring and the Samsung TV remote bundle. Device templates: JavaScript API templates (`readRequest`/`writeRequest`) with generated states and polling/write logic, user templates, the built-in meter template, and applying a template creates or updates the device in place. Logic: object output, async `fetchJson` tasks and editor refinements. UI: the apply dialog opens the generated device or logic, re-applying keeps one generated logic, a section title selects its section, Custom-device tiles take the first control's icon, and frame/HTML URLs work in dev, on the LAN and through ioBroker Pro (`{{origin}}`/`{{base}}`/`//path`).

## License

MIT
