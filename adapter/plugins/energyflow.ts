// Energy flow: a built-in plugin with no background work. It stores the grid
// and line configuration as plugin settings and answers one action, `view`,
// with a computed snapshot the contributed HTML tile polls every 2 s.

import type { PluginApi } from "../plugin-api";
import type { PluginFactory } from "../plugin-host";
import type { PluginContributions } from "../plugin-contributions";
import type { PluginSettingDef } from "../settings-schema";
import {
  buildEnergyView,
  energyStateIds,
  normalizeEnergySettings,
  type EnergySettings,
} from "./energyflow-view";

const ROW_OPTIONS = ["1", "2", "3"];
const COL_OPTIONS = ["1", "2", "3", "4", "5"];

export const ENERGYFLOW_SETTINGS_SCHEMA: PluginSettingDef[] = [
  {
    name: "cells",
    label: "Cells",
    type: "array",
    description:
      "Grid cells: 5 columns × 3 logical rows. Row 1 is the top cell row, row 2 the middle, row 3 the bottom; lines use the gaps between them.",
    slots: ["row", "col"],
    item: {
      fields: [
        {
          name: "row",
          label: "Row",
          type: "select",
          options: ROW_OPTIONS,
          default: "1",
          required: true,
          compact: true,
        },
        {
          name: "col",
          label: "Column",
          type: "select",
          options: COL_OPTIONS,
          default: "1",
          required: true,
          compact: true,
        },
        { name: "label", label: "Label", type: "string" },
        { name: "icon", label: "Icon", type: "icon" },
        { name: "bgColor", label: "Background", type: "color" },
        { name: "borderColor", label: "Border colour", type: "color" },
        {
          name: "borderWidth",
          label: "Border width",
          type: "select",
          options: ["0", "1", "2", "3", "4", "5"],
          default: "1",
          description: "0 = no border.",
        },
        { name: "state", label: "Main state", type: "state" },
        {
          name: "unit",
          label: "Main unit",
          type: "string",
          placeholder: "W, kW, %",
        },
        { name: "decimals", label: "Main decimals", type: "number", default: 1 },
        { name: "secondary", label: "Secondary state", type: "state" },
        { name: "secondaryUnit", label: "Secondary unit", type: "string" },
        {
          name: "secondaryDecimals",
          label: "Secondary decimals",
          type: "number",
          default: 0,
        },
        {
          name: "levelState",
          label: "Level state",
          type: "state",
          description: "Empty = the main state drives the level bar.",
        },
        {
          name: "levelMin",
          label: "Level min",
          type: "number",
          description: "Set both min and max to show the level bar.",
        },
        { name: "levelMax", label: "Level max", type: "number" },
        { name: "levelColor", label: "Level colour", type: "color" },
      ],
    },
  },
  {
    name: "lines",
    label: "Lines",
    type: "array",
    description:
      "Connections between defined cells. The flow state drives active state, direction and speed.",
    item: {
      fields: [
        {
          name: "from",
          label: "From cell",
          type: "select",
          required: true,
          optionsFrom: {
            array: "cells",
            fields: ["row", "col"],
            valueField: "id",
            labelField: "label",
            separator: "-",
          },
        },
        {
          name: "state",
          label: "Flow state",
          type: "state",
          required: true,
          description: "Defaults to the main state of the from cell.",
        },
        {
          name: "to",
          label: "To cell",
          type: "select",
          required: true,
          optionsFrom: {
            array: "cells",
            fields: ["row", "col"],
            valueField: "id",
            labelField: "label",
            separator: "-",
          },
        },
        {
          name: "threshold",
          label: "Threshold",
          type: "number",
          default: 0,
          description:
            "The line is active while the value is above this; with Bidirectional, while its absolute value is above this.",
        },
        {
          name: "bidirectional",
          label: "Bidirectional",
          type: "boolean",
          default: false,
          description: "Both directions: negative values reverse the flow.",
        },
        {
          name: "reverse",
          label: "Reverse (negate value)",
          type: "boolean",
          default: false,
          description:
            "Negates the value before the threshold and direction check; lets a unidirectional line use negative values.",
        },
        {
          name: "fullSpeedAt",
          label: "Full speed at",
          type: "number",
          default: 1000,
          description: "Absolute value at which the animation is fastest.",
        },
        { name: "color", label: "Line colour", type: "color" },
        {
          name: "dotColor",
          label: "Dots colour",
          type: "color",
          description: "Empty = the theme primary colour.",
        },
      ],
    },
  },
];

