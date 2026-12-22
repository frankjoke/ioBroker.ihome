// @ts-nocheck
import { SvelteDate } from "svelte/reactivity";
import { createReactiveStorage } from "./localStorage.js";
import { setContext, getContext } from "svelte";

/**
 * @param {any} x
 */
export function typeOf(x) {
  if (x === void 0) return "undefined";
  if (x === null) return "null";
  if (x === true) return "boolean";
  if (x === false) return "boolean";
  if (x === Number.NaN) return "NaN";
  if (typeof x === "number") return "number";
  if (typeof x === "string") return "string";
  if (typeof x === "function") return "function";
  if (typeof x === "object") {
    if (Array.isArray(x)) return "array";
    if (x.constructor && x.constructor.name) return x.constructor.name;
    return "object";
  }
}

/**
 * @param {any} x
 */
export function typeOfP(x) {
  return new Proxy(
    {},
    {
      get(target, propKey, receiver) {
        // console.log('get typeofP', propKey, receiver, target);
        switch (propKey) {
          case "isString":
            return typeof x === "string";
          case "isNumber":
            return typeof x === "number";
          case "isBoolean":
            return typeof x === "boolean";
          case "isArray":
            return Array.isArray(x);
          case "isFunction":
            return typeof x === "function";
          case "isObject":
            return (
              typeof x === "object" &&
              (!x.constructor || x.constructor.name === "Object")
            );
          case "isUndefined":
            return typeof x === void 0;
          case "isNull":
            return x === null;
          case "isNaN":
            return Number.isNaN(x);
          case "isSymbol":
            return x.constructor?.name === "Symbol";
          case "isDate":
            return x instanceof Date;
          case "isRegExp":
            return x instanceof RegExp;
          default:
          case "class":
            return x === null
              ? "null"
              : x === void 0
                ? "undefined"
                : x.constructor && x.constructor.name;
        }
      },
    },
  );
}

export function getVisibility() {
  const { readyState, visibilityState } = document;
  return {
    readyState,
    visibilityState,
    visible: visibilityState === "visible" || readyState === "interactive",
  };
}

export let visibilityState = $state(getVisibility());

/** Away for longer than this and the page is reloaded on return: a phone that
 *  slept usually comes back with a dead socket that never reconnects. */
export const RELOAD_AFTER_HIDDEN_MS = 5 * 60_000;

/** After an hour away even an editor or an open dialog reloads: changes made
 *  elsewhere outweigh the unsaved draft. */
export const RELOAD_AFTER_LONG_HIDDEN_MS = 60 * 60_000;

/**
 * Whether coming back to the page should reload it instead of reusing the
 * likely dead connection.
 * @param {number} lastVisible when the page was last on screen
 * @param {number} [now]
 */
export function reloadOnReturn(lastVisible, now = Date.now()) {
  return now - lastVisible > RELOAD_AFTER_HIDDEN_MS;
}

/**
 * The long-absence override: reload even pages that normally keep their
 * in-memory state (editors, dialogs, the layout sheet).
 * @param {number} lastVisible when the page was last on screen
 * @param {number} [now]
 */
export function reloadOnLongReturn(lastVisible, now = Date.now()) {
  return now - lastVisible > RELOAD_AFTER_LONG_HIDDEN_MS;
}

/** Pages whose editors live in memory until Save. */
const EDITOR_ROUTES = [
  "/config",
  "/tool",
  "/templates",
  "/plugins",
  "/setup",
  "/server",
  "/admin",
];

/** The route the app is on: the hash route when there is one (the app is a
 *  hash SPA in production), else the pathname. */
export function routePath(pathname = location.pathname, hash = location.hash) {
  return hash && hash.startsWith("#/") ? hash.slice(1) : pathname;
}

/**
 * A config page keeps its editor values in memory until Save, so the page must
 * not reload under the user there. The deployed app lives under a base
 * (`/ihome`), so the route can follow one path segment.
 * @param {string} [path]
 */
export function onEditorPage(path = routePath()) {
  const route = path.replace(/\/+$/, "");
  return EDITOR_ROUTES.some(
    (prefix) =>
      route === prefix ||
      route.endsWith(prefix) ||
      route.includes(`${prefix}/`),
  );
}

/** The display's view routes: the layout and its pages. */
export function onDisplayRoute(path = routePath()) {
  const route = String(path ?? "").replace(/\/+$/, "") || "/";
  return (
    route === "/" ||
    route === "/layout" ||
    route.startsWith("/layout/") ||
    route.includes("/p/")
  );
}

/** True while a surface that must survive a reload is open: a modal, the cog
 *  menu, or the layout editor. */
