import * as utils from "@iobroker/adapter-core";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import * as SunCalc from "suncalc";
import webpush from "web-push";
import {
  createEngine,
  type Engine,
  type EngineUpdate,
  type LogicReading,
  type StateChange,
} from "./logic/engine";
import { isRecord, logicDocumentValue } from "./logic/validate";
import { expandInputPatterns } from "./logic/pattern-ops";
import { toStatementBodies } from "./logic/function-bodies";
import type { CallableDefinition } from "./logic/function-library";
import { logicSubscriptions, subscriptionDiff } from "./logic/subscriptions";
import { parseDuration } from "./logic/duration";
import {
  derivedEntryProblemForObject,
  parseDerivedDocumentResult,
} from "./history-derived-common";
import {
  DerivedHistoryService,
  type RuntimeDerivedEntry,
} from "./history-derived";
import { compileDerivedFunction } from "./history-derived-runtime";
import { iconSlug, downloadIcon } from "./icon-download";
import {
  stateCommonDiff,
  stateObjectWithDiff,
  type StateSpec,
} from "./logic/state-common";
import { logicOutputSpec, numberStatesOf } from "./logic/state-specs";
import type { AstroEvent, LogicDocument } from "./logic/types";
import { createLogBuffer } from "./log-buffer";
import { NetworkPresenceService } from "./network-presence";
import { parseUserStates } from "./user-states";
import {
  overrideListId,
  parseOverrideDocument,
  type CustomOverride,
} from "./override-common";
import { syncOverrideObjects } from "./override-sync";
import {
  networkEndpoints,
  validNetworkDevices,
  validNetworkHost,
  type NetworkDevice,
} from "./logic/network-ops";
import { discoverMac } from "./network-mac";
import {
  commonProblem,
  newStateObject,
  settableCommonObject,
  stateIdProblem,
} from "./state-common";
import { customProblem, settableCustomObject } from "./state-custom";
import {
  executeVariableMigration,
  type VariableMigrationHost,
} from "./variable-migration";
import { isOptionTreeMember } from "./options-tree";
import { createPluginApi } from "./plugin-api";
import {
  applyPluginPatches,
  contributionsReply,
  parsePluginsCommand,
  pluginView as makePluginView,
  type PluginView,
  type PluginsCommand,
} from "./plugin-admin";
import {
  importStaged,
  mergePluginSettings,
  normalizeSettingsDoc,
  pluginSettingsChanged,
  pluginSettingsDoc,
  removeNativePlugin,
  removeStaged,
  stagedSettingsEntry,
  stageRemoval,
  upsertNativePlugin,
  type PluginSettingsDocument,
} from "./plugin-config";
import {
  parsePluginFile,
  pluginFile,
  type ImportedPlugin,
} from "./plugin-file";
import { createPluginHost, type PluginHost } from "./plugin-host";
import {
  listPluginFolders,
  mergePlugin,
  pluginManifestOf,
  readPluginFiles,
  type PluginFileHost,
  type PluginWriteHost,
} from "./plugin-files";
import {
  applyCollection,
  captureCollection,
  collectionPluginOf,
  mergeCapturedPlugin,
  removeCollection,
  type CollectionConflict,
  type CollectionHost,
} from "./plugin-collection";
import {
  BUILTIN_PLUGINS,
  DEFAULT_PLUGIN_TIMEOUT_MS,
  parsePluginMessage,
  pluginConfigWithBuiltins,
  pluginError,
  pluginReply,
  seedBuiltinPlugins,
  type AdapterPlugin,
  type PluginReply,
} from "./plugin-ops";
import { createEnergyFlowPlugin } from "./plugins/energyflow";
import { createHttpPlugins } from "./plugins/http-in";
import { createMcpPlugins } from "./plugins/mcp";
import { createExternalAccessPlugins } from "./plugins/external-access";
import { createHistoryPlugins } from "./plugins/history";
import { createNetworkPlugins } from "./plugins/network";
import { createTechnitiumPlugins } from "./plugins/technitium";
import {
  createTelegramPlugins,
  detectTelegramChat,
  sendTelegramTest,
} from "./plugins/telegram";
import {
  homeLocationFields,
  locationText,
  mapUrl,
  normalizeConnection,
  validDeviceId,
  validHome,
  validLocation,
  validPhoneName,
} from "./logic/phone-ops";
import {
  ensureVapidKeys,
  normalizePushPayload,
  pushOptions,
  pushStatePayload,
  removePushSubscription,
  sendPushes,
  upsertPushSubscription,
  validPushPayload,
  validPushSubscription,
  type PushPayload,
  type PushSubscriptionRecord,
} from "./push-ops";
import { uiMessage } from "./ui-message";
import {
  applyBackup,
  exportBackup,
  parseBackupMessage,
  previewBackup,
  type BackupHost,
} from "./backup";
import {
  PendingNativeConfig,
  replyAndFlushNative,
} from "./backup-native";
import { restorePluginRuntime } from "./backup-plugins";
import {
  collectPluginFunctions,
  pluginFunctionSignature,
} from "./plugin-functions";
import type { BackupPart } from "./backup-model";

// JSON documents the dashboard reads and writes. The adapter owns the objects;
// the SPA (served by the web adapter at /ihome/) edits the values. Everything
// lives in a subfolder so the instance root stays free for adapter logic.
// `settings` is the shared settings document (PIN and future UI/behaviour
// settings), not a dashboard document — the same folder keeps one owner.
const CONFIG_FOLDER = "config";
const DOCS = [
  "pageList",
  "iconPool",
  "functionList",
  "variableList",
  "settings",
  "logicList",
  "overrideList",
  "pluginPages",
  "pluginSettings",
  "historyList",
  "userList",
] as const;

/** How often the adapter logs that it is still alive. */
const HEARTBEAT_MS = 10 * 60 * 1000;

function backupTimestamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** `writeFileAsync` takes binary too; the plugin host type only says text. */
interface BinaryFileHost {
  writeFileAsync(adapter: string, path: string, data: Buffer): Promise<void>;
}

interface VariableInput {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  unit?: unknown;
  kind?: unknown;
  stateId?: unknown;
}

interface VariableDoc {
  variables?: VariableInput[];
}

interface VariableEntry {
  id: string;
  name: string;
  type: string;
  unit?: string;
}

interface StateEntry extends VariableEntry {
  stateId: string;
}

/**
 * The SPA seeds an empty page document when it cannot read one yet (e.g. the
 * dashboard was opened before this migration ran, or a browser still holds the
 * old bundle). Such a placeholder counts as empty here — otherwise the real
 * documents could never come across. A document with any tile is never touched.
 */