export const ENERGYFLOW_HELP = `A 5-column × 3-row energy flow grid drawn on a 5×5 visual grid: the three cell rows sit at visual rows 1, 3 and 5, and the animated lines route through rows 2 and 4. Values are read live from the configured ioBroker states — no extra adapter, daemon or feed logic is needed.

**Cells** — row 1–3 and column 1–5; label, icon, main state with unit/decimals, optional secondary state, optional level bar (min/max plus optional level state) and background/border colours.

**Lines** — pick the from and to cells (the grid points come from the selected cells) and a signed flow state. A line is active while \`value > threshold\`; with **Bidirectional**, \`abs(value) > threshold\` and a negative value reverses the direction. **Reverse** negates the value before the check, so a unidirectional line can also use negative values. The animation reaches fastest speed at \`fullSpeedAt\` (default 1000). **Line colour** draws the static line and **Dots colour** the moving dots; empty dots use the theme primary colour (line colour empty also uses primary).

**Tile** — in the layout editor press **Add tile** and pick **Energy flow** on the **Templates** tab (the tile slot is an HTML slot that polls the \`view\` action every 2 seconds).`;

export const ENERGYFLOW_USAGE = `**View action**

\`\`\`js
const view = await ihome.call("energyflow", { action: "view" });
// { key, cells: [...], lines: [...] }
\`\`\`

The tile calls this every 2 seconds. \`key\` changes only when the plugin settings change.`;