export function overlaysOpen() {
  if (typeof document === "undefined" || !document.querySelector) return false;
  return !!document.querySelector(
    '[role="dialog"], .cog-menu .menu-panel, .sheet',
  );
}

/** Only the display's view mode may reload itself: config pages, edit mode,
 *  dialogs and the cog menu all hold in-memory state. */
export function canReload(path = routePath(), overlay = overlaysOpen()) {
  return onDisplayRoute(path) && !overlay;
}

export const currentTime = new SvelteDate();

/**
 * @param {number | Date} age
 */
export function ageString(age) {
  if (age instanceof Date) age = age.getTime();
  if (typeof age !== "number" || isNaN(age)) return "";
  if (age < 0) age = Date.now() + age;
  // if (age < 1000) return `${age}ms`;
  if (age < 4000) return `now`;
  if (age < 60 * 1000) return `${Math.round(age / 1000)}s`;
  if (age < 60 * 60 * 1000) return `${Math.round(age / (60 * 1000))}m`;
  if (age < 24 * 60 * 60 * 1000)
    return `${Math.round(age / (60 * 60 * 1000))}h`;
  return `${Math.round(age / (24 * 60 * 60 * 1000))}d`;
}

/**
 * @param {any} item
 */
export function niceJson(item, tabsize = 2) {
  if (item === undefined) return "undefined";
  return JSON.stringify(item, null, tabsize);
}

// @ts-ignore
const _SvelteDate = SvelteDate.prototype;
const _Date = Date.prototype;

// @ts-ignore
if (!Date.hasOwnProperty("age"))
  // @ts-ignore
  _Date.age = function (age) {
    if (age instanceof Date) age = age.getTime();
    if (typeof age !== "number" || isNaN(age)) return NaN;
    const now = this.getTime();
    if (age < 0) age = now + age;
    else age = age > now ? age - now : now - age;
    return age;
  };
// @ts-ignore
if (!Date.hasOwnProperty("ageString"))
  // @ts-ignore
  _Date.ageString = function (oage) {
    // console.log ('fAgeString', this.constructor.name, !!this.age, oage);
    if (oage instanceof Date) oage = oage.getTime();
    // @ts-ignore
    else if (typeof oage !== "number" || isNaN(oage))
      oage = this.age(Date.now());
    // @ts-ignore
    return typeof this.age !== "function"
      ? ageString(oage)
      : ageString(this.age(oage));
  };

/**
 * @param {any} obj
 * @param {string} name
 */
export function getSelector(obj, name) {
  if (!name || !obj) return null;
  let data = obj;
  for (let spath of name.split(".")) {
    if (!data || !spath) break;
    data = data[spath];
  }
  return data;
}

const APPSTORAGE = Symbol("APPSTORAGE");

/** The browser settings shared by the SPA and every iPlugin tool. */
export const APP_STORAGE_OPTIONS = [
  ["hostPort", { init: "" }],
  // Explicit admin page base (Docker port mappings, reverse proxies, or a
  // preferred Admin start page). Empty derives it like before.
  ["adminUrl", { init: "" }],
  ["namespace", { init: "ihome.0" }],
  // Per-instance browser cache of the shared settings document: the PIN, the
  // pencil lock and the PIN bypass. The broker's document wins once loaded.
  ["pinCache", { init: {} }],
  // Per-instance personal access token remembered from a user link.
  ["userTokens", { init: {} }],
  // Per-instance local `?user=` selection remembered for shortcuts.
  ["localUsers", { init: {} }],
  // The iobroker.pro fallback (transport.ts).
  ["cloudFallback", { init: false }],
  ["cloudHost", { init: "iobroker.pro" }],
  { prefix: "__VISUAL__:" },
];

function buildStorage(options) {
  const values = [];
  let config = {};
  for (const opt of options) {
    if (Array.isArray(opt)) values.push(opt);
    else if (opt && typeof opt === "object") config = { ...config, ...opt };
  }
  return createReactiveStorage(values, config);
}

let storage = $state(createReactiveStorage());
let storageInitialized = false;

/**
 * Accepts any number of item definitions (tuples) plus an optional trailing
 * config object, and forwards them to createReactiveStorage(values, config).
 * @param {any[]} options
 */
export function defineStorage(...options) {
  storage = buildStorage(options);
  storageInitialized = true;
  return setContext(APPSTORAGE, storage);
}

/**
 * The module-level storage for code outside a component (iPlugin tools): the
 * SPA provides its instance through context, an iPlugin has none.
 */
export function initAppStorage() {
  if (!storageInitialized) {
    storage = buildStorage(APP_STORAGE_OPTIONS);
    storageInitialized = true;
  }
  return storage;
}

export function getStorage() {
  return getContext(APPSTORAGE) ?? initAppStorage();
}
