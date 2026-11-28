// How iHome finds its transport. ioBroker's own rule for an app served by a
// web instance is the `_socket/info.js` file next to it — the web adapter
// writes `var socketUrl`, `var socketPath` and `var socketSession` there (all
// empty on a plain local instance, which means "this origin, /socket.io").
//
// The file is parsed, never executed: through iobroker.pro the cloud answers
// that path with a login-redirect stub, and running it would navigate the app
// to the portal. The *presence* of an answer is what tells us a web instance
// is serving this page; its values are a bonus.

import { socketUrlFromHostPort } from "#lib/socket-url.ts";

/** `var <name> = "…";` as the web adapter writes it (single quotes tolerated). */
function declaration(name: string): RegExp {
  return new RegExp(`var\\s+${name}\\s*=\\s*(['"])([^'"]*)\\1\\s*;`);
}

/**
 * The socket info the file declares, or null when it does not. A redirect
 * stub, a 404 body and anything else without both declarations mean "no
 * information" — the caller then treats the page as not web-served.
 */
export function parseSocketInfo(text: string): {
  socketUrl: string;
  socketSession: string;
} | null {
  const url = declaration("socketUrl").exec(String(text ?? ""));
  const session = declaration("socketSession").exec(String(text ?? ""));
  if (!url || !session) return null;
  return { socketUrl: url[2], socketSession: session[2] };
}

/**
 * What the info file told us, or `null` when it did not answer at all. An
 * object — even an empty one — means a web instance served this page, which is
 * the fact the rule table below needs; its values are a bonus.
 */
export type Info = { socketUrl?: string; socketSession?: string } | null;

/** Where the answer comes from, in the order the spec fixes. */
export type Sources = {
  /** `VITE_SOCKET_URL` or `?socket=` — an address the operator pinned. */
  explicit?: string;
  /** The Settings' host:port — also an operator's choice. */
  hostPort?: string;
  origin: string;
  host: string;
  protocol: string;
  info: Info;
};

/** `host:port` without its port — what a bare `:port` socketUrl prefixes. */
function hostnameOf(host: string): string {
  return host.replace(/:\d+$/, "");
}

/**
 * The spec's table, in order:
 * 1. an explicit address (the ws client, exactly as given),
 * 2. the stored `host:port` (the ws client, `…/socket.io`),
 * 3. a page served by a web instance (its own socket.io at the page's origin,
 *    or wherever the info file points, with `key=<session|nokey>`),
 * 4. today's default — the host on the admin port.
 */
export function resolveTransport(sources: Sources): {
  transport: "io2" | "ws";
  url: string;
  query?: string;
} {
  if (sources.explicit) return { transport: "ws", url: sources.explicit };
  const stored = socketUrlFromHostPort(sources.hostPort ?? "");
  if (stored) return { transport: "ws", url: stored };
  if (sources.info) {
    const raw = sources.info.socketUrl ?? "";
    // A bare ":port" keeps the page's protocol and host (iqontrol's rule).
    const url = raw.startsWith(":")
      ? `${sources.protocol}//${hostnameOf(sources.host)}${raw}`
      : raw || sources.origin;
    return {
      transport: "io2",
      url,
      query: `key=${sources.info.socketSession || "nokey"}`,
    };
  }
  const scheme = sources.protocol === "https:" ? "wss" : "ws";
  return {
    transport: "ws",
    url: `${scheme}://${hostnameOf(sources.host)}:8081/socket.io`,
  };
}

/**
 * The operator's explicit admin address as a URL: `host:port`, a
 * protocol-relative `//host`, or a full `http(s)://host[:port][/path]` URL.
 * Returns null for an invalid or non-http(s) value, so the caller can fall
 * back to the derived address.
 */
