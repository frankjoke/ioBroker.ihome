import type { NetworkDevice } from "./logic/network-ops";

export interface NetworkDeviceInfo {
  id: string;
  name: string;
  host: string;
  mac?: string;
}

export interface PluginStateSnapshot {
  val?: unknown;
  ts?: number;
  ack?: boolean;
  from?: string;
  q?: number;
  lc?: number;
}

export interface PluginApi {
  /** This plugin's id, e.g. `nut.ups`. */
  id: string;
  namespace: string;
  /** Read-only native config snapshot; protected secrets and plugins omitted. */
  config: Readonly<Record<string, unknown>>;
  /** Live non-secret settings for this plugin (a fresh copy per read). */
  readonly settings: Readonly<Record<string, unknown>>;
  log: {
    debug(message: string): void;
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
  state: {
    get(id: string): Promise<unknown>;
    set(id: string, value: unknown, opts?: { ack?: boolean }): Promise<void>;
    getForeign(id: string): Promise<unknown>;
    setForeign(
      id: string,
      value: unknown,
      opts?: { ack?: boolean },
    ): Promise<void>;
    /** State with metadata (timestamp, ack, from) when the host supplies it. */
    getSnapshot?(id: string): Promise<PluginStateSnapshot | null>;
    getForeignSnapshot?(id: string): Promise<PluginStateSnapshot | null>;
  };
  objects: {
    get(id: string): Promise<Record<string, unknown> | undefined>;
    getForeign(id: string): Promise<Record<string, unknown> | undefined>;
    /** Objects matching a pattern (e.g. `ihome.meta.Options.*`). */
    list?(
      pattern: string,
    ): Promise<Record<string, Record<string, unknown> | undefined>>;
    set(id: string, object: Record<string, unknown>): Promise<void>;
    setForeign(id: string, object: Record<string, unknown>): Promise<void>;
  };
  network: {
    list(): NetworkDeviceInfo[];
    get(id: string): NetworkDeviceInfo | undefined;
  };
  files?: {
    list(adapter: string, path: string): Promise<{ file: string; isDir?: boolean }[]>;
    readText(adapter: string, path: string): Promise<string | null>;
  };
  sendTo(
    instance: string,
    command: string,
    payload?: unknown,
  ): Promise<unknown>;
}

export interface PluginApiDeps {
  namespace: string;
  config: Record<string, unknown>;
  networkDevices: NetworkDevice[];
  getState(id: string): Promise<PluginStateSnapshot | null | undefined>;
  setState(id: string, value: unknown, ack: boolean): Promise<unknown>;
  getForeignState(id: string): Promise<PluginStateSnapshot | null | undefined>;
  setForeignState(id: string, value: unknown, ack: boolean): Promise<unknown>;
  getObject(id: string): Promise<Record<string, unknown> | null | undefined>;
  getForeignObject(
    id: string,
  ): Promise<Record<string, unknown> | null | undefined>;
  listForeignObjects?: (
    pattern: string,
  ) => Promise<Record<string, Record<string, unknown> | null | undefined>>;
  setObject(id: string, object: Record<string, unknown>): Promise<unknown>;
  setForeignObject(
    id: string,
    object: Record<string, unknown>,
  ): Promise<unknown>;
  listFiles?: (
    adapter: string,
    path: string,
  ) => Promise<{ file: string; isDir?: boolean }[]>;
  readFileText?: (adapter: string, path: string) => Promise<string | null>;

  sendTo(instance: string, command: string, payload: unknown): Promise<unknown>;
  settings(): Record<string, unknown>;
  debug(): boolean;
  log: {
    debug(message: string): void;
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
}

/** A read-only config view: no plugin code, no protected native secrets. */
export function sanitizedConfig(
  config: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  const copy = structuredClone(config);
  delete copy.plugins;
  delete copy.vapidPrivateKey;
  return Object.freeze(copy);
}

function deviceInfo(device: NetworkDevice): NetworkDeviceInfo {
  return {
    id: device.id,
    name: device.name,
    host: device.host,
    ...(device.mac ? { mac: device.mac } : {}),
  };
}

export function createPluginApi(
  pluginId: string,
  deps: PluginApiDeps,
): PluginApi {
  const prefix = (message: string) => `plugin ${pluginId}: ${message}`;
  const devices = deps.networkDevices.map(deviceInfo);
  const snapshot = (
    value: PluginStateSnapshot | null | undefined,
  ): PluginStateSnapshot | null => {
    if (value == null) return null;
    const out: PluginStateSnapshot = {};
    if ("val" in value) out.val = value.val;
    if (typeof value.ts === "number") out.ts = value.ts;
    if (typeof value.ack === "boolean") out.ack = value.ack;
    if (typeof value.from === "string") out.from = value.from;
    if (typeof value.q === "number") out.q = value.q;
    if (typeof value.lc === "number") out.lc = value.lc;
    return out;
  };
  return {
    id: pluginId,
    namespace: deps.namespace,
    config: sanitizedConfig(deps.config),
    get settings() {
      return { ...deps.settings() };
    },
    log: {
      debug: (message) => {
        if (!deps.debug()) return;
        deps.log.debug(prefix(message));
      },
      info: (message) => deps.log.info(prefix(message)),
      warn: (message) => deps.log.warn(prefix(message)),
      error: (message) => deps.log.error(prefix(message)),
    },
    state: {
      get: async (id) => (await deps.getState(id))?.val,
      set: async (id, value, opts) => {
        await deps.setState(id, value, opts?.ack === true);
      },
      getForeign: async (id) => (await deps.getForeignState(id))?.val,
      setForeign: async (id, value, opts) => {
        await deps.setForeignState(id, value, opts?.ack === true);
      },
      getSnapshot: async (id) => snapshot(await deps.getState(id)),
      getForeignSnapshot: async (id) =>
        snapshot(await deps.getForeignState(id)),
    },
    objects: {
      get: async (id) => (await deps.getObject(id)) ?? undefined,
      getForeign: async (id) => (await deps.getForeignObject(id)) ?? undefined,
      list: async (pattern) => {
        if (!deps.listForeignObjects) {
          throw new Error("listing objects is not available");
        }
        const found = await deps.listForeignObjects(pattern);
        return Object.fromEntries(
          Object.entries(found ?? {}).map(([id, object]) => [
            id,
            object ?? undefined,
          ]),
        );
      },
      set: async (id, object) => {
        await deps.setObject(id, object);
      },
      setForeign: async (id, object) => {
        await deps.setForeignObject(id, object);
      },
    },
    network: {
      list: () => devices.map((device) => ({ ...device })),
      get: (id) => {
        const device = devices.find((entry) => entry.id === id);
        return device ? { ...device } : undefined;
      },
    },
    files: {
      list: async (adapter, path) =>
        deps.listFiles ? await deps.listFiles(adapter, path) : [],
      readText: async (adapter, path) =>
        deps.readFileText ? await deps.readFileText(adapter, path) : null,
    },
    sendTo: (instance, command, payload) =>
      deps.sendTo(instance, command, payload),
  };
}