const ENERGYFLOW_TILE_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200">
<style>
  :root { --text-color: #dfe2ee; --text-muted: #908fa0; --surface-color: #1c2028; --border-color: #3d4250; --primary-color: #c0c1ff; --border-radius-lg: 8px; --font-family: system-ui, sans-serif; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { margin: 0; background: transparent; color: var(--text-color); font: 13px/1.3 var(--font-family); overflow: hidden; }
  #stage { position: relative; width: 100%; height: 100%; min-height: 0; }
  #grid { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(5, 1fr); grid-template-rows: 1fr .45fr 1fr .45fr 1fr; z-index: 1; }
  #lines { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; overflow: visible; pointer-events: none; }
  .cell { position: relative; display: flex; align-items: center; justify-content: center; margin: 3px; padding: 6px 4px; min-width: 0; overflow: hidden; border: 1px solid var(--border-color); border-radius: var(--border-radius-lg); background: var(--surface-color); }
  .cell .level { position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: var(--primary-color); opacity: .28; transition: height .4s ease; z-index: 0; }
  .cell .content { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; max-width: 100%; }
  .icon { display: flex; align-items: center; justify-content: center; font-size: 22px; line-height: 1; color: var(--primary-color); }
  .icon img { width: 22px; height: 22px; object-fit: contain; }
  .icon iframe { width: 22px; height: 22px; border: 0; background: transparent; }
  .icon.material-symbols-outlined { font-family: "Material Symbols Outlined"; font-weight: normal; font-style: normal; line-height: 1; letter-spacing: normal; text-transform: none; display: inline-block; white-space: nowrap; word-wrap: normal; direction: ltr; font-variation-settings: "FILL" 0, "wght" 400, "GRAD" 0, "opsz" 24; -webkit-font-feature-settings: "liga"; font-feature-settings: "liga"; }
  .label { font-size: 15px; font-weight: 600; color: var(--text-color); text-align: center; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .value { font-size: 15px; font-weight: 600; white-space: pre; }
  .secondary { font-size: 11px; color: var(--text-color); white-space: pre; }
  .unit { color: var(--text-muted); font-weight: 400; }
  .line-base { fill: none; stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; opacity: .55; }
  .line-flow { fill: none; stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: .5 14.5; animation: flow 1.5s linear infinite; }
  @keyframes flow { from { stroke-dashoffset: 0; } to { stroke-dashoffset: -30; } }
  #hint, #error { position: absolute; left: 50%; transform: translateX(-50%); margin: 0; text-align: center; font-size: 12px; padding: 0 12px; z-index: 2; pointer-events: none; }
  #hint { top: 50%; transform: translate(-50%, -50%); color: var(--text-muted); }
  #error { bottom: 4px; color: #e55353; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div id="stage">
  <svg id="lines" aria-hidden="true"></svg>
  <div id="grid"></div>
  <p id="hint" class="hidden"></p>
  <p id="error" class="hidden"></p>
</div>
<script>
(function () {
  var POLL_MS = 2000;
  var THEME_TOKENS = [
    "--text-color",
    "--text-muted",
    "--surface-color",
    "--surface-container-low",
    "--border-color",
    "--primary-color",
    "--secondary-color",
    "--success-color",
    "--warning-color",
    "--danger-color",
    "--info-color",
    "--border-radius-lg",
    "--font-family"
  ];
  var stage = document.getElementById("stage");
  var grid = document.getElementById("grid");
  var svg = document.getElementById("lines");
  var hint = document.getElementById("hint");
  var errorEl = document.getElementById("error");
  var cellsByKey = {};
  var linesByIndex = [];
  var lastView = null;
  var lastKey = "";
  var tickTimer = null;
  var busy = false;
  var failures = 0;
  var MAX_FAILURES = 3;

  function show(el, text) {
    if (!el) return;
    if (text !== undefined) el.textContent = text;
    el.classList.remove("hidden");
  }
  function hide(el) {
    if (el) el.classList.add("hidden");
  }

  function layoutLines() {
    if (!lastView) return;
    var W = stage.clientWidth;
    var H = stage.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    var fx = function (col) { return ((col - 0.5) / 5) * W; };
    var fy = function (row) { return (row === 1 ? 0.5 : row === 2 ? 1.95 : 3.4) / 3.9 * H; };
    var gfy = function (row) { return (row === 1 ? 1.225 : 2.675) / 3.9 * H; };
    for (var i = 0; i < linesByIndex.length; i++) {
      var rec = linesByIndex[i];
      var line = rec.line;
      if (!line || !line.active) continue;
      var x1 = fx(line.col1), y1 = fy(line.row1), x2 = fx(line.col2), y2 = fy(line.row2);
      var d;
      if (line.row1 === line.row2) {
        d = "M " + x1 + " " + y1 + " H " + x2;
      } else {
        var gy = gfy(Math.min(line.row1, line.row2));
        d = "M " + x1 + " " + y1 + " V " + gy + " H " + x2 + " V " + y2;
      }
      rec.base.setAttribute("d", d);
      rec.flow.setAttribute("d", d);
    }
  }

  function syncTheme() {
    try {
      var s = parent.getComputedStyle(parent.document.documentElement);
      var root = document.documentElement.style;
      for (var i = 0; i < THEME_TOKENS.length; i++) {
        var name = THEME_TOKENS[i];
        var value = s.getPropertyValue(name);
        if (value) root.setProperty(name, value.trim());
      }
    } catch (e) {}
    layoutLines();
  }
  syncTheme();
  try {
    new MutationObserver(syncTheme).observe(parent.document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
  } catch (e) {}

  function isImageIcon(value) {
    return /^(https?:|data:|\\/)/i.test(value) || value.indexOf("/") !== -1 || /\\.(png|jpe?g|gif|svg|webp|ico|bmp|avif)([?#].*)?$/i.test(value);
  }
  function iconHtmlDocument(markup) {
    var style = getComputedStyle(document.documentElement);
    var color = (style.getPropertyValue("--primary-color") || style.getPropertyValue("--text-color") || "#888").trim();
    var filled = markup.replace(/\\{\\{\\s*([^{}]+?)\\s*\\}\\}/g, function (match, key) {
      key = String(key).trim();
      if (key === "$color") return color;
      if (key === "$value") return "0";
      if (key === "$on") return "false";
      return "";
    });
    return '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;overflow:hidden;color:' + color + '}svg{display:block;width:100%;height:100%}</style></head><body data-on="false">' + filled + '</body></html>';
  }
  function htmlIconNode(markup) {
    var frame = document.createElement("iframe");
    frame.className = "icon-html";
    frame.setAttribute("sandbox", "");
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("tabindex", "-1");
    frame.setAttribute("title", "Icon");
    frame.srcdoc = iconHtmlDocument(markup);
    return frame;
  }
  function iconNode(value) {
    if (!value) return null;
    var text = String(value).trim();
    if (text.charAt(0) === "<") return htmlIconNode(text);
    if (text.indexOf("<") !== -1) return null;
    if (isImageIcon(text)) {
      var img = document.createElement("img");
      var src = text;
      if (!/^(https?:|data:|\\/)/i.test(text)) {
        src = (parent.location ? parent.location.origin : "") + "/" + text.replace(/^\\/+/, "");
      }
      img.src = src;
      img.alt = "";
      return img;
    }
    var span = document.createElement("span");
    span.className = "material-symbols-outlined";
    span.textContent = text;
    return span;
  }

  function cellKey(row, col) { return row + "-" + col; }

  function buildSkeleton(view) {
    grid.textContent = "";
    svg.textContent = "";
    cellsByKey = {};
    linesByIndex = [];
    for (var c = 0; c < view.cells.length; c++) {
      var cell = view.cells[c];
      var el = document.createElement("div");
      el.className = "cell";
      el.style.gridColumn = String(cell.col);
      el.style.gridRow = String(cell.row * 2 - 1);
      var level = document.createElement("div");
      level.className = "level hidden";
      var content = document.createElement("div");
      content.className = "content";
      var icon = document.createElement("div");
      icon.className = "icon hidden";
      var label = document.createElement("div");
      label.className = "label";
      var valueBox = document.createElement("div");
      valueBox.className = "value";
      var value = document.createElement("span");
      var valueUnit = document.createElement("span");
      valueUnit.className = "unit";
      valueBox.appendChild(value);
      valueBox.appendChild(valueUnit);
      var secondaryBox = document.createElement("div");
      secondaryBox.className = "secondary hidden";
      var secondary = document.createElement("span");
      var secondaryUnit = document.createElement("span");
      secondaryUnit.className = "unit";
      secondaryBox.appendChild(secondary);
      secondaryBox.appendChild(secondaryUnit);
      content.appendChild(icon);
      content.appendChild(label);
      content.appendChild(valueBox);
      content.appendChild(secondaryBox);
      el.appendChild(level);
      el.appendChild(content);
      grid.appendChild(el);
      cellsByKey[cellKey(cell.row, cell.col)] = {
        el: el, level: level, icon: icon, iconValue: null, label: label,
        valueBox: valueBox, value: value, valueUnit: valueUnit,
        secondaryBox: secondaryBox, secondary: secondary, secondaryUnit: secondaryUnit
      };
    }
    var NS = "http://www.w3.org/2000/svg";
    for (var l = 0; l < view.lines.length; l++) {
      var base = document.createElementNS(NS, "path");
      base.setAttribute("class", "line-base hidden");
      var flow = document.createElementNS(NS, "path");
      flow.setAttribute("class", "line-flow hidden");
      svg.appendChild(base);
      svg.appendChild(flow);
      linesByIndex.push({ line: view.lines[l], base: base, flow: flow });
    }
  }

  function applyView(view) {
    lastView = view;
    if (view.key !== lastKey) {
      lastKey = view.key;
      buildSkeleton(view);
    }
    for (var c = 0; c < view.cells.length; c++) {
      var cell = view.cells[c];
      var rec = cellsByKey[cellKey(cell.row, cell.col)];
      if (!rec) continue;
      rec.label.textContent = cell.label || "";
      rec.label.classList.toggle("hidden", !cell.label);
      rec.value.textContent = cell.value;
      rec.valueUnit.textContent = cell.unit || "";
      rec.valueBox.classList.toggle("hidden", !cell.hasState);
      rec.secondary.textContent = cell.secondary;
      rec.secondaryUnit.textContent = cell.secondaryUnit || "";
      rec.secondaryBox.classList.toggle("hidden", !cell.hasSecondary);
      if (rec.iconValue !== cell.icon) {
        rec.iconValue = cell.icon;
        rec.icon.textContent = "";
        var node = iconNode(cell.icon);
        if (node) rec.icon.appendChild(node);
        rec.icon.classList.toggle("hidden", !node);
      }
      rec.el.style.background = cell.bgColor || "";
      rec.el.style.borderColor = cell.borderColor || "";
      rec.el.style.borderWidth = cell.borderWidth > 0 ? cell.borderWidth + "px" : "0";
      if (cell.level === null || cell.level === undefined) {
        rec.level.classList.add("hidden");
      } else {
        rec.level.classList.remove("hidden");
        rec.level.style.height = Math.round(cell.level * 1000) / 10 + "%";
        rec.level.style.background = cell.levelColor || "";
      }
    }
    for (var l = 0; l < view.lines.length; l++) {
      var line = view.lines[l];
      var recL = linesByIndex[l];
      if (!recL) continue;
      recL.line = line;
      var on = !!line.active;
      recL.base.classList.toggle("hidden", !on);
      recL.flow.classList.toggle("hidden", !on);
      if (on) {
        var color = line.color || "var(--primary-color)";
        var dotColor = line.dotColor || "var(--primary-color)";
        recL.base.style.stroke = color;
        recL.flow.style.stroke = dotColor;
        recL.flow.style.animationDuration = line.speedMs + "ms";
      }
    }
    if (!view.cells || view.cells.length === 0) {
      show(hint, "Configure cells under Plugins → Energy flow.");
    } else {
      hide(hint);
    }
    layoutLines();
  }

  function poll() {
    if (busy) return;
    busy = true;
    Promise.resolve()
      .then(function () { return ihome.call("energyflow", { action: "view" }); })
      .then(function (view) {
        if (view && typeof view === "object") {
          failures = 0;
          applyView(view);
          hide(errorEl);
        }
      })
      .catch(function (err) {
        failures += 1;
        if (failures >= MAX_FAILURES) {
          show(errorEl, "Energy flow plugin not answering" + (err && err.message ? ": " + err.message : ""));
        }
      })
      .then(function () {
        busy = false;
        if (!document.hidden) tickTimer = setTimeout(poll, POLL_MS);
      });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
    } else if (!tickTimer && !busy) {
      poll();
    }
  });
  try {
    new ResizeObserver(layoutLines).observe(stage);
  } catch (e) {}
  window.addEventListener("resize", layoutLines);
  poll();
})();
</script>
</body>
</html>`;

export const ENERGYFLOW_CONTRIBUTIONS: PluginContributions = {
  tiles: [
    {
      id: "energyflow-grid",
      name: "Energy flow",
      description:
        "5×3 energy flow grid with animated lines driven by the plugin settings.",
      help: `Configure **Plugins → Energy flow**, then in the layout editor press **Add tile** and pick **Energy flow** on the **Templates** tab.

The HTML slot polls the \`energyflow\` plugin every 2 seconds and draws the cells and animated lines; no \`energiefluss\` adapter or feed logic is needed.`,
      type: "Custom",
      bindings: "none",
      size: { w: 11, h: 8 },
      features: [],
      slots: [{ kind: "html", options: { html: ENERGYFLOW_TILE_HTML } }],
    },
  ],
};