export function adminUrlBase(value: string, secure: boolean): URL | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
    ? raw
    : raw.startsWith("//")
      ? `${secure ? "https:" : "http:"}${raw}`
      : `${secure ? "https" : "http"}://${raw}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Where the ioBroker admin UI lives: the stored host:port when the operator
 * set one, else the host this app talks to (the live broker URL, then the
 * page) on the admin port 8081 — which is also where the ws socket lives, but
 * not the web adapter that serves this page. The scheme follows an https page
 * or broker, so an https page never embeds a mixed-content http frame.
 *
 * An explicit `adminUrl` wins over all of that. A value starting with a single
 * `/` keeps the derived host:port and changes only the page path/hash, e.g.
 * `/#tab-instances` or `/admin/`. Its hash is the admin start page; a request
 * for Objects/Enums still replaces it with that admin tab.
 */
export function adminPageUrl(sources: {
  hostPort?: string;
  brokerUrl?: string | null;
  cloudHost?: string;
  /** The configured admin port, read from `system.adapter.admin.0`. */
  adminPort?: number;
  /** An operator's full admin address; its hash selects the start page. */
  adminUrl?: string;
  protocol: string;
  host: string;
  tab?: string;
}): string {
  const requestedTab = typeof sources.tab === "string" ? sources.tab : "";
  const tab = /^[a-z-]+$/i.test(requestedTab) ? requestedTab : "overview";
  const brokerUrl = String(sources.brokerUrl ?? "");
  const secure =
    sources.protocol === "https:" || /^(https|wss):/i.test(brokerUrl);
  const derived = derivedAdminPageUrl(sources, tab, secure);
  const rawAdminUrl = String(sources.adminUrl ?? "").trim();
  if (!rawAdminUrl) return derived;
  // A single leading slash is a page address only: keep the derived host:port.
  if (rawAdminUrl.startsWith("/") && !rawAdminUrl.startsWith("//")) {
    return pathOnlyAdminUrl(derived, rawAdminUrl, tab);
  }
  const normalTab = rawAdminUrl.endsWith("/*");
  const overrideValue = normalTab ? rawAdminUrl.slice(0, -1) : rawAdminUrl;
  const override =
    overrideValue === "/" ? null : adminUrlBase(overrideValue, secure);
  if (override) {
    if (normalTab || tab !== "overview" || !override.hash) {
      override.hash = `tab-${tab}`;
    }
    return override.toString();
  }
  return derived;
}

/** The old derivation, without an operator override. */
function derivedAdminPageUrl(
  sources: {
    hostPort?: string;
    brokerUrl?: string | null;
    cloudHost?: string;
    adminPort?: number;
    protocol: string;
    host: string;
  },
  tab: string,
  secure: boolean,
): string {
  const brokerUrl = String(sources.brokerUrl ?? "");
  const hash = `#tab-${tab}`;
  const pageHost = hostnameOf(sources.host).toLowerCase();
  const cloudHost = hostnameOf(
    String(sources.cloudHost ?? "")
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, ""),
  ).toLowerCase();
  // Through iobroker.pro (or another configured cloud host) the admin is
  // proxied under /admin/, not exposed on the socket's :8081.
  if (
    pageHost === "iobroker.pro" ||
    pageHost.endsWith(".iobroker.pro") ||
    (cloudHost && pageHost === cloudHost)
  ) {
    return `${secure ? "https" : "http"}://${pageHost}/admin/index.html${hash}`;
  }
  // A `*.ts.net` page is only reachable through Tailscale, where this
  // installation serves iHome on 443 and admin on its own HTTPS port 8443.
  // The page context beats a stored LAN host:port, which is unreachable away.
  if (pageHost.endsWith(".ts.net")) {
    return `${secure ? "https" : "http"}://${pageHost}:8443/${hash}`;
  }
  const stored = (sources.hostPort ?? "").trim();
  const brokerHost = /^[a-z]+:\/\/([^/]+)/i.exec(brokerUrl)?.[1];
  const port =
    Number.isInteger(sources.adminPort) &&
    (sources.adminPort ?? 0) > 0 &&
    (sources.adminPort ?? 0) < 65536
      ? sources.adminPort
      : 8081;
  const authority =
    stored || `${hostnameOf(brokerHost || sources.host)}:${port}`;
  return `${secure ? "https" : "http"}://${authority}/${hash}`;
}