const FEATURE_TIMEOUT_MS = 2_000;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms / 1000}s`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function isPlaceholder(val: unknown): boolean {
  try {
    const doc = (typeof val === "string" ? JSON.parse(val) : val) as {
      seeded?: unknown;
      pages?: unknown;
    } | null;
    if (!doc || doc.seeded !== true || !Array.isArray(doc.pages)) return false;
    return !doc.pages.some((p: any) =>
      (p?.groups ?? []).some((g: any) => (g?.tiles ?? []).length),
    );
  } catch {
    return false;
  }
}

/**
 * A logic write as the target state's declared type. ioBroker coerces too, but
 * an explicit conversion keeps the engine's last-written value comparable.
 */
function coerceStateValue(value: unknown, type?: string): unknown {
  if (type === "number") {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  }
  if (type === "boolean") return Boolean(value);
  if (type === "string") return String(value);
  return value;
}

class IHome extends utils.Adapter {
  /**
   * The config's global state variables, materialised in memory when the
   * config loads — never broker objects, nothing to update:
   *   name -> { id, name, type, unit, stateId }  broker references
   * The SPA builds the same view from the same document (see
   * src/lib/config/variables.ts and src/lib/stores/variables.svelte.ts).
   */
  private variables: Record<string, StateEntry> = {};
  /** Phone fields whose friendly labels were already reconciled this run. */
  private phoneLabelsEnsured = new Set<string>();
  private engine?: Engine;
  /** External ids the current engine subscribes to (for unsubscribing). */
  private logicIds: string[] = [];
  /** Source ids the derived-history service needs. */
  private derivedIds: string[] = [];
  /** Union of logic and derived ids actually subscribed. */
  private watchedIds: string[] = [];
  /** Latest logic ids requested; committed when a subscription sync passes. */
  private desiredLogicIds: string[] = [];
  /** One reconciliation at a time; overlapping loads would diff stale sets. */
  private subscriptionSync: Promise<boolean> = Promise.resolve(true);
  /** Guards overlapping historyList reloads: only the newest may swap. */
  private derivedLoad = 0;
  private derivedHistory?: DerivedHistoryService;
  /** Last seen state per logic-referenced id; `read` never awaits. */
  private logicValues = new Map<string, StateChange>();
  /** `common.type` of a referenced state, for writes. */
  private stateTypes = new Map<string, string>();
  /** `common.write` of a referenced state; read-only targets accept only
   *  acknowledged (adapter) updates. */
  private stateWritable = new Map<string, boolean>();
  private warnedWrites = new Set<string>();
  /** Guards overlapping reloads: only the newest may swap the engine. */
  private logicLoad = 0;
  /** The system location for astro timers, read once. */
  private astroConfig?: { lat: number; lon: number };
  private heartbeat?: ReturnType<typeof setInterval>;
  private readonly startedAt = Date.now();
  /** The adapter's recent log lines, published as `info.log`. */
  private readonly logs = createLogBuffer();
  private logStateTimer?: ReturnType<typeof setTimeout>;
  /** Logic messages for live toasts, published as `info.messages`. */
  private readonly messages = createLogBuffer(20);
  private messageStateTimer?: ReturnType<typeof setTimeout>;
  /** Web Push subscriptions, mirrored in `info.pushSubscriptions`. */
  private pushSubscriptions: PushSubscriptionRecord[] = [];
  private pushPublicKey = "";
  private pushPrivateKey = "";
  /** The live readout per logic, published as `info.logic`. */
  private readonly logicInfo = new Map<string, LogicReading>();
  private logicStateTimer?: ReturnType<typeof setTimeout>;
  /** The LAN presence pollers configured under native.networkDevices. */
  private networkPresence?: NetworkPresenceService;
  /** The live list `api.network` reads; settings changes mutate it in place. */
  private networkDeviceList: NetworkDevice[] = [];
  /** The override list last mirrored onto state objects. */
  private overrideSnapshot: CustomOverride[] = [];
  private overrideListUpdatedAt = 0;
  private overrideSyncTail: Promise<void> = Promise.resolve();
  /** Set once startup finished; before that the settings echo must not start
   *  a second presence service. */
  private running = false;
  /** The admin-managed adapter-side plugins. */
  private pluginHost?: PluginHost;
  /** The plugin list as the adapter currently knows it. */
  private pluginConfig: AdapterPlugin[] = [];
  /** Why a file-backed plugin cannot be used, per id. */
  private readonly pluginProblems = new Map<string, string>();
  /** Kept local collection edits, shown as a warning until a restore. */
  private readonly collectionWarnings = new Map<string, string[]>();
  /** Page-managed plugin settings, staged imports and removals. */
  private pluginSettings: PluginSettingsDocument = {
    version: 1,
    settings: {},
    staged: [],
    removals: [],
  };
  /** The last settings document this adapter wrote, to ignore its own echo. */
  private pluginSettingsText = "";
  /** Serializes plugin management commands. */
  private pluginsTail: Promise<unknown> = Promise.resolve();
  /** Serializes backup export/preview/apply commands. */
  private backupTail: Promise<unknown> = Promise.resolve();
  /** Native config snapshot to persist after a successful backup apply reply. */
  private readonly pendingBackupNative = new PendingNativeConfig();

  public constructor(options: Partial<utils.AdapterOptions> = {}) {
    super({ ...options, name: "ihome" });
    this.on("ready", this.onReady.bind(this));
    this.on("unload", this.onUnload.bind(this));
    this.on("log", (entry: ioBroker.LogMessage) => this.onLog(entry));
    this.on("message", (obj) => {
      if (obj.command === "phone") void this.onPhoneMessage(obj);
      else if (obj.command === "iconCopy") void this.onIconCopyMessage(obj);
      else if (obj.command === "push") void this.onPushMessage(obj);
      else if (obj.command === "notify") void this.onNotifyMessage(obj);
      else if (obj.command === "logicTest") void this.onLogicTestMessage(obj);
      else if (obj.command === "functionTest")
        void this.onFunctionTestMessage(obj);
      else if (obj.command === "plugin") void this.onPluginMessage(obj);
      else if (obj.command === "plugins") void this.onPluginsMessage(obj);
      else if (obj.command === "states") void this.onStatesMessage(obj);
      else if (obj.command === "options") void this.onOptionsMessage(obj);
      else if (obj.command === "backup") void this.onBackupMessage(obj);
      else if (obj.command === "variableMigration")
        void this.onVariableMigrationMessage(obj);
    });
  }

  /**
   * Adapter lines from the controller. Logic lines are pushed where they are
   * produced (deps.log), so they are skipped here. A log transporter sees its
   * own lines with the `ihome.0 ` prefix and, on some versions, no `from`.
   */
  private onLog(entry: ioBroker.LogMessage): void {
    const message = String(entry.message ?? "");
    const own =
      entry.from === this.namespace ||
      entry.from === `system.adapter.${this.namespace}` ||
      message.startsWith(`${this.namespace} `);
    if (!own || message.includes("[logic ")) return;
    this.logs.push({
      ts: Number(entry.ts) || Date.now(),
      from: this.namespace,
      severity: String(entry.severity ?? "info"),
      message: message.replace(
        new RegExp(`^${this.namespace} (?:\\(\\d+\\) )?`),
        "",
      ),
    });
    this.scheduleLogState();
  }

  /**
   * Publish the ring as a state (debounced). `getState` works on every
   * transport; `sendTo` replies did not.
   */
  private scheduleLogState(): void {
    if (this.logStateTimer) return;
    this.logStateTimer = setTimeout(() => {
      this.logStateTimer = undefined;
      void this.setStateAsync("info.log", {
        val: JSON.stringify(this.logs.slice(0, 200)),
        ack: true,
      }).catch(() => {});
    }, 500);
  }

  /** Push a logic line to the log feed and the adapter log. */
  private pushLogicLog(
    level: "info" | "warn" | "error",
    logicId: string,
    message: string,
  ): void {
    const line = `[logic ${logicId}] ${message}`;
    this.logs.push({
      ts: Date.now(),
      from: this.namespace,
      severity: level,
      message: line,
    });
    this.scheduleLogState();
    if (level === "error") this.log.error(line);
    else if (level === "warn") this.log.warn(line);
    else this.log.info(line);
  }

  /** Publish a logic message for live toasts and log it. */
  private pushMessage(
    level: "info" | "warn" | "error",
    logicId: string,
    message: string,
    timeout?: number,
  ): void {
    this.pushLogicLog(level, logicId, message);
    this.messages.push({
      ts: Date.now(),
      from: logicId,
      severity: level,
      message,
      timeout,
    });
    this.scheduleMessageState();
  }

  /** Log a logic notification and send it to every subscribed phone. */
  private notifyLogic(
    level: "info" | "warn" | "error",
    logicId: string,
    title: string,
    body: string,
  ): void {
    const payload = normalizePushPayload({ title, body, level });
    this.pushLogicLog(level, logicId, payload.body || payload.title);
    void this.sendPush(payload).catch((error) => {
      this.log.warn(`push notify failed: ${String(error)}`);
    });
  }

  /** Publish the message ring as a state (debounced, like `info.log`). */
  private scheduleMessageState(): void {
    if (this.messageStateTimer) return;
    this.messageStateTimer = setTimeout(() => {
      this.messageStateTimer = undefined;
      void this.setStateAsync("info.messages", {
        val: JSON.stringify(this.messages.slice(0, 20)),
        ack: true,
      }).catch(() => {});
    }, 200);
  }

  /** Publish the live logic readout as a state (debounced, like `info.log`). */
  private scheduleLogicState(): void {
    if (this.logicStateTimer) return;
    this.logicStateTimer = setTimeout(() => {
      this.logicStateTimer = undefined;
      void this.setStateAsync("info.logic", {
        val: JSON.stringify({
          ts: Date.now(),
          logics: Object.fromEntries(this.logicInfo),
        }),
        ack: true,
      }).catch(() => {});
    }, 500);
  }

  /** Mirror the user config into `user.<name>.*` and the tracked-user list. */
  private async loadUsers(): Promise<void> {
    const state = await this.getStateAsync(`${CONFIG_FOLDER}.userList`);
    const plan = parseUserStates(state?.val, this.namespace);
    await this.setObjectNotExistsAsync("user", {
      type: "folder",
      common: { name: "iHome users" },
      native: {},
    });
    for (const user of plan.users) {
      const base = `user.${user.name}`;
      await this.setObjectNotExistsAsync(base, {
        type: "folder",
        common: { name: user.name },
        native: {},
      });
      const messageId = `${base}.message`;
      await this.setObjectNotExistsAsync(messageId, {
        type: "state",
        common: {
          name: `${user.name} message`,
          type: "string",
          role: "text",
          read: true,
          write: true,
        },
        native: {},
      });
      // Give a brand-new message state a value so logic inputs can warm and
      // subscribe to it without a "state does not exist" warning.
      const message = await this.getStateAsync(messageId);
      if (message?.val === undefined || message?.val === null) {
        await this.setStateAsync(messageId, { val: "", ack: true });
      }
      for (const [field, value, label] of [
        ["phone", user.phone, "Phone state base"],
        ["network", user.network, "Network state base"],
      ] as const) {
        const id = `${base}.${field}`;
        await this.setObjectNotExistsAsync(id, {
          type: "state",
          common: {
            name: `${user.name} ${label}`,
            type: "string",
            role: "text",
            read: true,
            write: false,
          },
          native: {},
        });
        const current = await this.getStateAsync(id);
        if (String(current?.val ?? "") !== value) {
          await this.setStateAsync(id, { val: value, ack: true });
        }
      }
    }
    await this.setObjectNotExistsAsync("userList", {
      type: "state",
      common: {
        name: "iHome tracked users",
        type: "string",
        role: "text.json",
        read: true,
        write: false,
      },
      native: {},
    });
    const listText = JSON.stringify(plan.tracked);
    const currentList = await this.getStateAsync("userList");
    if (String(currentList?.val ?? "") !== listText) {
      await this.setStateAsync("userList", { val: listText, ack: true });
    }
  }

  /**
   * Rebuild the in-memory variables from the config document. Called once the
   * config is loaded and again whenever the SPA edits the list.
   */
  private async loadVariables(): Promise<void> {
    this.log.debug(`Loading ${CONFIG_FOLDER}.variableList`);
    const st = await this.getStateAsync(`${CONFIG_FOLDER}.variableList`);
    let doc: unknown = st?.val;
    if (typeof doc === "string") {
      try {
        doc = JSON.parse(doc);
      } catch {
        this.log.debug(`${CONFIG_FOLDER}.variableList is not valid JSON`);
        doc = null;
      }
    }
    const list =
      doc &&
      typeof doc === "object" &&
      Array.isArray((doc as VariableDoc).variables)
        ? ((doc as VariableDoc).variables as VariableInput[])
        : [];
    const states: Record<string, StateEntry> = {};
    for (const v of list) {
      if (!v || typeof v.id !== "string") continue;
      if (v.kind === "constant" || typeof v.stateId !== "string") continue;
      const entry: VariableEntry = {
        id: v.id,
        name: String(v.name ?? v.id),
        type: String(v.type ?? "string"),
        unit: v.unit == null ? undefined : String(v.unit),
      };
      states[entry.name] = { ...entry, stateId: v.stateId };
    }
    this.variables = states;
    this.log.debug(
      `Variables loaded: ${Object.keys(states).length} state reference(s)`,
    );
  }

  /**
   * Create a missing owned state or update only the common keys that differ.
   * An equal object is left completely untouched (no ioBroker churn).
   */
  private async ensureOwnState(spec: StateSpec): Promise<void> {
    const existing = await this.getObjectAsync(spec.id);
    if (!existing) {
      await this.setObjectNotExistsAsync(spec.id, {
        type: "state",
        common: spec.common as unknown as ioBroker.StateCommon,
        native: {},
      });
      return;
    }
    const diff = stateCommonDiff(
      existing.common as Record<string, unknown>,
      spec.common,
    );
    if (diff) {
      await this.setObjectAsync(
        spec.id,
        stateObjectWithDiff(
          existing as unknown as Record<string, unknown>,
          diff,
        ) as unknown as ioBroker.Object,
      );
    }
  }

  /**
   * The logic states the adapter owns: `<namespace>.Logic.<logic id>`. Created
   * on demand and kept in step with the document; a state whose logic no longer
   * has a logic output is pruned. A command output is writable with role
   * level.switch (binary) or level.state; an object/mixed data output is
   * read-only — the logic writes it itself.
   */
  private async ensureLogicStates(doc: LogicDocument): Promise<void> {
    const own = doc.logics.filter((def) => def.output?.scope === "logic");
    if (own.length > 0) {
      try {
        await this.setObjectNotExistsAsync("Logic", {
          type: "folder",
          common: { name: "Logic" },
          native: {},
        });
      } catch (error) {
        this.log.warn(`logic: cannot ensure the Logic folder: ${error}`);
      }

      for (const def of own) {
        const spec = logicOutputSpec(def, this.namespace);
        if (!spec) continue;
        try {
          await this.ensureOwnState(spec);
        } catch (error) {
          this.log.warn(`logic: cannot ensure ${spec.id}: ${error}`);
        }
      }
    }

    // A logic that was deleted, renamed or switched away from an ihome state
    // leaves its old state behind; remove those, the folder is ours (D21).
    await this.pruneLogicStates(new Set(own.map((def) => `Logic.${def.id}`)));

    // A foreign number target gets the state labels too — only when it has none,
    // the owner's object is never overwritten.
    for (const def of doc.logics) {
      const output = def.output;
      if (output?.scope !== "state" || output.type !== "number") continue;
      const states = numberStatesOf(def);
      if (!states) continue;
      const id = output.ref.includes(".")
        ? output.ref
        : this.variables[output.ref]?.stateId;
      if (!id) continue;
      const isOwn = id.startsWith(`${this.namespace}.`);
      try {
        if (isOwn) {
          const obj = await this.getObjectAsync(id);
          if (
            !obj ||
            (obj.common?.states && Object.keys(obj.common.states).length > 0)
          )
            continue;
          await this.extendObjectAsync(id, { common: { states } });
        } else {
          const obj = await this.getForeignObjectAsync(id);
          if (
            !obj ||
            (obj.common?.states && Object.keys(obj.common.states).length > 0)
          )
            continue;
          await this.extendForeignObjectAsync(id, { common: { states } });
        }
      } catch (error) {
        this.log.warn(`logic: cannot publish states for ${id}: ${error}`);
      }
    }
  }

  /** Remove direct state children of the Logic folder that no logic owns. */
  private async pruneLogicStates(keep: Set<string>): Promise<void> {
    let rows: { id: string; value?: { type?: string } }[] = [];
    try {
      const list = await this.getObjectListAsync({
        startkey: "Logic.",
        endkey: "Logic.\u9999",
      });
      rows = (list.rows ?? []).map((row) => ({
        id: row.id,
        value: row.value as { type?: string },
      }));
    } catch (error) {
      this.log.warn(`logic: cannot list the Logic folder: ${error}`);
      return;
    }
    for (const row of rows) {
      if (keep.has(row.id)) continue;
      if (row.id.split(".").length !== 2) continue; // direct children only
      if (row.value?.type !== "state") continue;
      try {
        await this.delStateAsync(row.id).catch(() => undefined);
        await this.delObjectAsync(row.id);
        this.log.info(
          `logic: removed orphan state ${this.namespace}.${row.id}`,
        );
      } catch (error) {
        this.log.warn(
          `logic: cannot remove ${this.namespace}.${row.id}: ${error}`,
        );
      }
    }
  }

  /** Read the system latitude/longitude once; astro timers need both. */
  private async ensureAstroConfig(): Promise<void> {
    if (this.astroConfig) return;
    try {
      const config = await this.getForeignObjectAsync("system.config");
      const lat = Number(config?.common?.latitude);
      const lon = Number(config?.common?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        this.astroConfig = { lat, lon };
      } else {
        this.log.warn(
          "logic: system.config has no latitude/longitude — astro timers are skipped",
        );
      }
    } catch (error) {
      this.log.warn(`logic: cannot read system.config for astro: ${error}`);
    }
  }

  /** The next occurrence of an astro time (local) after `from`, plus offset. */
  private nextAstro(
    event: AstroEvent,
    offset: number,
    from: number,
  ): number | undefined {
    if (!this.astroConfig) return undefined;
    const { lat, lon } = this.astroConfig;
    const day = new Date(from);
    for (let attempt = 0; attempt < 2; attempt++) {
      const times = SunCalc.getTimes(day, lat, lon);
      const at = times[event] as Date | undefined;
      if (at && Number.isFinite(at.getTime())) {
        const target = at.getTime() + offset * 60_000;
        if (target > from) return target;
      }
      day.setDate(day.getDate() + 1);
    }
    return undefined;
  }

  /** Sun altitude/azimuth in degrees at `at`, from the system location. */
  private sunPosition(
    at: number,
  ): { altitude: number; azimuth: number } | undefined {
    if (!this.astroConfig) return undefined;
    const { lat, lon } = this.astroConfig;
    const position = SunCalc.getPosition(new Date(at), lat, lon);
    return { altitude: position.altitude, azimuth: position.azimuth };
  }

  /**
   * The logic engine (spec 2026-10-31). Reads its document, subscribes exactly
   * the refs it names, then swaps engines so a reload never leaves a gap with
   * the old timers still armed. An unreadable or newer document leaves the
   * running engine untouched.
   */
  /** The states a `*`/`?` input pattern names, for one engine build. */
  private async logicPatternStates(pattern: string): Promise<string[]> {
    try {
      const objects = await this.getForeignObjectsAsync(pattern, "state");
      return Object.keys(objects ?? {});
    } catch (error) {
      this.log.warn(`cannot expand logic pattern ${pattern}: ${String(error)}`);
      return [];
    }
  }

  /** Read the callable subset of the SPA function library and enabled plugins. */
  private async loadFunctions(): Promise<CallableDefinition[]> {
    const target = `${CONFIG_FOLDER}.functionList`;
    const out: CallableDefinition[] = [];
    try {
      let doc: unknown = (await this.getStateAsync(target))?.val;
      if (typeof doc === "string") {
        try {
          doc = JSON.parse(doc);
        } catch {
          doc = null;
        }
      }
      if (isRecord(doc) && Array.isArray(doc.functions)) {
        for (const entry of doc.functions) {
          if (!isRecord(entry) || entry.callable !== true) continue;
          const id = typeof entry.id === "string" ? entry.id : "";
          const name = typeof entry.name === "string" ? entry.name : "";
          const code = typeof entry.code === "string" ? entry.code : "";
          if (!id || !name || !code.trim()) continue;
          const params = Array.isArray(entry.params)
            ? entry.params.filter(
                (param): param is string => typeof param === "string",
              )
            : [];
          const optional = Array.isArray(entry.optional)
            ? entry.optional.filter(
                (param): param is string => typeof param === "string",
              )
            : [];
          const defaults = isRecord(entry.defaults)
            ? Object.fromEntries(
                Object.entries(entry.defaults).filter(
                  (pair): pair is [string, string] =>
                    typeof pair[1] === "string",
                ),
              )
            : {};
          out.push({
            id,
            name,
            mode: entry.mode === "statements" ? "statements" : "expression",
            code,
            callable: true,
            params,
            ...(optional.length ? { optional } : {}),
            ...(Object.keys(defaults).length ? { defaults } : {}),
          });
        }
      }
    } catch (error) {
      this.log.warn(`cannot read ${target}: ${String(error)}`);
    }
    out.push(
      ...collectPluginFunctions(
        this.pluginConfig,
        out.map((entry) => entry.name),
        (message) => this.log.warn(message),
      ),
    );
    return out;
  }

  private async loadLogics(): Promise<void> {
    const loadId = ++this.logicLoad;
    const target = `${CONFIG_FOLDER}.logicList`;
    let doc: LogicDocument | null = { version: 3, logics: [] };
    try {
      doc = logicDocumentValue((await this.getStateAsync(target))?.val);
      if (!doc) {
        this.log.warn(
          `${target} is unreadable or newer than this adapter — keeping the running logic engine`,
        );
        return;
      }
    } catch (error) {
      this.log.warn(`cannot read ${target}: ${error}`);
      return;
    }
    if (loadId !== this.logicLoad) return; // a newer reload won
    if (!doc) return;
    doc = toStatementBodies(doc);

    await this.ensureAstroConfig();
    await this.ensureLogicStates(doc);
    // `*`/`?` input refs are expanded once per build; the stored document
    // keeps the pattern, so the next build sees newly added states.
    const expanded = await expandInputPatterns(doc, (pattern) =>
      this.logicPatternStates(pattern),
    );
    for (const pattern of expanded.unmatched) {
      this.log.warn(`logic input pattern “${pattern}” matches no state`);
    }

    const functions = await this.loadFunctions();
    const resolveVariable = (name: string) => {
      const variable = this.variables[name];
      return variable ? { stateId: variable.stateId } : undefined;
    };
    const ids = logicSubscriptions(
      expanded.doc,
      resolveVariable,
      this.namespace,
    );

    // Anything a removed/disabled logic or a deleted variable no longer names
    // is unsubscribed here, so the broker stops sending it and nothing keeps
    // running for it. The union with derived-history sources means one feature
    // never removes a state the other still needs.
    // Subscribe before warming: a change between the two is then delivered
    // instead of being lost and leaving the engine on a stale value.
    if (!(await this.syncWatchedSubscriptions(ids))) return;
    if (loadId !== this.logicLoad) return;

    await this.warmLogicCache(ids);
    if (loadId !== this.logicLoad) return;

    const missing = ids.filter((id) => !this.logicValues.has(id));
    for (const id of missing) {
      this.log.warn(
        `logic: ${id} does not exist — the logic cannot react to it`,
      );
    }

    const deps = {
      read: (id: string) => this.logicValues.get(id)?.val,
      readState: (id: string) => this.logicValues.get(id),
      write: (id: string, value: unknown, ack: boolean, ts?: number) =>
        this.writeLogicState(id, value, ack, ts),
      log: (level: "info" | "warn", logicId: string, message: string) =>
        this.pushLogicLog(level, logicId, message),
      message: (
        level: "info" | "warn" | "error",
        logicId: string,
        message: string,
        timeout?: number,
      ) => this.pushMessage(level, logicId, message, timeout),
      notify: (
        level: "info" | "warn" | "error",
        logicId: string,
        title: string,
        body: string,
      ) => this.notifyLogic(level, logicId, title, body),
      now: () => Date.now(),
      setTimeout: (fn: () => void, ms: number) =>
        setTimeout(fn, ms) as unknown as number,
      clearTimeout: (handle: number) =>
        clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
      report: (logicId: string, reading: LogicReading) => {
        this.logicInfo.set(logicId, reading);
        this.scheduleLogicState();
      },
      resolveVariable,
      callPlugin: (id: string, payload: unknown) =>
        this.callPlugin(id, payload),
      nextAstro: (event: AstroEvent, offset: number, from: number) =>
        this.nextAstro(event, offset, from),
      sunPosition: (at: number) => this.sunPosition(at),
    };

    try {
      let update: EngineUpdate | undefined;
      let started = false;
      if (!this.engine) {
        const next = createEngine(expanded.doc, deps, {
          ownFrom: this.namespace,
          functions,
          variables: Object.keys(this.variables),
        });
        this.logicInfo.clear();
        try {
          next.start();
        } catch (error) {
          next.stop();
          throw error;
        }
        this.engine = next;
        started = true;
      } else {
        update = this.engine.update(expanded.doc);
        // Changed logics report their fresh reading during update; only the
        // removed entries are stale.
        for (const id of update.removed) {
          this.logicInfo.delete(id);
        }
      }
      this.scheduleLogicState();

      const active = expanded.doc.logics.filter(
        (logic) => logic.enabled !== false,
      ).length;
      const summary = `${expanded.doc.logics.length} logic(s) (${active} active), ${ids.length} subscribed state(s)`;
      if (started) {
        this.log.info(`Logic engine started: ${summary}`);
      } else {
        const changed = update?.changed ?? [];
        for (const id of changed) {
          this.log.info(`Logic “${id}” restarted`);
        }
        // The summary is kept for everything that is not a specific restart:
        // additions/removals and the log-only/no-op document updates.
        if (
          changed.length === 0 ||
          (update?.added.length ?? 0) > 0 ||
          (update?.removed.length ?? 0) > 0
        ) {
          this.log.info(`Logic engine: ${summary}`);
        }
      }
    } catch (error) {
      this.log.warn(
        `logic engine update failed — keeping the running one: ${error}`,
      );
      return;
    }
  }

  /**
   * Subscribe to the union of logic and derived sources, never less. Calls are
   * serialized; a derived reload without an argument reuses the latest logic
   * set instead of committing a stale one.
   */
  private syncWatchedSubscriptions(logicIds?: string[]): Promise<boolean> {
    if (logicIds) this.desiredLogicIds = logicIds;
    const run = async () => {
      try {
        return await this.applyWatchedSubscriptions();
      } catch (error) {
        this.log.warn(
          `state subscriptions — keeping the running set: ${String(error)}`,
        );
        return false;
      }
    };
    const next = this.subscriptionSync.then(run, run);
    this.subscriptionSync = next.catch(() => false);
    return next;
  }

  private async applyWatchedSubscriptions(): Promise<boolean> {
    const next = [...new Set([...this.desiredLogicIds, ...this.derivedIds])];
    const diff = subscriptionDiff(this.watchedIds, next, this.namespace);
    try {
      if (diff.own.add.length) await this.subscribeStatesAsync(diff.own.add);
      if (diff.foreign.add.length) {
        await this.subscribeForeignStatesAsync(diff.foreign.add);
      }
      if (diff.own.remove.length) {
        await this.unsubscribeStatesAsync(diff.own.remove);
      }
      if (diff.foreign.remove.length) {
        await this.unsubscribeForeignStatesAsync(diff.foreign.remove);
      }
    } catch (error) {
      this.log.warn(
        `state subscriptions — keeping the running set: ${String(error)}`,
      );
      return false;
    }
    this.watchedIds = next;
    this.logicIds = [...this.desiredLogicIds];
    return true;
  }

  /** Read a source state, own or foreign, without failing the whole load. */
  private async readDerivedState(id: string): Promise<{
    val: unknown;
    ts?: number;
    ack?: boolean;
    from?: string;
  } | null> {
    try {
      const state = id.startsWith(`${this.namespace}.`)
        ? await this.getStateAsync(id)
        : await this.getForeignStateAsync(id);
      return state ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Load `${instance}.config.historyList`, validate each state/adapter pair,
   * compile its function and hand the surviving entries to the service.
   */
  private async loadDerivedHistory(): Promise<void> {
    const loadId = ++this.derivedLoad;
    let state: { val?: unknown } | null | undefined;
    try {
      state = await this.getStateAsync(`${CONFIG_FOLDER}.historyList`);
    } catch (error) {
      this.log.warn(
        `cannot read ${CONFIG_FOLDER}.historyList; keeping derived history: ${String(error)}`,
      );
      return;
    }
    if (loadId !== this.derivedLoad) return;
    const text = state?.val;
    const parsed = parseDerivedDocumentResult(text);
    if (!parsed) {
      if (loadId !== this.derivedLoad) return;
      this.derivedHistory?.stop();
      const previous = this.derivedIds;
      this.derivedIds = [];
      if (!(await this.syncWatchedSubscriptions())) {
        if (loadId === this.derivedLoad) this.derivedIds = previous;
      }
      if (loadId !== this.derivedLoad) return;
      if (text != null && String(text).trim() !== "") {
        this.log.warn("historyList is invalid; derived history stopped");
      }
      return;
    }
    for (const problem of parsed.problems) {
      this.log.warn(`derived history ${problem}`);
    }
    const doc = parsed.document;

    const probes = new Map<string, Promise<boolean>>();
    const supportsStoreState = (adapter: string): Promise<boolean> => {
      let probe = probes.get(adapter);
      if (!probe) {
        probe = (async () => {
          let reply: unknown = null;
          try {
            reply = await withTimeout(
              this.sendToAsync(adapter, "features", {}),
              FEATURE_TIMEOUT_MS,
              `features from ${adapter}`,
            );
          } catch {
            // Unknown (down or slow) keeps the entry active; writes retry.
            return true;
          }
          if (!reply || typeof reply !== "object") return true;
          const outer = reply as Record<string, unknown>;
          const nested =
            outer.result &&
            typeof outer.result === "object" &&
            !Array.isArray(outer.result)
              ? (outer.result as Record<string, unknown>)
              : outer;
          const supported = nested.supportedFeatures;
          return !Array.isArray(supported) || supported.includes("storeState");
        })();
        probes.set(adapter, probe);
      }
      return probe;
    };

    const entries: RuntimeDerivedEntry[] = [];
    for (const entry of doc.entries) {
      const object = await this.getForeignObjectAsync(entry.id).catch(
        () => null,
      );
      if (loadId !== this.derivedLoad) return;
      const problem = derivedEntryProblemForObject(object, entry.adapter);
      if (problem) {
        this.log.warn(`derived ${entry.id}/${entry.adapter}: ${problem}`);
        continue;
      }
      if (!(await supportsStoreState(entry.adapter))) {
        this.log.warn(
          `derived ${entry.id}/${entry.adapter}: storeState is not supported`,
        );
        continue;
      }
      if (loadId !== this.derivedLoad) return;
      const intervalMs = parseDuration(entry.interval);
      const startDelayMs = parseDuration(entry.startDelay);
      const relogMs = parseDuration(entry.relogInterval);
      if (
        intervalMs === null ||
        intervalMs <= 0 ||
        startDelayMs === null ||
        startDelayMs < 0 ||
        relogMs === null ||
        relogMs < 0
      ) {
        continue;
      }
      let run;
      try {
        run = compileDerivedFunction(entry.function.code);
      } catch (error) {
        this.log.warn(
          `derived ${entry.id}/${entry.adapter}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        continue;
      }
      entries.push({
        id: entry.id,
        adapter: entry.adapter,
        intervalMs,
        startDelayMs,
        changesOnly: entry.changesOnly,
        relogMs,
        run,
      });
    }
    if (loadId !== this.derivedLoad) return;

    this.derivedHistory ??= new DerivedHistoryService({
      namespace: this.namespace,
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle),
      sendTo: (adapter, command, payload) =>
        this.sendToAsync(adapter, command, payload),
      entryProblem: async (entry) => {
        const object = await this.getForeignObjectAsync(entry.id).catch(
          () => undefined,
        );
        // Unknown/unreadable keeps writing; only a read config may stop it.
        if (object === undefined) return null;
        return derivedEntryProblemForObject(object, entry.adapter);
      },
      log: this.log,
    });

    const previousIds = this.derivedIds;
    this.derivedIds = [...new Set(entries.map((entry) => entry.id))];
    if (!(await this.syncWatchedSubscriptions())) {
      if (loadId === this.derivedLoad) this.derivedIds = previousIds;
      return;
    }
    if (loadId !== this.derivedLoad) return;

    // Subscribe before loading, then feed the warm value through the service:
    // a change during the read is delivered to the service instead of lost,
    // and an older value self-seeds `previous`.
    this.derivedHistory.load(entries);
    const sources = new Map<
      string,
      { val: unknown; ts?: number; ack?: boolean; from?: string } | null
    >();
    for (const entry of entries) {
      if (sources.has(entry.id)) continue;
      sources.set(entry.id, await this.readDerivedState(entry.id));
      if (loadId !== this.derivedLoad) return;
    }
    for (const entry of entries) {
      const source = sources.get(entry.id);
      if (source) this.derivedHistory.onStateChange(entry.id, source);
    }
    this.log.info(
      `Derived history: ${entries.length} active entr${entries.length === 1 ? "y" : "ies"}`,
    );
  }

  /** Fill the engine's read cache before it starts; reads then never await. */
  private async warmLogicCache(ids: string[]): Promise<void> {
    const isOwn = (id: string) => id.startsWith(`${this.namespace}.`);
    await Promise.all(
      ids.map(async (id) => {
        try {
          const state = isOwn(id)
            ? await this.getStateAsync(id)
            : await this.getForeignStateAsync(id);
          if (state) {
            this.logicValues.set(id, {
              id,
              val: state.val,
              ack: state.ack,
              from: state.from,
              ts: state.ts,
              changed: false,
            });
          }
        } catch (error) {
          this.log.debug(`logic: cannot read ${id}: ${error}`);
        }
        try {
          const object = isOwn(id)
            ? await this.getObjectAsync(id)
            : await this.getForeignObjectAsync(id);
          const common = (object?.common ?? undefined) as
            { type?: string; write?: boolean } | undefined;
          if (common?.type) this.stateTypes.set(id, common.type);
          if (common) this.stateWritable.set(id, common.write !== false);
        } catch {
          // a state without an object keeps its value type
        }
      }),
    );
  }

  private writeLogicState(
    id: string,
    value: unknown,
    ack: boolean,
    ts?: number,
  ): void {
    if (this.stateWritable.get(id) === false && ack !== true) {
      if (!this.warnedWrites.has(id)) {
        this.warnedWrites.add(id);
        this.log.warn(
          `logic: refusing to write ${id} — the state is read-only (ack: false)`,
        );
      }
      return;
    }
    const state = {
      val: coerceStateValue(value, this.stateTypes.get(id)) as never,
      ack,
      // Short, stable origin for other adapters/scripts and the engine's
      // self-attribution (the SPA and the JS adapter both see it).
      from: this.namespace,
      ...(ts !== undefined ? { ts } : {}),
    };
    const fail = (error: unknown) =>
      this.log.warn(`logic: cannot write ${id}: ${error}`);
    if (id.startsWith(`${this.namespace}.`)) {
      this.setStateAsync(id, state).catch(fail);
    } else {
      this.setForeignStateAsync(id, state).catch(fail);
    }
  }

  /** Create the phone folder, home point and one device's state objects. */
  private async ensurePhoneStates(
    deviceId: string,
    name: string,
  ): Promise<void> {
    await this.setObjectNotExistsAsync("phone", {
      type: "folder",
      common: { name: "Phone presence" },
      native: {},
    });
    await this.setObjectNotExistsAsync(`phone.${deviceId}`, {
      type: "folder",
      common: { name },
      native: {},
    });
    const states: Array<{
      field: string;
      name: string;
      type: "string" | "boolean" | "number";
      role: string;
      unit?: string;
      /** Friendly labels for a boolean state in the tiles detail/tile. */
      labels?: Record<string, string>;
    }> = [
      { field: "name", name: "Name", type: "string", role: "text" },
      { field: "enabled", name: "Enabled", type: "boolean", role: "switch" },
      {
        field: "atHome",
        name: "At home",
        type: "boolean",
        role: "indicator.state",
        labels: { true: "At home", false: "Away" },
      },
      {
        field: "homeSource",
        name: "Home source",
        type: "string",
        role: "text",
      },
      {
        field: "location",
        name: "Location",
        type: "string",
        role: "text.json",
      },
      {
        field: "locationText",
        name: "Location text",
        type: "string",
        role: "text",
      },
      { field: "mapUrl", name: "Map link", type: "string", role: "text" },
      {
        field: "distance",
        name: "Distance from home",
        type: "number",
        role: "value",
        unit: "m",
      },
      {
        field: "online",
        name: "Online",
        type: "boolean",
        role: "indicator.state",
        labels: { true: "Online", false: "Offline" },
      },
      { field: "connection", name: "Connection", type: "string", role: "text" },
      {
        field: "local",
        name: "Local network",
        type: "boolean",
        role: "indicator.state",
        labels: { true: "Local", false: "Cloud" },
      },
      {
        field: "permission",
        name: "Location permission",
        type: "string",
        role: "text",
      },
      {
        field: "lastSeen",
        name: "Last seen",
        type: "number",
        role: "value.time",
      },
      {
        field: "updatedAt",
        name: "Updated",
        type: "number",
        role: "value.time",
      },
    ];
    for (const state of states) {
      const id = `phone.${deviceId}.${state.field}`;
      await this.setObjectNotExistsAsync(id, {
        type: "state",
        common: {
          name: state.name,
          type: state.type,
          role: state.role as never,
          read: true,
          write: false,
          ...(state.unit ? { unit: state.unit } : {}),
          ...(state.labels ? { states: state.labels } : {}),
        },
        native: {},
      });
      // Existing phone folders predate the friendly boolean labels: add them
      // once per device/field and remember the check for this run.
      if (state.labels && !this.phoneLabelsEnsured.has(id)) {
        const obj = await this.getObjectAsync(id);
        if (obj && !obj.common?.states) {
          await this.extendObjectAsync(id, {
            common: { states: state.labels },
          });
        }
        this.phoneLabelsEnsured.add(id);
      }
    }
  }

  private async removePhoneDevice(deviceId: string): Promise<void> {
    const fields = [
      "name",
      "enabled",
      "atHome",
      "homeSource",
      "location",
      "locationText",
      "mapUrl",
      "distance",
      "online",
      "connection",
      "local",
      "permission",
      "lastSeen",
      "updatedAt",
    ];
    for (const field of fields) {
      try {
        await this.delObjectAsync(`phone.${deviceId}.${field}`);
      } catch {
        // already gone
      }
    }
    try {
      await this.delObjectAsync(`phone.${deviceId}`);
    } catch {
      // already gone
    }
    const before = this.pushSubscriptions.length;
    this.pushSubscriptions = removePushSubscription(
      this.pushSubscriptions,
      deviceId,
    );
    if (this.pushSubscriptions.length !== before) {
      await this.writePushSubscriptions();
    }
  }

  /** Write the phone fields the SPA sent; validation rejects bad values. */
  private async writePhoneUpdate(
    deviceId: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    const prefix = `phone.${deviceId}.`;
    const write = (field: string, val: unknown): Promise<unknown> =>
      this.setStateAsync(`${prefix}${field}`, {
        val: val as ioBroker.StateValue,
        ack: true,
      });

    const name =
      data.name === undefined ? undefined : validPhoneName(data.name);
    if (data.name !== undefined) {
      if (!name) throw new Error("invalid phone name");
      await write("name", name);
      // The object tree label must follow a rename; the folder exists already.
      await this.extendObjectAsync(`phone.${deviceId}`, {
        common: { name },
      });
    }
    if (data.enabled !== undefined) {
      if (typeof data.enabled !== "boolean") throw new Error("invalid enabled");
      await write("enabled", data.enabled);
    }
    if (data.atHome !== undefined) {
      if (data.atHome !== null && typeof data.atHome !== "boolean") {
        throw new Error("invalid atHome");
      }
      await write("atHome", data.atHome);
    }
    if (data.homeSource !== undefined) {
      if (
        typeof data.homeSource !== "string" ||
        !["local", "geofence", "none"].includes(data.homeSource)
      ) {
        throw new Error("invalid homeSource");
      }
      await write("homeSource", data.homeSource);
    }

    const atHome = data.atHome === true;
    if (atHome) {
      const homeState = await this.getStateAsync("phone.home");
      let rawHome: unknown = homeState?.val;
      if (typeof rawHome === "string") {
        try {
          rawHome = JSON.parse(rawHome);
        } catch {
          rawHome = null;
        }
      }
      const fields = homeLocationFields(validHome(rawHome), Date.now());
      await write("location", fields.location);
      await write("locationText", fields.locationText);
      await write("mapUrl", fields.mapUrl);
    } else if (data.location !== undefined) {
      if (data.location === null) {
        await write("location", "");
        await write("locationText", "Unknown");
        await write("mapUrl", "");
      } else {
        const location = validLocation(data.location);
        if (!location) throw new Error("invalid location");
        await write("location", JSON.stringify(location));
        await write("locationText", locationText(location, false));
        await write("mapUrl", mapUrl(location));
      }
    }
    if (!atHome && data.locationText !== undefined) {
      if (
        typeof data.locationText !== "string" ||
        data.locationText.length > 200
      ) {
        throw new Error("invalid locationText");
      }
      await write("locationText", data.locationText);
    }
    if (!atHome && data.mapUrl !== undefined) {
      if (typeof data.mapUrl !== "string" || data.mapUrl.length > 500) {
        throw new Error("invalid mapUrl");
      }
      await write("mapUrl", data.mapUrl);
    }
    if (data.distance !== undefined) {
      if (
        data.distance !== null &&
        (typeof data.distance !== "number" ||
          !Number.isFinite(data.distance) ||
          data.distance < 0)
      ) {
        throw new Error("invalid distance");
      }
      await write("distance", data.distance);
    }
    if (data.online !== undefined) {
      if (typeof data.online !== "boolean") throw new Error("invalid online");
      await write("online", data.online);
    }
    if (data.connection !== undefined) {
      if (typeof data.connection !== "string")
        throw new Error("invalid connection");
      await write("connection", normalizeConnection({ type: data.connection }));
    }
    if (data.local !== undefined) {
      if (typeof data.local !== "boolean") throw new Error("invalid local");
      await write("local", data.local);
    }
    if (data.permission !== undefined) {
      if (
        typeof data.permission !== "string" ||
        !["granted", "denied", "prompt", "unsupported"].includes(
          data.permission,
        )
      ) {
        throw new Error("invalid permission");
      }
      await write("permission", data.permission);
    }
    const now = Date.now();
    await write(
      "lastSeen",
      typeof data.lastSeen === "number" && Number.isFinite(data.lastSeen)
        ? data.lastSeen
        : now,
    );
    await write("updatedAt", now);
  }

  /** Resolve a plugin call. */
  private callPlugin(id: string, payload: unknown): Promise<PluginReply> {
    const host = this.pluginHost;
    if (!host) return Promise.resolve(pluginError("plugins are not available"));
    return host.call(id, payload);
  }

  private async onPluginMessage(obj: ioBroker.Message): Promise<void> {
    if (obj.command !== "plugin") return;
    const reply = (result: PluginReply): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    const parsed = parsePluginMessage(obj.message);
    if (!parsed.ok) return reply(pluginError(parsed.error));
    if (!this.pluginHost)
      return reply(pluginError("plugins are not available"));
    reply(await this.callPlugin(parsed.message.id, parsed.message.payload));
  }

  private async onOptionsMessage(obj: ioBroker.Message): Promise<void> {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    try {
      if (!isRecord(obj.message) || obj.message.action !== "delete") {
        reply({ ok: false, error: "unknown options action" });
        return;
      }
      const id =
        typeof obj.message.id === "string" ? obj.message.id.trim() : "";
      if (!id) {
        reply({ ok: false, error: "option id required" });
        return;
      }
      if (
        !(await isOptionTreeMember(id, (candidate) =>
          this.getForeignObjectAsync(candidate),
        ))
      ) {
        reply({ ok: false, error: "Not part of the shared options tree." });
        return;
      }
      const existing = await this.getForeignObjectAsync(id);
      if (existing) await this.delForeignObjectAsync(id);
      reply({ ok: true, id });
    } catch (error) {
      this.log.warn(`options delete: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  private async onStatesMessage(obj: ioBroker.Message): Promise<void> {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    try {
      if (
        !isRecord(obj.message) ||
        (obj.message.action !== "custom.write" &&
          obj.message.action !== "common.write" &&
          obj.message.action !== "create" &&
          obj.message.action !== "delete")
      ) {
        reply({ ok: false, error: "unknown states action" });
        return;
      }
      const action = obj.message.action;
      const id =
        typeof obj.message.id === "string" ? obj.message.id.trim() : "";
      if (!id) {
        reply({ ok: false, error: "state id required" });
        return;
      }
      if (action === "delete") {
        const problem = stateIdProblem(id);
        if (problem) {
          reply({ ok: false, error: problem });
          return;
        }
        const existing = await this.getForeignObjectAsync(id);
        if (existing && existing.type !== "state") {
          reply({ ok: false, error: `not a state: ${id}` });
          return;
        }
        if (existing) await this.delForeignObjectAsync(id);
        try {
          await this.delForeignStateAsync(id);
        } catch {
          // already gone
        }
        reply({ ok: true, id });
        return;
      }
      if (action === "create") {
        const problem = stateIdProblem(id) ?? commonProblem(obj.message.common);
        if (problem) {
          reply({ ok: false, error: problem });
          return;
        }
        const common = obj.message.common as Record<string, unknown>;
        if (typeof common.name !== "string" || !common.name.trim()) {
          reply({ ok: false, error: "The state name must not be empty." });
          return;
        }
        if (typeof common.type !== "string" || !common.type) {
          reply({ ok: false, error: "Choose a state type." });
          return;
        }
        if (await this.getForeignObjectAsync(id)) {
          reply({ ok: false, error: `The state already exists: ${id}` });
          return;
        }
        const created = newStateObject(id, common);
        await this.setForeignObjectAsync(
          id,
          created as ioBroker.SettableObject,
        );
        reply({ ok: true, id, common: created.common });
        return;
      }
      const object = (await this.getForeignObjectAsync(id)) as Record<
        string,
        unknown
      > | null;
      if (!object || object.type !== "state") {
        reply({ ok: false, error: `not a state: ${id}` });
        return;
      }
      if (action === "custom.write") {
        const problem = customProblem(obj.message.custom);
        if (problem) {
          reply({ ok: false, error: problem });
          return;
        }
        const custom = obj.message.custom as Record<string, unknown>;
        await this.setForeignObjectAsync(
          id,
          settableCustomObject(object, custom) as ioBroker.SettableObject,
        );
        reply({ ok: true, custom });
        return;
      }
      const problem = commonProblem(obj.message.common);
      if (problem) {
        reply({ ok: false, error: problem });
        return;
      }
      const patch = obj.message.common as Record<string, unknown>;
      const next = settableCommonObject(object, patch);
      await this.setForeignObjectAsync(id, next as ioBroker.SettableObject);
      reply({ ok: true, common: next.common });
    } catch (error) {
      this.log.warn(`state write: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  private pluginSettingsStateId(): string {
    return `${this.namespace}.${CONFIG_FOLDER}.pluginSettings`;
  }

  private async readPluginSettings(): Promise<PluginSettingsDocument | null> {
    const state = await this.getStateAsync(this.pluginSettingsStateId());
    return normalizeSettingsDoc(state?.val);
  }

  private async savePluginSettings(): Promise<void> {
    const text = JSON.stringify(this.pluginSettings);
    this.pluginSettingsText = text;
    await this.setStateAsync(this.pluginSettingsStateId(), {
      val: text,
      ack: true,
    });
  }

  private async applyPluginSettings(
    doc: PluginSettingsDocument,
    text = JSON.stringify(doc),
  ): Promise<void> {
    const previous = this.pluginConfig;
    const previousFunctions = pluginFunctionSignature(previous);
    const next = mergePluginSettings(previous, doc);
    const host = this.pluginHost;
    for (const plugin of next) {
      const old = previous.find((entry) => entry.id === plugin.id);
      if (!old) continue;
      if (old.enabled !== plugin.enabled) await host?.setEnabled(plugin);
      if (pluginSettingsChanged(old.settings, plugin.settings)) {
        await host?.updateSettings(plugin.id, plugin.settings ?? {});
      }
      if (old.timeoutMs !== plugin.timeoutMs || old.debug !== plugin.debug) {
        host?.updateMeta(plugin.id, {
          timeoutMs: plugin.timeoutMs,
          debug: plugin.debug,
        });
      }
    }
    for (const id of doc.removals) {
      const old = previous.find((entry) => entry.id === id);
      if (old?.enabled) await host?.setEnabled({ ...old, enabled: false });
    }
    this.pluginConfig = next;
    this.pluginSettings = doc;
    this.pluginSettingsText = text;
    if (this.running) {
      await this.reloadNetworkDevices();
      if (pluginFunctionSignature(next) !== previousFunctions) {
        await this.loadLogics();
      }
    }
  }

  private pluginViewOf(plugin: AdapterPlugin): PluginView {
    const host = this.pluginHost;
    const restartRequired =
      this.pluginSettings.staged.some((entry) => entry.id === plugin.id) ||
      this.pluginSettings.removals.includes(plugin.id) ||
      !host ||
      !host.canHotEnable(plugin.id, plugin.code) ||
      host.needsSettingsRestart(plugin.id);
    const status = restartRequired
      ? "restart-required"
      : (host?.status(plugin.id) ?? "disabled");
    return makePluginView(plugin, {
      status,
      hotSettings: host?.hasReload(plugin.id) ?? false,
      restartRequired,
      staged: this.pluginSettings.staged.some(
        (entry) => entry.id === plugin.id,
      ),
      removalPending: this.pluginSettings.removals.includes(plugin.id),
    });
  }

  /** File-backed user plugins override what the config still carries. */
  private async mergePluginFiles(
    list: AdapterPlugin[],
    settingsDoc: PluginSettingsDocument = this.pluginSettings,
  ): Promise<AdapterPlugin[]> {
    const ids = await listPluginFolders(
      this as unknown as PluginFileHost,
      (message) => this.log.warn(message),
    );
    if (!ids.length) return list;
    const next = [...list];
    for (const id of ids) {
      if (BUILTIN_PLUGINS.some((builtin) => builtin.id === id)) {
        this.log.warn(`plugin ${id}: built-in ids cannot come from files`);
        continue;
      }
      const read = await readPluginFiles(this as unknown as PluginFileHost, id);
      if ("problem" in read) {
        this.pluginProblems.set(id, read.problem);
        this.log.warn(`plugin ${id}: ${read.problem}`);
        continue;
      }
      this.pluginProblems.delete(id);
      const runtime = next.find((entry) => entry.id === id);
      const saved = settingsDoc.settings[id];
      const merged = mergePlugin(read.files, {
        enabled: runtime?.enabled ?? saved?.enabled,
        debug: runtime?.debug ?? saved?.debug,
        timeoutMs: runtime?.timeoutMs ?? saved?.timeoutMs,
        secured: runtime?.secured ?? saved?.secured,
        settings: runtime?.settings ?? saved?.settings,
      });
      const index = next.findIndex((entry) => entry.id === id);
      if (index >= 0) next[index] = merged;
      else next.push(merged);
    }
    for (const plugin of next) {
      if (
        !plugin.builtin &&
        !plugin.code?.trim() &&
        !plugin.contributions &&
        !plugin.collection &&
        !this.pluginProblems.has(plugin.id)
      ) {
        this.pluginProblems.set(
          plugin.id,
          "No code or contributions found; the plugin folder is missing or unreadable.",
        );
      }
    }
    return next;
  }

  private collectionHost(): CollectionHost {
    return {
      // Collection items may live in any adapter's namespace, so this is the
      // foreign-object path, not the adapter-local one.
      getObject: async (id) =>
        ((await this.getForeignObjectAsync(id)) ?? undefined) as unknown as
          Record<string, unknown> | undefined,
      setObject: async (id, object) => {
        await this.setForeignObjectAsync(id, object as ioBroker.SettableObject);
      },
      deleteObject: (id) => this.delForeignObjectAsync(id),
      readLogicDocument: async () =>
        logicDocumentValue(
          (await this.getStateAsync(`${CONFIG_FOLDER}.logicList`))?.val,
        ),
      writeLogicDocument: async (doc) => {
        await this.setStateAsync(`${CONFIG_FOLDER}.logicList`, {
          val: JSON.stringify(doc),
          ack: true,
        });
      },
      resolveVariable: (name) => this.variables[name]?.stateId,
      log: (level, message) => this.log[level](message),
    };
  }

  /** Keep the plugin view in step with a collection report: blocking conflicts
   *  are problems; kept local edits are warnings until a restore. */
  private rememberCollectionReport(
    id: string,
    result: {
      applied: boolean;
      conflicts: CollectionConflict[];
      modified: CollectionConflict[];
    },
    restored = false,
  ): void {
    if (!result.applied) {
      const ids = result.conflicts.map((item) => item.id).join(", ");
      this.pluginProblems.set(id, `collection conflicts: ${ids}`);
    } else if (this.pluginProblems.get(id)?.startsWith("collection")) {
      this.pluginProblems.delete(id);
    }
    if (!restored && result.modified.length > 0) {
      const ids = result.modified.map((item) => item.id).join(", ");
      this.collectionWarnings.set(id, [
        `locally modified: ${ids} — restore the plugin's items to reset.`,
      ]);
    } else {
      this.collectionWarnings.delete(id);
    }
  }

  /** Create/update every collection at start and follow the plugin's enabled flag. */
  private async syncCollections(): Promise<boolean> {
    const host = this.collectionHost();
    let changed = false;
    for (const entry of this.pluginConfig) {
      const plugin = collectionPluginOf(entry);
      if (!plugin) continue;
      try {
        const result = await applyCollection(host, plugin, {
          enabled: entry.enabled,
          mode: "reconcile",
        });
        changed = changed || result.changed;
        this.rememberCollectionReport(entry.id, result);
        if (!result.applied) {
          this.log.warn(
            `plugin ${entry.id}: collection conflicts: ${result.conflicts
              .map((item) => item.id)
              .join(", ")}`,
          );
        } else if (result.modified.length > 0) {
          this.log.info(
            `plugin ${entry.id}: locally modified: ${result.modified
              .map((item) => item.id)
              .join(", ")}`,
          );
        }
      } catch (error) {
        this.pluginProblems.set(entry.id, `collection: ${String(error)}`);
        this.log.warn(`plugin ${entry.id}: ${String(error)}`);
      }
    }
    return changed;
  }

  /** Endpoints from the network.info settings; undefined keeps the native list. */
  private networkDevicesFromSettings(): NetworkDevice[] | undefined {
    const plugin = this.pluginConfig.find(
      (entry) => entry.id === "network.info",
    );
    return networkEndpoints(plugin?.settings);
  }

  /** Existing native devices move into the plugin settings once, so the form
   *  shows them instead of an empty list. */
  private async adoptNativeNetworkDevices(
    fallback: NetworkDevice[],
  ): Promise<void> {
    if (fallback.length === 0) return;
    const plugin = this.pluginConfig.find(
      (entry) => entry.id === "network.info",
    );
    if (!plugin || networkEndpoints(plugin.settings) !== undefined) return;
    plugin.settings = { ...(plugin.settings ?? {}), endpoints: fallback };
    this.pluginSettings = {
      ...pluginSettingsDoc(this.pluginConfig, this.pluginSettings.settings),
      staged: this.pluginSettings.staged,
      removals: this.pluginSettings.removals,
    };
    await this.savePluginSettings();
  }

  /** Mirror the current override list onto state objects, serialized. */
  private async applyOverrideList(value: unknown): Promise<void> {
    const doc = parseOverrideDocument(value);
    if (!doc || doc.updatedAt < this.overrideListUpdatedAt) return;
    const run = async () => {
      const result = await syncOverrideObjects(
        {
          getObject: async (id) =>
            (await this.getForeignObjectAsync(id)) as Record<
              string,
              unknown
            > | null,
          setObject: (id, object) =>
            this.setForeignObjectAsync(id, object as ioBroker.SettableObject),
        },
        doc.overrides,
        this.overrideSnapshot,
        {
          updatedAt: doc.updatedAt,
          resolveStateId: (id) => this.variables[id]?.stateId,
        },
      );
      this.overrideSnapshot = doc.overrides;
      this.overrideListUpdatedAt = doc.updatedAt;
      if (result.updated || result.removed || result.failed) {
        this.log.debug(
          `overrides: ${result.updated} state(s) updated, ${result.removed} cleaned, ${result.failed} failed`,
        );
      }
    };
    this.overrideSyncTail = this.overrideSyncTail.then(run, run);
    await this.overrideSyncTail;
  }

  /** Apply the plugin's endpoint list without an adapter restart. */
  private async reloadNetworkDevices(): Promise<void> {
    const devices = this.networkDevicesFromSettings();
    if (devices === undefined) return;
    const next = JSON.stringify(devices);
    if (next === JSON.stringify(this.networkDeviceList)) return;
    this.networkDeviceList.splice(0, this.networkDeviceList.length, ...devices);
    await this.networkPresence?.stop();
    this.networkPresence = undefined;
    if (devices.length > 0) {
      this.networkPresence = new NetworkPresenceService(this, [...devices]);
      await this.networkPresence.start();
    }
  }

  private pluginViews(): PluginView[] {
    const activeIds = new Set(this.pluginConfig.map((plugin) => plugin.id));
    const views = this.pluginConfig.map((plugin) => {
      const view = this.pluginViewOf(plugin);
      const problem = this.pluginProblems.get(plugin.id);
      const warnings = this.collectionWarnings.get(plugin.id);
      const withWarnings = warnings?.length
        ? { ...view, warnings: [...(view.warnings ?? []), ...warnings] }
        : view;
      return problem ? { ...withWarnings, problem } : withWarnings;
    });
    for (const imported of this.pluginSettings.staged) {
      if (activeIds.has(imported.id)) continue;
      views.push(
        makePluginView(
          {
            id: imported.id,
            name: imported.name,
            ...(imported.api !== undefined ? { api: imported.api } : {}),
            ...(imported.version ? { version: imported.version } : {}),
            enabled: false,
            builtin: false,
            timeoutMs: imported.timeoutMs ?? DEFAULT_PLUGIN_TIMEOUT_MS,
            debug: false,
            ...(imported.help ? { help: imported.help } : {}),
            ...(imported.usage ? { usage: imported.usage } : {}),
            ...(imported.settings ? { settings: imported.settings } : {}),
            ...(imported.settingsSchema
              ? { settingsSchema: imported.settingsSchema }
              : {}),
            ...(imported.settingsTabs
              ? { settingsTabs: imported.settingsTabs }
              : {}),
            ...(imported.contributions
              ? { contributions: imported.contributions }
              : {}),
            ...(imported.collection ? { collection: imported.collection } : {}),
            ...(imported.code ? { code: imported.code } : {}),
          },
          {
            status: "restart-required",
            hotSettings: false,
            restartRequired: true,
            staged: true,
          },
        ),
      );
    }
    return views;
  }

  private createPluginHostInstance(): PluginHost {
    return createPluginHost(
      this.pluginConfig,
      (plugin, runtime) =>
        createPluginApi(plugin.id, {
          namespace: this.namespace,
          config: this.config as Record<string, unknown>,
          networkDevices: this.networkDeviceList,
          getState: (id) => this.getStateAsync(id),
          setState: (id, value, ack) =>
            this.setStateAsync(id, {
              val: value as ioBroker.StateValue,
              ack,
            }),
          getForeignState: (id) => this.getForeignStateAsync(id),
          setForeignState: (id, value, ack) =>
            this.setForeignStateAsync(id, {
              val: value as ioBroker.StateValue,
              ack,
            }),
          getObject: async (id) =>
            (await this.getObjectAsync(id)) as unknown as Record<
              string,
              unknown
            > | null,
          getForeignObject: async (id) =>
            (await this.getForeignObjectAsync(id)) as unknown as Record<
              string,
              unknown
            > | null,
          listForeignObjects: async (pattern) => {
            // getForeignObjects defaults to type "state"; options groups are channels.
            const [states, channels] = await Promise.all([
              this.getForeignObjectsAsync(pattern, "state"),
              this.getForeignObjectsAsync(pattern, "channel"),
            ]);
            return {
              ...states,
              ...channels,
            } as unknown as Record<
              string,
              Record<string, unknown> | null | undefined
            >;
          },
          listFiles: async (adapter, path) =>
            ((await this.readDirAsync(adapter, path)) ?? []) as {
              file: string;
              isDir?: boolean;
            }[],
          readFileText: async (adapter, path) => {
            const raw = await this.readFileAsync(adapter, path).catch(() => null);
            const value =
              raw != null && typeof raw === "object" && "file" in raw
                ? (raw as { file?: unknown }).file
                : raw;
            if (typeof value === "string") return value;
            if (Buffer.isBuffer(value)) return value.toString("utf8");
            return null;
          },
          setObject: async (id, object) =>
            this.setObjectAsync(id, object as ioBroker.SettableObject),
          setForeignObject: async (id, object) =>
            this.setForeignObjectAsync(id, object as ioBroker.SettableObject),
          sendTo: (instance, command, payload) =>
            this.sendToAsync(instance, command, payload),
          settings: () => runtime.settings,
          debug: () => runtime.debug,
          log: {
            debug: (message) => this.log.debug(message),
            info: (message) => this.log.info(message),
            warn: (message) => this.log.warn(message),
            error: (message) => this.log.error(message),
          },
        }),
      {
        ...createHistoryPlugins(),
        ...createNetworkPlugins(),
        ...createHttpPlugins(),
        ...createMcpPlugins(this.version ?? ""),
        ...createExternalAccessPlugins(),
        ...createTechnitiumPlugins(),
        ...createTelegramPlugins(),
        energyflow: createEnergyFlowPlugin(),
      },
      (level, message) => this.log[level](message),
    );
  }

  private async onBackupMessage(obj: ioBroker.Message): Promise<void> {
    if (obj.command !== "backup") return;
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    const run = this.backupTail.then(
      () => this.handleBackupMessage(obj.message),
      () => this.handleBackupMessage(obj.message),
    );
    this.backupTail = run.then(
      () => undefined,
      () => undefined,
    );
    try {
      const result = await run;
      replyAndFlushNative({
        result,
        pending: this.pendingBackupNative,
        reply: () => reply(result),
        write: (next) => this.updateConfig(next),
        onError: (error) =>
          this.log.warn(`backup native config: ${String(error)}`),
      });
    } catch (error) {
      this.pendingBackupNative.take();
      this.log.warn(`backup: ${String(error)}`);
      reply({ ok: false, error: String(error), applied: [] });
    }
  }

  private async handleBackupMessage(message: unknown): Promise<unknown> {
    const parsed = parseBackupMessage(message);
    if ("problem" in parsed) {
      return { ok: false, error: parsed.problem, applied: [] };
    }
    const command = parsed.message;
    const host = this.backupHost();
    if (command.action === "export") {
      const backup = await exportBackup(host);
      const fileName = `ihome-backup-${this.namespace}-${backupTimestamp(new Date())}.json`;
      this.log.info(
        `backup export: ${Object.keys(backup.parts).length} parts`,
      );
      return { ok: true, backup, fileName };
    }
    if (command.action === "preview") {
      return previewBackup(host, command.backup, command.parts);
    }
    const result = await applyBackup(host, command.backup, command.parts);
    if (!result.ok) return result;
    try {
      await this.reloadAfterBackup(result.applied);
    } catch (error) {
      this.log.warn(`backup reload: ${String(error)}`);
      return { ok: false, error: String(error), applied: result.applied };
    }
    this.log.info(`backup apply: ${result.applied.join(", ")}`);
    return result;
  }

  private async reloadAfterBackup(applied: BackupPart[]): Promise<void> {
    const selected = new Set(applied);
    if (
      selected.has("variables") ||
      selected.has("logic") ||
      selected.has("functions") ||
      selected.has("states")
    ) {
      await this.loadVariables();
      await this.loadLogics();
    }
    if (selected.has("states")) {
      await this.loadDerivedHistory().catch((error) =>
        this.log.warn(`derived history: ${String(error)}`),
      );
    }
    if (selected.has("ui")) {
      const overrideState = await this.getForeignStateAsync(
        overrideListId(this.namespace),
      );
      await this.applyOverrideList(overrideState?.val).catch((error) =>
        this.log.warn(`overrides: ${String(error)}`),
      );
    }
    if (selected.has("plugins")) {
      await this.reloadPluginsAfterRestore();
    }
    if (selected.has("server")) {
      this.pushSubscriptions = await this.loadPushSubscriptions();
    }
  }

  private async reloadPluginsAfterRestore(): Promise<void> {
    const doc: PluginSettingsDocument = (await this.readPluginSettings()) ?? {
      version: 1,
      settings: {},
      staged: [],
      removals: [],
    };
    const rawPlugins = (this.config as { plugins?: unknown }).plugins;
    const seeded = seedBuiltinPlugins(
      pluginConfigWithBuiltins(rawPlugins),
      undefined,
      (message) => this.log.warn(message),
    );
    await restorePluginRuntime({
      seeded,
      restored: doc,
      mergeFiles: async (plugins, settings) => {
        this.pluginProblems.clear();
        return await this.mergePluginFiles(plugins, settings);
      },
      commit: async (plugins, settings) => {
        this.pluginConfig = plugins;
        this.pluginSettings = settings;
        this.pluginSettingsText = JSON.stringify(settings);
        await this.savePluginSettings();
      },
      syncCollections: () => this.syncCollections(),
      reloadNetworkDevices: () => this.reloadNetworkDevices(),
      loadLogics: () => this.loadLogics(),
      stopHost: async () => {
        const old = this.pluginHost;
        this.pluginHost = undefined;
        if (!old) return;
        try {
          await old.stop();
        } catch (error) {
          this.log.warn(`plugins did not stop cleanly: ${String(error)}`);
        }
      },
      startHost: async () => {
        this.pluginHost = this.createPluginHostInstance();
        await this.pluginHost.start();
      },
    });
  }

  private async listMetaFiles(root: string): Promise<string[]> {
    const walk = async (dir: string, top: boolean): Promise<string[]> => {
      let rows: { file?: string; isDir?: boolean }[] | undefined;
      try {
        rows = (await this.readDirAsync(
          "ihome.meta",
          dir,
        )) as unknown as { file?: string; isDir?: boolean }[];
      } catch (error) {
        if (top) return [];
        throw error;
      }
      if (!Array.isArray(rows)) {
        if (top) return [];
        throw new Error(`not a folder: ihome.meta/${dir}`);
      }
      const out: string[] = [];
      for (const row of rows) {
        const name = typeof row?.file === "string" ? row.file : "";
        if (!name) continue;
        const path = dir ? `${dir}/${name}` : name;
        if (row.isDir === true) out.push(...(await walk(path, false)));
        else out.push(path);
      }
      return out;
    };
    return walk(root.replace(/^\/+|\/+$/g, ""), true);
  }

  private async readMetaFile(path: string): Promise<string | Uint8Array> {
    const raw = await this.readFileAsync("ihome.meta", path);
    const value =
      raw != null && typeof raw === "object" && "file" in raw
        ? (raw as { file: unknown }).file
        : raw;
    if (typeof value === "string") return value;
    if (Buffer.isBuffer(value)) return new Uint8Array(value);
    if (value instanceof Uint8Array) return value;
    throw new Error(`cannot read ihome.meta/${path}`);
  }

  private backupHost(): BackupHost {
    const adapter = this;
    return {
      get namespace() {
        return adapter.namespace;
      },
      get adapterVersion() {
        return adapter.version ?? "";
      },
      async listObjects(pattern) {
        const objects = await adapter.getForeignObjectsAsync(pattern);
        return (objects ?? {}) as unknown as Record<
          string,
          Record<string, unknown>
        >;
      },
      async getObject(id) {
        const object = await adapter.getForeignObjectAsync(id);
        return (object ?? null) as Record<string, unknown> | null;
      },
      async objectExists(id) {
        return !!(await adapter.getForeignObjectAsync(id));
      },
      async getState(id) {
        const state = await adapter.getForeignStateAsync(id);
        return state ? { val: state.val, ack: state.ack === true } : null;
      },
      async setObject(id, object) {
        await adapter.setForeignObjectAsync(id, {
          _id: id,
          type: object.type,
          common: object.common,
          native: object.native,
        } as ioBroker.SettableObject);
      },
      async deleteObject(id) {
        await adapter.delForeignObjectAsync(id);
      },
      async setState(id, state) {
        if (id === adapter.pluginSettingsStateId()) {
          adapter.pluginSettingsText =
            typeof state.val === "string"
              ? state.val
              : String(state.val ?? "");
        }
        await adapter.setForeignStateAsync(id, {
          val: state.val as ioBroker.StateValue,
          ack: state.ack,
        });
      },
      async deleteState(id) {
        try {
          await adapter.delForeignStateAsync(id);
        } catch {
          // already gone
        }
      },
      async ensureStateObject(id, name) {
        if (await adapter.getForeignObjectAsync(id)) return;
        await adapter.setForeignObjectAsync(id, {
          _id: id,
          type: "state",
          common: {
            name,
            type: "string",
            role: "text.json",
            read: true,
            write: true,
          },
          native: {},
        } as ioBroker.SettableObject);
      },
      getNative() {
        return structuredClone(adapter.config as Record<string, unknown>);
      },
      async setNative(next) {
        adapter.config = next as ioBroker.AdapterConfig;
        adapter.pendingBackupNative.set(next);
      },
      async listFiles(root) {
        return adapter.listMetaFiles(root);
      },
      readFile(path) {
        return adapter.readMetaFile(path);
      },
      async writeFile(path, data) {
        await adapter.writeFileAsync(
          "ihome.meta",
          path,
          typeof data === "string" ? data : Buffer.from(data),
        );
      },
      async deleteFile(path) {
        await adapter.delFileAsync("ihome.meta", path);
      },
    };
  }

  private async onPluginsMessage(obj: ioBroker.Message): Promise<void> {
    if (obj.command !== "plugins") return;
    const reply = (result: PluginReply): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    const parsed = parsePluginsCommand(obj.message);
    if ("problem" in parsed) return reply(pluginError(parsed.problem));
    const run = this.pluginsTail.then(
      () => this.handlePlugins(parsed.command),
      () => this.handlePlugins(parsed.command),
    );
    this.pluginsTail = run.then(
      () => undefined,
      () => undefined,
    );
    try {
      reply(await run);
    } catch (error) {
      reply(pluginError(error));
    }
  }

  private async handlePlugins(command: PluginsCommand): Promise<PluginReply> {
    const host = this.pluginHost;
    if (!host) return pluginError("plugins are not available");

    if (command.action === "list") {
      return pluginReply({ plugins: this.pluginViews() });
    }

    if (command.action === "contributions") {
      return pluginReply(
        contributionsReply(
          this.pluginConfig,
          this.pluginProblems,
          this.namespace,
        ),
      );
    }

    if (command.action === "lookupMac") {
      const target = validNetworkHost(command.host);
      if (!target) return pluginError("invalid host");
      return pluginReply({ mac: (await discoverMac(target)) ?? null });
    }

    if (command.action === "lookupTelegramChat") {
      try {
        return pluginReply(await detectTelegramChat(command.token));
      } catch (error) {
        return pluginError(error);
      }
    }

    if (command.action === "testTelegramChat") {
      try {
        return pluginReply(
          await sendTelegramTest(command.token, command.chatId),
        );
      } catch (error) {
        return pluginError(error);
      }
    }

    if (command.action === "save") {
      const activeIds = new Set(this.pluginConfig.map((plugin) => plugin.id));
      const stagedIds = new Set(
        this.pluginSettings.staged.map((plugin) => plugin.id),
      );
      const activePatches = [];
      const stagedPatches = [];
      for (const patch of command.patches) {
        if (activeIds.has(patch.id)) activePatches.push(patch);
        else if (stagedIds.has(patch.id)) stagedPatches.push(patch);
        else return pluginError(`unknown plugin: ${patch.id}`);
      }
      if (stagedPatches.some((patch) => patch.enabled === true)) {
        return pluginError(
          "a staged plugin needs an adapter restart before it can be enabled",
        );
      }

      let staged = this.pluginSettings.staged;
      if (stagedPatches.length > 0) {
        const temporary = staged.map((entry): AdapterPlugin => ({
          id: entry.id,
          name: entry.name,
          enabled: false,
          builtin: false,
          timeoutMs: entry.timeoutMs ?? DEFAULT_PLUGIN_TIMEOUT_MS,
          debug: false,
          ...(entry.help ? { help: entry.help } : {}),
          ...(entry.usage ? { usage: entry.usage } : {}),
          ...(entry.settings ? { settings: entry.settings } : {}),
          ...(entry.settingsSchema
            ? { settingsSchema: entry.settingsSchema }
            : {}),
          ...(entry.settingsTabs ? { settingsTabs: entry.settingsTabs } : {}),
          ...(entry.contributions
            ? { contributions: entry.contributions }
            : {}),
          ...(entry.collection ? { collection: entry.collection } : {}),
          ...(entry.code ? { code: entry.code } : {}),
        }));
        const patched = applyPluginPatches(temporary, stagedPatches, [
          ...BUILTIN_PLUGINS,
        ]);
        if (patched.problems.length > 0) {
          return pluginError(patched.problems.join("; "));
        }
        staged = patched.plugins.map((entry): ImportedPlugin => ({
          id: entry.id,
          name: entry.name,
          ...(entry.api !== undefined ? { api: entry.api } : {}),
          ...(entry.version ? { version: entry.version } : {}),
          timeoutMs: entry.timeoutMs,
          ...(entry.help ? { help: entry.help } : {}),
          ...(entry.usage ? { usage: entry.usage } : {}),
          ...(entry.settings ? { settings: entry.settings } : {}),
          ...(entry.settingsSchema
            ? { settingsSchema: entry.settingsSchema }
            : {}),
          ...(entry.settingsTabs ? { settingsTabs: entry.settingsTabs } : {}),
          ...(entry.contributions
            ? { contributions: entry.contributions }
            : {}),
          ...(entry.collection ? { collection: entry.collection } : {}),
          ...(entry.code?.trim() ? { code: entry.code } : {}),
        }));
      }

      let active = this.pluginConfig;
      const previousFunctions = pluginFunctionSignature(this.pluginConfig);
      if (activePatches.length > 0) {
        const previous = this.pluginConfig;
        const patched = applyPluginPatches(active, activePatches, [
          ...BUILTIN_PLUGINS,
        ]);
        if (patched.problems.length > 0) {
          return pluginError(patched.problems.join("; "));
        }
        active = patched.plugins;
        for (const patch of activePatches) {
          const entry = active.find((plugin) => plugin.id === patch.id);
          const before = previous.find((plugin) => plugin.id === patch.id);
          if (!entry) continue;
          if (patch.enabled !== undefined) {
            await host.setEnabled(entry);
            const owned = collectionPluginOf(entry);
            if (owned) {
              const result = await applyCollection(
                this.collectionHost(),
                owned,
                { enabled: entry.enabled, mode: "sync" },
              );
              this.rememberCollectionReport(entry.id, result);
              if (!result.applied) {
                return pluginError(
                  `collection conflicts: ${result.conflicts
                    .map((item) => item.id)
                    .join(", ")}`,
                );
              }
              if (result.changed) await this.loadLogics();
            }
          }
          if (
            patch.settings !== undefined &&
            pluginSettingsChanged(before?.settings, entry.settings)
          ) {
            await host.updateSettings(entry.id, entry.settings ?? {});
          }
          if (patch.timeoutMs !== undefined || patch.debug !== undefined) {
            host.updateMeta(entry.id, {
              timeoutMs: entry.timeoutMs,
              debug: entry.debug,
            });
          }
        }
      }
      this.pluginConfig = active;
      this.pluginSettings = {
        ...pluginSettingsDoc(active, this.pluginSettings.settings),
        staged,
        removals: this.pluginSettings.removals,
      };
      await this.savePluginSettings();
      if (
        activePatches.some(
          (patch) =>
            patch.id === "network.info" && patch.settings !== undefined,
        )
      ) {
        await this.reloadNetworkDevices();
      }
      if (
        this.running &&
        pluginFunctionSignature(active) !== previousFunctions
      ) {
        await this.loadLogics();
      }
      const views = this.pluginViews();
      return pluginReply({
        plugins: views,
        restartRequired: views
          .filter((view) => view.restartRequired)
          .map((view) => view.id),
      });
    }

    if (command.action === "import") {
      const parsed = parsePluginFile({
        format: "ihome-plugin",
        version: 1,
        plugin: command.plugin,
      });
      if ("problem" in parsed) return pluginError(parsed.problem);
      if (parsed.plugin.builtin) {
        const current = this.pluginConfig.find(
          (entry) => entry.id === parsed.plugin.id,
        );
        if (!current?.builtin) {
          return pluginError(`unknown built-in plugin: ${parsed.plugin.id}`);
        }
        const previous = this.pluginSettings.settings[parsed.plugin.id] ?? {
          enabled: current.enabled,
          timeoutMs: current.timeoutMs,
          debug: current.debug,
        };
        const doc = {
          ...this.pluginSettings,
          settings: {
            ...this.pluginSettings.settings,
            [parsed.plugin.id]: {
              ...previous,
              settings: parsed.plugin.settings ?? {},
              timeoutMs: parsed.plugin.timeoutMs ?? previous.timeoutMs,
            },
          },
        };
        await this.applyPluginSettings(doc, JSON.stringify(doc));
        await this.savePluginSettings();
        return pluginReply({
          plugins: this.pluginViews(),
          restartRequired: [],
        });
      }
      this.pluginSettings = importStaged(this.pluginSettings, parsed.plugin);
      await this.savePluginSettings();
      return pluginReply({
        plugins: this.pluginViews(),
        restartRequired: [parsed.plugin.id],
      });
    }

    if (command.action === "export") {
      const staged = this.pluginSettings.staged.find(
        (entry) => entry.id === command.id,
      );
      if (staged) return pluginReply(pluginFile(staged));
      const plugin = this.pluginConfig.find((entry) => entry.id === command.id);
      if (!plugin) return pluginError(`unknown plugin: ${command.id}`);
      if (plugin.builtin) {
        return pluginReply(
          pluginFile({
            id: plugin.id,
            name: plugin.name,
            builtin: true,
            timeoutMs: plugin.timeoutMs,
            ...(plugin.settings ? { settings: plugin.settings } : {}),
            code: "",
          }),
        );
      }
      return pluginReply(
        pluginFile({
          id: plugin.id,
          name: plugin.name,
          ...(plugin.api !== undefined ? { api: plugin.api } : {}),
          ...(plugin.version ? { version: plugin.version } : {}),
          timeoutMs: plugin.timeoutMs,
          ...(plugin.help ? { help: plugin.help } : {}),
          ...(plugin.usage ? { usage: plugin.usage } : {}),
          ...(plugin.settings ? { settings: plugin.settings } : {}),
          ...(plugin.settingsSchema
            ? { settingsSchema: plugin.settingsSchema }
            : {}),
          ...(plugin.settingsTabs ? { settingsTabs: plugin.settingsTabs } : {}),
          ...(plugin.contributions
            ? { contributions: plugin.contributions }
            : {}),
          ...(plugin.collection ? { collection: plugin.collection } : {}),
          ...(plugin.code?.trim() ? { code: plugin.code } : {}),
        }),
      );
    }

    if (command.action === "reload" || command.action === "install") {
      const current = this.pluginConfig.find(
        (entry) => entry.id === command.id,
      );
      if (current?.builtin) {
        return pluginError(`plugin ${command.id} is built-in and has no files`);
      }
      const read = await readPluginFiles(
        this as unknown as PluginFileHost,
        command.id,
      );
      if ("problem" in read) return pluginError(read.problem);
      const saved = this.pluginSettings.settings[command.id];
      const merged = mergePlugin(read.files, {
        enabled: current?.enabled ?? saved?.enabled ?? false,
        debug: current?.debug ?? saved?.debug,
        timeoutMs: current?.timeoutMs ?? saved?.timeoutMs,
        secured: current?.secured ?? saved?.secured,
        settings: current?.settings ?? saved?.settings,
      });
      // A newly installed plugin waits, disabled, until the user enables it.
      if (command.action === "install" && !current) merged.enabled = false;
      this.pluginConfig = current
        ? this.pluginConfig.map((entry) =>
            entry.id === merged.id ? merged : entry,
          )
        : [...this.pluginConfig, merged];
      await host.restart(merged);
      let collection:
        | {
            id: string;
            conflicts: CollectionConflict[];
            modified: CollectionConflict[];
          }
        | undefined;
      const owned = collectionPluginOf(merged);
      if (owned) {
        const applied = await applyCollection(this.collectionHost(), owned, {
          enabled: merged.enabled,
          mode: "reconcile",
        });
        this.rememberCollectionReport(merged.id, applied);
        if (applied.changed) await this.loadLogics();
        collection = {
          id: merged.id,
          conflicts: applied.conflicts,
          modified: applied.modified,
        };
      }
      this.pluginSettings = {
        ...pluginSettingsDoc(this.pluginConfig, this.pluginSettings.settings),
        staged: this.pluginSettings.staged.filter(
          (entry) => entry.id !== merged.id,
        ),
        removals: this.pluginSettings.removals.filter((id) => id !== merged.id),
      };
      await this.savePluginSettings();
      return pluginReply({
        plugins: this.pluginViews(),
        restartRequired: [],
        ...(collection ? { collection } : {}),
      });
    }

    if (command.action === "remove") {
      const old = this.pluginConfig.find((entry) => entry.id === command.id);
      if (!old) return pluginError(`unknown plugin: ${command.id}`);
      if (old.builtin) {
        return pluginError(
          `plugin ${command.id} is built-in and cannot be removed`,
        );
      }
      await host.setEnabled({ ...old, enabled: false });
      let removedCollection = false;
      const owned = collectionPluginOf(old);
      if (owned) {
        const removed = await removeCollection(this.collectionHost(), owned, {
          removeStates: command.removeCollectionStates === true,
        });
        removedCollection = removed.changed;
      }
      // Runtime flags stay in the document so a re-install keeps them.
      const keep = this.pluginSettings.settings[command.id];
      this.pluginConfig = this.pluginConfig.filter(
        (entry) => entry.id !== command.id,
      );
      this.pluginSettings = {
        ...pluginSettingsDoc(this.pluginConfig, this.pluginSettings.settings),
        staged: this.pluginSettings.staged.filter(
          (entry) => entry.id !== command.id,
        ),
        // The native list is cleaned at the next start: rewriting it now would
        // restart the adapter and interrupt every other plugin.
        removals: [...new Set([...this.pluginSettings.removals, command.id])],
      };
      if (keep) {
        this.pluginSettings.settings[command.id] = {
          ...keep,
          enabled: false,
        };
      }
      await this.savePluginSettings();
      if (removedCollection) await this.loadLogics();
      return pluginReply({ plugins: this.pluginViews() });
    }

    if (command.action === "collection.capture") {
      const request = command.request;
      const current = this.pluginConfig.find(
        (entry) => entry.id === request.id,
      );
      if (current?.builtin) {
        return pluginError(
          `plugin ${request.id} is built-in and cannot be captured`,
        );
      }
      try {
        const capture = await captureCollection(this.collectionHost(), request);
        const previous: ImportedPlugin | undefined = current
          ? {
              id: current.id,
              name: current.name,
              ...(current.api !== undefined ? { api: current.api } : {}),
              ...(current.version ? { version: current.version } : {}),
              ...(current.help ? { help: current.help } : {}),
              ...(current.usage ? { usage: current.usage } : {}),
              ...(current.settings ? { settings: current.settings } : {}),
              ...(current.settingsSchema
                ? { settingsSchema: current.settingsSchema }
                : {}),
              ...(current.settingsTabs
                ? { settingsTabs: current.settingsTabs }
                : {}),
              ...(current.contributions
                ? { contributions: current.contributions }
                : {}),
              ...(current.collection ? { collection: current.collection } : {}),
              ...(current.code?.trim() ? { code: current.code } : {}),
            }
          : undefined;
        const manifest = mergeCapturedPlugin(previous, request, capture);
        await (this as unknown as PluginWriteHost).writeFileAsync(
          "ihome.meta",
          `plugins/${request.id}/plugin.json`,
          `${JSON.stringify(pluginManifestOf(manifest), null, 2)}\n`,
        );
        return pluginReply({
          plugin: manifest,
          collection: {
            states: capture.collection.states.length,
            logics: capture.collection.logics.length,
            tiles: capture.contributions?.tiles?.length ?? 0,
            uses: capture.uses.length,
          },
        });
      } catch (error) {
        return pluginError(error);
      }
    }

    if (command.action === "collection.apply") {
      const entry = this.pluginConfig.find((item) => item.id === command.id);
      if (!entry) return pluginError(`unknown plugin: ${command.id}`);
      const plugin = collectionPluginOf(entry);
      if (!plugin) {
        return pluginError(`plugin ${command.id} has no collection`);
      }
      const restored = command.overwrite === true || command.restore === true;
      const result = await applyCollection(this.collectionHost(), plugin, {
        enabled: entry.enabled,
        mode: "reconcile",
        overwrite: command.overwrite === true,
        restore: command.restore === true,
      });
      this.rememberCollectionReport(entry.id, result, restored);
      if (!result.applied) {
        const ids = result.conflicts.map((item) => item.id).join(", ");
        return pluginError(`collection conflicts: ${ids}`);
      }
      if (result.changed) await this.loadLogics();
      return pluginReply({
        plugins: this.pluginViews(),
        collection: {
          id: command.id,
          conflicts: result.conflicts,
          modified: result.modified,
        },
      });
    }

    const stagedPlugin = this.pluginSettings.staged.find(
      (entry) => entry.id === command.id,
    );
    if (stagedPlugin) {
      this.pluginSettings = removeStaged(this.pluginSettings, command.id);
      await this.savePluginSettings();
      return pluginReply({ plugins: this.pluginViews() });
    }
    const old = this.pluginConfig.find((entry) => entry.id === command.id);
    if (!old) return pluginError(`unknown plugin: ${command.id}`);
    if (old.builtin) {
      return pluginError(
        `plugin ${command.id} is built-in and cannot be deleted`,
      );
    }
    this.pluginSettings = stageRemoval(this.pluginSettings, command.id);
    if (this.pluginSettings.settings[command.id]) {
      this.pluginSettings.settings[command.id] = {
        ...this.pluginSettings.settings[command.id],
        enabled: false,
      };
    }
    this.pluginConfig = this.pluginConfig.map((entry) =>
      entry.id === command.id ? { ...entry, enabled: false } : entry,
    );
    await this.savePluginSettings();
    if (old.enabled) await host.setEnabled({ ...old, enabled: false });
    return pluginReply({ plugins: this.pluginViews() });
  }

  private async onPhoneMessage(obj: ioBroker.Message): Promise<void> {
    if (obj.command !== "phone") return;
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    try {
      if (!isRecord(obj.message)) {
        reply({ ok: false, error: "invalid payload" });
        return;
      }
      const action = obj.message.action;
      if (action === "home") {
        const home = validHome(obj.message.home);
        if (!home) {
          reply({ ok: false, error: "invalid home" });
          return;
        }
        await this.setObjectNotExistsAsync("phone.home", {
          type: "state",
          common: {
            name: "Phone home point",
            type: "string",
            role: "text.json",
            read: true,
            write: false,
          },
          native: {},
        });
        await this.setStateAsync("phone.home", {
          val: JSON.stringify(home),
          ack: true,
        });
        reply({ ok: true });
        return;
      }
      const deviceId = validDeviceId(obj.message.deviceId);
      if (!deviceId) {
        reply({ ok: false, error: "invalid device id" });
        return;
      }
      if (action === "register") {
        const name = validPhoneName(obj.message.name) ?? deviceId;
        await this.ensurePhoneStates(deviceId, name);
        await this.writePhoneUpdate(deviceId, {
          name,
          enabled:
            typeof obj.message.enabled === "boolean"
              ? obj.message.enabled
              : true,
        });
        reply({ ok: true, deviceId });
      } else if (action === "update") {
        if (!isRecord(obj.message.data)) {
          reply({ ok: false, error: "invalid update" });
          return;
        }
        await this.ensurePhoneStates(deviceId, deviceId);
        await this.writePhoneUpdate(deviceId, obj.message.data);
        reply({ ok: true, deviceId });
      } else if (action === "remove") {
        await this.removePhoneDevice(deviceId);
        reply({ ok: true });
      } else {
        reply({ ok: false, error: "unknown action" });
      }
    } catch (error) {
      this.log.warn(`phone message: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  /** A web icon `Save a copy` cannot be read in the browser (cross-origin),
   *  so the adapter downloads it into the shared icon space. */
  private async onIconCopyMessage(obj: ioBroker.Message): Promise<void> {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    const message = isRecord(obj.message) ? obj.message : {};
    const url = typeof message.url === "string" ? message.url : "";
    const name = typeof message.name === "string" ? message.name : "";
    try {
      const icon = await downloadIcon(url);
      if (!icon) {
        reply({ error: "the image could not be downloaded" });
        return;
      }
      const fileName = `${randomUUID().slice(0, 8)}-${iconSlug(name)}.${icon.extension}`;
      await (this as unknown as BinaryFileHost).writeFileAsync(
        "ihome.meta",
        `icons/${fileName}`,
        Buffer.from(icon.bytes),
      );
      reply({ value: `/ihome.meta/icons/${fileName}` });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.log.warn(`icon copy: ${text}`);
      reply({ error: text });
    }
  }

  private async onPushMessage(obj: ioBroker.Message): Promise<void> {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    try {
      if (!isRecord(obj.message)) {
        reply({ ok: false, error: "invalid payload" });
        return;
      }
      if (obj.message.action === "regenerate") {
        if (obj.message.confirm !== true) {
          reply({ ok: false, error: "confirmation required" });
          return;
        }
        const keys = webpush.generateVAPIDKeys();
        this.pushPublicKey = keys.publicKey;
        this.pushPrivateKey = keys.privateKey;
        webpush.setVapidDetails(
          "mailto:ihome@localhost",
          keys.publicKey,
          keys.privateKey,
        );
        await this.setStateAsync("info.pushPublicKey", {
          val: keys.publicKey,
          ack: true,
        });
        // Old endpoints are bound to the old key: keep none of them.
        this.pushSubscriptions = [];
        await this.writePushSubscriptions();
        reply({ ok: true, publicKey: keys.publicKey });
        // Reply first, then store the pair; storing restarts the instance.
        setTimeout(() => {
          void this.updateConfig({
            vapidPublicKey: keys.publicKey,
            vapidPrivateKey: keys.privateKey,
          }).catch((error) =>
            this.log.warn(
              `cannot store generated Web Push keys: ${String(error)}`,
            ),
          );
        }, 300);
        return;
      }
      const deviceId = validDeviceId(obj.message.deviceId);
      if (!deviceId) {
        reply({ ok: false, error: "invalid device id" });
        return;
      }
      if (obj.message.action === "subscribe") {
        const subscription = validPushSubscription({
          ...(isRecord(obj.message.subscription)
            ? obj.message.subscription
            : {}),
          deviceId,
          name: obj.message.name,
          ts: Date.now(),
        });
        if (!subscription) {
          reply({ ok: false, error: "invalid subscription" });
          return;
        }
        this.pushSubscriptions = upsertPushSubscription(
          this.pushSubscriptions,
          subscription,
        );
        await this.writePushSubscriptions();
        reply({ ok: true, deviceId });
      } else if (obj.message.action === "unsubscribe") {
        this.pushSubscriptions = removePushSubscription(
          this.pushSubscriptions,
          deviceId,
        );
        await this.writePushSubscriptions();
        reply({ ok: true });
      } else {
        reply({ ok: false, error: "unknown action" });
      }
    } catch (error) {
      this.log.warn(`push message: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  private async onNotifyMessage(obj: ioBroker.Message): Promise<void> {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    try {
      if (!isRecord(obj.message)) {
        reply({ ok: false, error: "invalid payload" });
        return;
      }
      const payload = validPushPayload(obj.message);
      if (!payload) {
        reply({ ok: false, error: "invalid payload" });
        return;
      }
      let deviceId: string | undefined;
      if (obj.message.deviceId !== undefined) {
        const valid = validDeviceId(obj.message.deviceId);
        if (!valid) {
          reply({ ok: false, error: "invalid device id" });
          return;
        }
        deviceId = valid;
      }
      const result = await this.sendPush(payload, deviceId);
      if (
        typeof obj.message.logicId === "string" &&
        obj.message.logicId.trim()
      ) {
        this.pushLogicLog(
          payload.level,
          obj.message.logicId.trim(),
          payload.body || payload.title,
        );
      }
      reply({ ok: true, ...result });
    } catch (error) {
      this.log.warn(`notify message: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  /** Explicit operator-run migration of variableList names onto state objects. */
  private async onVariableMigrationMessage(
    obj: ioBroker.Message,
  ): Promise<void> {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    try {
      const payload = isRecord(obj.message) ? obj.message : {};
      const action = payload.action === "apply" ? "apply" : "preview";
      const names = Array.isArray(payload.names)
        ? payload.names.filter(
            (name): name is string => typeof name === "string" && !!name.trim(),
          )
        : undefined;
      const all = payload.all === true || !names || names.length === 0;
      const host: VariableMigrationHost = {
        listObjects: async () =>
          ((await this.getForeignObjectsAsync("*", "state")) ??
            {}) as unknown as Record<string, Record<string, unknown>>,
        readDocument: async (name) => {
          const state = await this.getStateAsync(`${CONFIG_FOLDER}.${name}`);
          if (state?.val == null || state.val === "") return undefined;
          if (typeof state.val !== "string") return state.val;
          try {
            return JSON.parse(state.val);
          } catch {
            throw new Error(`${CONFIG_FOLDER}.${name} is not valid JSON`);
          }
        },
        writeDocument: async (name, document) => {
          await this.setStateAsync(`${CONFIG_FOLDER}.${name}`, {
            val: `${JSON.stringify(document, null, 2)}\n`,
            ack: true,
          });
        },
        snapshot: async (name, text) => {
          const stamp = new Date().toISOString().replace(/[:.]/g, "-");
          const path = `variable-migration/${name}-${stamp}.json`;
          await (this as unknown as BinaryFileHost).writeFileAsync(
            "ihome.meta",
            path,
            Buffer.from(text),
          );
          return path;
        },
        getObject: async (id) => {
          const object = id.startsWith(`${this.namespace}.`)
            ? await this.getObjectAsync(id)
            : await this.getForeignObjectAsync(id);
          return (object ?? null) as Record<string, unknown> | null;
        },
        setObject: async (id, object) => {
          if (id.startsWith(`${this.namespace}.`)) {
            await this.setObjectAsync(
              id,
              object as ioBroker.SettableObject,
            );
          } else {
            await this.setForeignObjectAsync(
              id,
              object as ioBroker.SettableObject,
            );
          }
        },
      };
      const result = await executeVariableMigration(host, {
        names: all ? undefined : names,
        all,
        dryRun: action !== "apply",
      });
      reply(result);
    } catch (error) {
      this.log.warn(`variable migration: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  /** Run the saved action once (the editor's Test button). */
  private onLogicTestMessage(obj: ioBroker.Message): void {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    const id =
      typeof obj.message === "string"
        ? obj.message.trim()
        : isRecord(obj.message) && typeof obj.message.id === "string"
          ? obj.message.id.trim()
          : "";
    if (!id) {
      reply({ ok: false, error: "missing logic id" });
      return;
    }
    try {
      reply(
        this.engine?.test(id) ?? {
          ok: false,
          error: "logic engine is not ready",
        },
      );
    } catch (error) {
      this.log.warn(`logic test: ${String(error)}`);
      reply({ ok: false, error: String(error) });
    }
  }

  private onFunctionTestMessage(obj: ioBroker.Message): void {
    const reply = (result: unknown): void => {
      if (obj.callback)
        this.sendTo(obj.from, obj.command, result, obj.callback);
    };
    const empty = {
      logs: [] as string[],
      writes: [] as unknown[],
      messages: [] as string[],
      notifications: [] as string[],
    };
    if (!isRecord(obj.message)) {
      reply({ ok: false, error: "missing function test payload", ...empty });
      return;
    }
    const id = typeof obj.message.id === "string" ? obj.message.id.trim() : "";
    const args = Array.isArray(obj.message.args) ? obj.message.args : [];
    if (!id) {
      reply({ ok: false, error: "missing function id", ...empty });
      return;
    }
    try {
      reply(
        this.engine?.testFunction(id, args) ?? {
          ok: false,
          error: "logic engine is not ready",
          ...empty,
        },
      );
    } catch (error) {
      this.log.warn(`function test: ${String(error)}`);
      reply({ ok: false, error: String(error), ...empty });
    }
  }

  private async loadPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
    const state = await this.getStateAsync("info.pushSubscriptions");
    if (!state || typeof state.val !== "string") return [];
    try {
      const parsed = JSON.parse(state.val);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map(validPushSubscription)
        .filter((entry): entry is PushSubscriptionRecord => entry !== null);
    } catch {
      return [];
    }
  }

  private async writePushSubscriptions(): Promise<void> {
    await this.setStateAsync("info.pushSubscriptions", {
      val: JSON.stringify(this.pushSubscriptions),
      ack: true,
    });
  }

  private async sendPush(
    payload: PushPayload,
    deviceId?: string,
  ): Promise<{ sent: number; removed: number }> {
    const safe = validPushPayload(payload);
    if (!safe) {
      this.log.warn("push payload rejected: title or body out of range");
      return { sent: 0, removed: 0 };
    }
    const targets = deviceId
      ? this.pushSubscriptions.filter((entry) => entry.deviceId === deviceId)
      : this.pushSubscriptions;
    if (!this.pushPublicKey || !this.pushPrivateKey || targets.length === 0) {
      return { sent: 0, removed: 0 };
    }
    const result = await sendPushes(targets, safe, (entry) =>
      webpush.sendNotification(
        { endpoint: entry.endpoint, keys: entry.keys },
        JSON.stringify(safe),
        pushOptions(safe),
      ),
    );
    for (const error of result.errors) {
      this.log.warn(
        `push to ${error.deviceId} failed (${error.statusCode || "network"}): ${error.error}`,
      );
    }
    const kept = new Set(result.subscriptions.map((entry) => entry.deviceId));
    const gone = new Set(
      targets
        .filter((entry) => !kept.has(entry.deviceId))
        .map((entry) => entry.deviceId),
    );
    if (gone.size) {
      this.pushSubscriptions = this.pushSubscriptions.filter(
        (entry) => !gone.has(entry.deviceId),
      );
      await this.writePushSubscriptions();
    }
    return { sent: result.sent, removed: result.removed };
  }

  private async onReady(): Promise<void> {
    if (this.requireLog) {
      try {
        await this.requireLog(true);
      } catch (error) {
        this.log.warn(`log feed not available: ${String(error)}`);
      }
    }
    await this.setObjectNotExistsAsync("info.log", {
      type: "state",
      common: {
        name: "iHome log feed",
        type: "string",
        role: "text.json",
        read: true,
        write: false,
      },
      native: {},
    });
    await this.setObjectNotExistsAsync("info.logic", {
      type: "state",
      common: {
        name: "iHome logic readout",
        type: "string",
        role: "text.json",
        read: true,
        write: false,
      },
      native: {},
    });
    await this.setObjectNotExistsAsync("phone.home", {
      type: "state",
      common: {
        name: "Phone home point",
        type: "string",
        role: "text.json",
        read: true,
        write: false,
      },
      native: {},
    });
    await this.setObjectNotExistsAsync("info.messages", {
      type: "state",
      common: {
        name: "iHome logic messages",
        type: "string",
        role: "text.json",
        read: true,
        write: false,
      },
      native: {},
    });
    await this.setObjectNotExistsAsync("info.pushPublicKey", {
      type: "state",
      common: {
        name: "Web Push public key",
        type: "string",
        role: "text",
        read: true,
        write: false,
      },
      native: {},
    });
    const config = this.config as {
      vapidPublicKey?: unknown;
      vapidPrivateKey?: unknown;
    };
    const keys = ensureVapidKeys(
      config.vapidPublicKey,
      config.vapidPrivateKey,
      () => webpush.generateVAPIDKeys(),
    );
    let pushConfigured = false;
    if (keys) {
      this.pushPublicKey = keys.publicKey;
      this.pushPrivateKey = keys.privateKey;
      if (keys.generated) {
        try {
          await this.updateConfig({
            vapidPublicKey: keys.publicKey,
            vapidPrivateKey: keys.privateKey,
          });
          this.log.info(
            "Web Push keys generated and stored — no manual setup needed",
          );
        } catch (error) {
          this.log.warn(
            `cannot store generated Web Push keys: ${String(error)}`,
          );
        }
      }
      try {
        webpush.setVapidDetails(
          "mailto:ihome@localhost",
          keys.publicKey,
          keys.privateKey,
        );
        pushConfigured = true;
      } catch (error) {
        this.log.warn(`Web Push disabled: ${String(error)}`);
        this.pushPublicKey = "";
        this.pushPrivateKey = "";
      }
    }
    await this.setStateAsync("info.pushPublicKey", {
      val: pushConfigured ? this.pushPublicKey : "",
      ack: true,
    });
    if (!pushConfigured) {
      this.log.warn("Web Push disabled: could not create or read the keys");
    }
    await this.setObjectNotExistsAsync("info.pushSubscriptions", {
      type: "state",
      common: {
        name: "Web Push subscriptions",
        type: "string",
        role: "text.json",
        read: true,
        write: false,
      },
      native: {},
    });
    this.pushSubscriptions = await this.loadPushSubscriptions();
    await this.setObjectNotExistsAsync("info.logClear", {
      type: "state",
      common: {
        name: "Clear the iHome log",
        type: "boolean",
        role: "button",
        read: true,
        write: true,
      },
      native: {},
    });
    this.subscribeStates("info.logClear");
    await this.setObjectNotExistsAsync("phone.pushMessage", {
      type: "state",
      common: {
        name: "Send a push message (first line = title)",
        type: "string",
        role: "text",
        read: true,
        write: true,
      },
      native: {},
    });
    this.subscribeStates("phone.pushMessage");
    await this.setObjectNotExistsAsync("phone.uiMessage", {
      type: "state",
      common: {
        name: "Show a UI message (Alarm/Warning/Info prefix)",
        type: "string",
        role: "text",
        read: true,
        write: true,
      },
      native: {},
    });
    this.subscribeStates("phone.uiMessage");
    this.log.debug(
      `Ready: ensuring ${DOCS.length} documents under ${this.namespace}.${CONFIG_FOLDER}`,
    );
    for (const name of DOCS) {
      const target = `${CONFIG_FOLDER}.${name}`;
      await this.setObjectNotExistsAsync(target, {
        type: "state",
        common: {
          name,
          // Documents are JSON text: string type + the text.json role.
          type: "string",
          role: "text.json",
          read: true,
          write: true,
        },
        native: {},
      });

      // States created before `text.json` existed still carry type/role "json".
      const currentObject = await this.getObjectAsync(target);
      if (
        currentObject &&
        (currentObject.common?.type !== "string" ||
          currentObject.common?.role !== "text.json")
      ) {
        await this.extendObjectAsync(target, {
          common: { type: "string", role: "text.json" },
        });
      }

      const current = await this.getStateAsync(target);
      this.log.debug(
        `Document ${target}: ${
          current?.val == null
            ? "empty"
            : isPlaceholder(current.val)
              ? "placeholder"
              : "present"
        }`,
      );
    }

    // The state variables of the loaded config live in memory (loadVariables);
    // the list itself may be edited by the SPA later, so keep the copy current.
    await this.loadVariables();
    await this.loadUsers();
    this.subscribeStates(`${CONFIG_FOLDER}.userList`);
    this.subscribeStates(`${CONFIG_FOLDER}.variableList`);
    this.subscribeStates(`${CONFIG_FOLDER}.logicList`);
    this.subscribeStates(`${CONFIG_FOLDER}.functionList`);
    this.subscribeStates(`${CONFIG_FOLDER}.pluginSettings`);
    this.subscribeStates(`${CONFIG_FOLDER}.historyList`);
    this.on("stateChange", (id, state) => {
      if (!state) return;
      if (id === overrideListId(this.namespace)) {
        void this.applyOverrideList(state.val).catch((error) =>
          this.log.warn(`overrides: ${String(error)}`),
        );
      }
      // Compare against the cached value before overwriting it (ack-only
      // updates are not a change, D6).
      const previous = this.logicValues.get(id)?.val;
      const changed = !Object.is(previous, state.val);
      this.logicValues.set(id, {
        id,
        val: state.val,
        ack: state.ack,
        from: state.from,
        ts: state.ts,
        changed,
      });
      this.engine?.onStateChange({
        id,
        val: state.val,
        ack: state.ack,
        from: state.from,
        ts: state.ts,
        changed,
      });
      this.derivedHistory?.onStateChange(id, state);
      if (id === `${this.namespace}.info.logClear`) {
        if (state.val === true) {
          this.logs.clear();
          this.scheduleLogState();
          void this.setStateAsync("info.logClear", {
            val: false,
            ack: true,
          }).catch(() => {});
        }
      } else if (id === `${this.namespace}.phone.pushMessage`) {
        if (state.ack === false) {
          const payload = pushStatePayload(state.val);
          if (payload) {
            void this.sendPush(payload)
              .then((result) => {
                if (result.sent === 0) {
                  this.log.warn(
                    "push message: no subscribed phone received it",
                  );
                }
              })
              .catch((error) =>
                this.log.warn(`push message failed: ${String(error)}`),
              );
          }
          // A command state: clear it so the same text can be sent again.
          void this.setStateAsync("phone.pushMessage", {
            val: "",
            ack: true,
          }).catch(() => {});
        }
      } else if (id === `${this.namespace}.phone.uiMessage`) {
        if (state.ack === false) {
          const message = uiMessage(state.val);
          if (message) {
            this.pushMessage(
              message.level,
              "ui",
              message.text,
              message.timeout,
            );
          }
          // A command state: clear it so the same text can be shown again.
          void this.setStateAsync("phone.uiMessage", {
            val: "",
            ack: true,
          }).catch(() => {});
        }
      } else if (id === this.pluginSettingsStateId()) {
        const text = typeof state.val === "string" ? state.val : "";
        if (text === this.pluginSettingsText) return;
        const doc = normalizeSettingsDoc(text);
        if (doc) {
          void this.applyPluginSettings(doc, text).catch((error) =>
            this.log.warn(`plugin settings: ${String(error)}`),
          );
        }
      } else if (id === `${this.namespace}.${CONFIG_FOLDER}.userList`) {
        this.log.debug(`${CONFIG_FOLDER}.userList changed; syncing users`);
        void this.loadUsers()
          .then(() => this.loadLogics())
          .catch((error) =>
            this.log.warn(`user states: ${String(error)}`),
          );
      } else if (id === `${this.namespace}.${CONFIG_FOLDER}.variableList`) {
        this.log.debug(`${CONFIG_FOLDER}.variableList changed; reloading`);
        // A variable edit can change what a logic ref resolves to.
        void this.loadVariables().then(() => this.loadLogics());
      } else if (id === `${this.namespace}.${CONFIG_FOLDER}.logicList`) {
        this.log.debug(
          `${CONFIG_FOLDER}.logicList changed; reloading the engine`,
        );
        void this.loadLogics();
      } else if (id === `${this.namespace}.${CONFIG_FOLDER}.functionList`) {
        this.log.debug(
          `${CONFIG_FOLDER}.functionList changed; reloading the engine`,
        );
        this.engine?.stop();
        this.engine = undefined;
        void this.loadLogics();
      } else if (id === `${this.namespace}.${CONFIG_FOLDER}.historyList`) {
        this.log.debug(
          `${CONFIG_FOLDER}.historyList changed; reloading derived history`,
        );
        void this.loadDerivedHistory().catch((error) =>
          this.log.warn(`derived history: ${String(error)}`),
        );
      }
    });
    await this.subscribeForeignStatesAsync([overrideListId(this.namespace)]);
    const overrideState = await this.getForeignStateAsync(
      overrideListId(this.namespace),
    );
    try {
      await this.applyOverrideList(overrideState?.val);
    } catch (error) {
      this.log.warn(`overrides: ${String(error)}`);
    }
    const nativeNetworkDevices = validNetworkDevices(
      (this.config as { networkDevices?: unknown }).networkDevices,
    );

    const rawPlugins = (this.config as { plugins?: unknown }).plugins;
    const persistedPlugins = pluginConfigWithBuiltins(rawPlugins);
    // Parse the upgraded list, so a new built-in default (e.g. a secured flag)
    // is in effect on this start, not the next one.
    const nativePlugins = seedBuiltinPlugins(
      persistedPlugins,
      undefined,
      (message) => this.log.warn(message),
    );
    if (JSON.stringify(persistedPlugins) !== JSON.stringify(rawPlugins)) {
      try {
        await this.updateConfig({ plugins: persistedPlugins });
      } catch (error) {
        this.log.warn(`cannot store the plugin list: ${String(error)}`);
      }
    }

    // Page-managed settings live outside native config, so availability,
    // settings and debug changes do not restart the adapter. Imports and
    // removals are applied here, at the next start.
    const originalNative = nativePlugins.map((plugin) => ({ ...plugin }));
    let native = originalNative.map((plugin) => ({ ...plugin }));
    let doc = (await this.readPluginSettings()) ?? pluginSettingsDoc(native);
    const sourceDoc = structuredClone(doc);
    let persisted = persistedPlugins;
    let nativeDirty = false;
    let updateFailed = false;
    for (const imported of doc.staged) {
      if (BUILTIN_PLUGINS.some((builtin) => builtin.id === imported.id)) {
        this.log.warn(`staged plugin ${imported.id}: built-in id is reserved`);
        continue;
      }
      const previous = doc.settings[imported.id];
      const settingsEntry = stagedSettingsEntry(imported, previous);
      doc.settings[imported.id] = settingsEntry;
      const entry: AdapterPlugin = {
        id: imported.id,
        name: imported.name,
        ...settingsEntry,
        code: imported.code,
        ...(imported.help ? { help: imported.help } : {}),
        ...(imported.usage ? { usage: imported.usage } : {}),
        ...(imported.settingsSchema
          ? { settingsSchema: imported.settingsSchema }
          : {}),
        ...(imported.settingsTabs
          ? { settingsTabs: imported.settingsTabs }
          : {}),
      };
      const existing = native.find((plugin) => plugin.id === entry.id);
      const changed =
        !existing ||
        existing.code !== entry.code ||
        existing.name !== entry.name ||
        existing.timeoutMs !== entry.timeoutMs ||
        existing.debug !== entry.debug;
      if (existing) Object.assign(existing, entry);
      else native.push(entry);
      if (changed) {
        persisted = upsertNativePlugin(persisted, entry);
        nativeDirty = true;
      }
      this.log.info(`staged plugin ${entry.id}: installed disabled`);
    }
    for (const id of doc.removals) {
      const plugin = native.find((entry) => entry.id === id);
      if (!plugin || plugin.builtin) continue;
      native = native.filter((entry) => entry.id !== id);
      persisted = removeNativePlugin(persisted, id);
      delete doc.settings[id];
      nativeDirty = true;
      this.log.info(`staged removal ${id}: plugin removed`);
    }
    if (nativeDirty) {
      try {
        await this.updateConfig({ plugins: persisted });
      } catch (error) {
        updateFailed = true;
        this.log.warn(`cannot store the plugin list: ${String(error)}`);
      }
    }
    if (updateFailed) {
      this.pluginConfig = mergePluginSettings(originalNative, sourceDoc);
      this.pluginSettings = sourceDoc;
    } else {
      doc = { ...doc, staged: [], removals: [] };
      this.pluginConfig = mergePluginSettings(native, doc);
      this.pluginSettings = pluginSettingsDoc(this.pluginConfig, doc.settings);
    }

    // User plugin content lives as folders in `ihome.meta`; the config only
    // holds the runtime flags.
    this.pluginConfig = await this.mergePluginFiles(this.pluginConfig);
    await this.adoptNativeNetworkDevices(nativeNetworkDevices);
    const networkDevices =
      this.networkDevicesFromSettings() ?? nativeNetworkDevices;
    this.networkDeviceList = networkDevices;
    await this.syncCollections();
    if (!updateFailed) {
      // File-backed plugins belong in the settings document too, or the next
      // start would lose their enabled flag.
      this.pluginSettings = pluginSettingsDoc(
        this.pluginConfig,
        this.pluginSettings.settings,
      );
    }
    await this.savePluginSettings();

    this.pluginHost = this.createPluginHostInstance();
    await this.pluginHost.start();

    await this.loadLogics();
    void this.loadDerivedHistory().catch((error) =>
      this.log.warn(`derived history: ${String(error)}`),
    );

    if (networkDevices.length > 0) {
      this.networkPresence = new NetworkPresenceService(this, [
        ...networkDevices,
      ]);
      await this.networkPresence.start();
    }

    this.log.info(`iHome ${this.version ?? ""} started (${this.namespace})`);
    this.running = true;
    this.heartbeat = setInterval(() => {
      const minutes = Math.round((Date.now() - this.startedAt) / 60_000);
      this.log.info(`iHome alive (${minutes} min, ${this.namespace})`);
    }, HEARTBEAT_MS);
  }

  private onUnload(callback: () => void): void {
    void this.shutdown(callback);
  }

  private async shutdown(callback: () => void): Promise<void> {
    this.log.debug("Unload: stopping the heartbeat and the logic engine");
    const pluginHost = this.pluginHost;
    this.pluginHost = undefined;
    if (pluginHost) {
      try {
        await pluginHost.stop();
      } catch (error) {
        this.log.warn(`plugins did not stop cleanly: ${String(error)}`);
      }
    }
    this.networkPresence?.stop();
    this.networkPresence = undefined;
    if (this.logStateTimer) {
      clearTimeout(this.logStateTimer);
      this.logStateTimer = undefined;
    }
    if (this.logicStateTimer) {
      clearTimeout(this.logicStateTimer);
      this.logicStateTimer = undefined;
    }
    if (this.requireLog) {
      try {
        void this.requireLog(false);
      } catch {
        // unload must never throw on the log feed
      }
    }
    if (this.engine) {
      this.engine.stop();
      this.engine = undefined;
    }
    this.derivedHistory?.stop();
    this.derivedHistory = undefined;
    const ids = this.watchedIds;
    this.logicIds = [];
    this.derivedIds = [];
    this.desiredLogicIds = [];
    this.watchedIds = [];
    const own = ids.filter((id) => id.startsWith(`${this.namespace}.`));
    const foreign = ids.filter((id) => !id.startsWith(`${this.namespace}.`));
    if (own.length) void this.unsubscribeStatesAsync(own).catch(() => {});
    if (foreign.length)
      void this.unsubscribeForeignStatesAsync(foreign).catch(() => {});
    this.logicValues.clear();
    this.stateTypes.clear();
    this.stateWritable.clear();
    this.warnedWrites.clear();
    this.logicInfo.clear();
    if (this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = undefined;
    }
    this.log.info(`iHome shutting down (${this.namespace})`);
    callback();
  }
}

if (require.main !== module) {
  // Export the constructor in compact mode
  module.exports = (options?: Partial<utils.AdapterOptions>) =>
    new IHome(options);
} else {
  // Otherwise start the instance directly
  new IHome();
}