/** iHome state variables (name → broker state id) from the config document. */
async function variableMap(api: PluginApi): Promise<Record<string, string>> {
  const raw = await api.state
    .get(`${api.namespace}.config.variableList`)
    .catch(() => null);
  let doc: unknown = raw;
  if (typeof doc === "string") {
    try {
      doc = JSON.parse(doc);
    } catch {
      return {};
    }
  }
  const list =
    doc && typeof doc === "object" && Array.isArray((doc as { variables?: unknown }).variables)
      ? ((doc as { variables: unknown[] }).variables as Array<Record<string, unknown>>)
      : [];
  const map: Record<string, string> = {};
  for (const entry of list) {
    if (
      !entry ||
      typeof entry.name !== "string" ||
      typeof entry.stateId !== "string" ||
      entry.kind === "constant"
    ) {
      continue;
    }
    map[entry.name] = entry.stateId;
  }
  return map;
}

function resolveVariables(
  settings: EnergySettings,
  variables: Record<string, string>,
): EnergySettings {
  const resolve = (ref: string) => variables[ref] ?? ref;
  return {
    cells: settings.cells.map((cell) => ({
      ...cell,
      state: resolve(cell.state),
      secondary: resolve(cell.secondary),
      levelState: resolve(cell.levelState),
    })),
    lines: settings.lines.map((line) => ({
      ...line,
      state: resolve(line.state),
    })),
  };
}

export function createEnergyFlowPlugin(): PluginFactory {
  return (api: PluginApi) => ({
    // Settings and states are read per call, so saves hot-apply.
    reload: () => undefined,
    call: async (payload: unknown) => {
      const action =
        payload && typeof payload === "object"
          ? String((payload as { action?: unknown }).action ?? "")
          : "";
      if (action !== "view") {
        throw new Error(`Unknown action: ${action || "(none)"}`);
      }
      const configured = normalizeEnergySettings(api.settings);
      const settings = resolveVariables(configured, await variableMap(api));
      const ids = energyStateIds(settings);
      const entries = await Promise.all(
        ids.map(
          async (id) => [id, await api.state.getForeign(id)] as const,
        ),
      );
      return buildEnergyView(settings, Object.fromEntries(entries));
    },
  });
}