/**
 * A path-only admin address (`/#tab-instances`, `/admin/`, `/*`): keep the
 * derived host, port and — for a bare hash — the derived path. A real path
 * in the value replaces the derived path; `/*` means the normal Admin tab.
 */
function pathOnlyAdminUrl(derived: string, value: string, tab: string): string {
  const normalTab = value === "/*" || value.endsWith("/*");
  const path = normalTab ? value.slice(0, -1) : value;
  const hashAt = path.indexOf("#");
  const pathPart = hashAt >= 0 ? path.slice(0, hashAt) : path;
  const hashPart = hashAt >= 0 ? path.slice(hashAt) : "";
  const chosenHash =
    normalTab || tab !== "overview" || !hashPart ? `#tab-${tab}` : hashPart;
  try {
    const base = new URL(derived);
    if (pathPart !== "" && pathPart !== "/") {
      const queryAt = pathPart.indexOf("?");
      base.pathname =
        (queryAt >= 0 ? pathPart.slice(0, queryAt) : pathPart) || "/";
      base.search = queryAt >= 0 ? pathPart.slice(queryAt) : "";
    }
    base.hash = chosenHash.slice(1);
    return base.toString();
  } catch {
    return derived;
  }
}

/** A host as something to compare: scheme and path stripped, lower-cased. */
function hostOnly(value: string): string {
  return String(value ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

/**
 * The cloud page for this app: the configured host plus the path the app is
 * already served under, so the jump lands on the same app (`/ihome/`). The
 * host may be given with a scheme; a trailing slash is tolerated. Null when
 * nothing is configured.
 */
export function cloudPageUrl(host: string, pathname: string): string | null {
  const trimmed = String(host ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!trimmed) return null;
  const base = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return `${base}${pathname || "/"}`;
}

/**
 * Whether a failed local connect should hand over to the cloud page. Only
 * when the operator enabled it, named a host, pinned no address of their own
 * (`?socket=` or the stored `host:port` — those are answers, not failures),
 * and is not already looking at the cloud (which would loop).
 */
export function shouldJumpToCloud(sources: {
  enabled: boolean;
  cloudHost: string;
  explicit?: string;
  hostPort?: string;
  pageHost: string;
}): boolean {
  if (!sources.enabled) return false;
  if (sources.explicit || sources.hostPort) return false;
  const target = cloudPageUrl(sources.cloudHost, "/");
  if (!target) return false;
  return hostOnly(target) !== hostOnly(sources.pageHost);
}

/**
 * The cloud's redirect stub. It declares no values, but it *is* a web instance
 * answering — what it says is only "you are not logged in". Kept narrow on
 * purpose: a catch-all static host answers every unknown path with its SPA and
 * a 200, and that must not be mistaken for a web instance (the app would talk
 * to a socket.io server that is not there and stay offline).
 */
function isSocketInfoStub(text: string): boolean {
  return (
    /window\.location\.href\s*=/.test(text) &&
    /\/www\/login|#redirect=/.test(text)
  );
}

/**
 * The same table with the info file fetched. Only two answers count as "a web
 * instance is serving this page": a file that declares the values, or the
 * cloud's login stub. A failed, hung or unrecognisable answer means "not
 * served", i.e. today's ws default — never a stall and never a silent move to
 * the admin port.
 */
export async function resolveConnection(
  sources: Omit<Sources, "info"> & { fetchInfo: () => Promise<string | null> },
): Promise<ReturnType<typeof resolveTransport>> {
  let info: Info = null;
  try {
    const text = await sources.fetchInfo();
    if (text !== null) {
      const parsed = parseSocketInfo(text);
      if (parsed) info = parsed;
      else if (isSocketInfoStub(text)) info = {};
    }
  } catch {
    info = null;
  }
  // `resolveTransport` ignores the extra `fetchInfo` — the answer is `info`.
  return resolveTransport({ ...sources, info });
}
