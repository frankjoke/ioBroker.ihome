import { endpointArray, normalizeHttpInPath } from "./http-in-endpoints.ts";

/** Accepts raw text or a JSON body with common webhook payload fields. */
export const USER_MESSAGE_TRANSFORM = `(() => {
  let v = value;
  if (typeof v === "string") {
    const t = v.trim();
    if (t.startsWith("{")) { try { v = JSON.parse(t); } catch {} }
  }
  if (v && typeof v === "object") {
    if (v.message !== undefined) return String(v.message).trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (v.value1 !== undefined) return String(v.value1).trim();
    if (v.event !== undefined) return String(v.event).trim();
    return JSON.stringify(v);
  }
  return String(v ?? "").trim();
})()`;

export function userWebhookPath(userName: string): string {
  return `message-${String(userName ?? "").trim()}`;
}

export function userWebhookState(namespace: string, userName: string): string {
  const ns = String(namespace ?? "").trim() || "ihome.0";
  return `${ns}.user.${String(userName ?? "").trim()}.message`;
}

function record(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export interface UserWebhookEndpointPlan {
  endpoints: unknown[];
  token: string;
  changed: boolean;
  created: boolean;
}

/** Ensure one `message-<name>` endpoint exists with its own token. */
export function ensureUserWebhookEndpoint(
  rawEndpoints: unknown,
  options: {
    userName: string;
    namespace: string;
    createToken: () => string;
  },
): UserWebhookEndpointPlan {
  const endpoints = endpointArray(rawEndpoints);
  const path = normalizeHttpInPath(userWebhookPath(options.userName));
  const index = endpoints.findIndex((entry) => {
    if (!record(entry) || typeof entry.path !== "string") return false;
    return normalizeHttpInPath(entry.path) === path;
  });
  if (index >= 0 && record(endpoints[index])) {
    const row = endpoints[index] as Record<string, unknown>;
    const existing = typeof row.token === "string" ? row.token.trim() : "";
    if (existing) {
      return { endpoints, token: existing, changed: false, created: false };
    }
    const token = options.createToken();
    const next = [...endpoints];
    next[index] = { ...row, token };
    return { endpoints: next, token, changed: true, created: false };
  }
  const token = options.createToken();
  const next = [
    ...endpoints,
    {
      path: userWebhookPath(options.userName),
      method: "POST",
      enabled: true,
      reply: "ok",
      token,
      targets: [
        {
          state: userWebhookState(options.namespace, options.userName),
          name: `${options.userName} message`,
          type: "string",
          role: "text",
          value: "$",
          transform: USER_MESSAGE_TRANSFORM,
        },
      ],
    },
  ];
  return { endpoints: next, token, changed: true, created: true };
}
