import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
import { phone } from "#lib/stores/phone.svelte.ts";
import { base64ToUint8Array, pushKeyMatches } from "#lib/push-ops.ts";

const PUBLIC_KEY_STATE = "info.pushPublicKey";

export interface PushStatus {
  supported: boolean;
  permission: "default" | "denied" | "granted" | "unsupported";
  subscribed: boolean;
  busy: boolean;
  error: string;
}

export const push = $state<PushStatus>({
  supported: false,
  permission: "default",
  subscribed: false,
  busy: false,
  error: "",
});

let initialized = false;
let registration: ServiceWorkerRegistration | null = null;

function hasSupport(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof PushManager !== "undefined" &&
    typeof Notification !== "undefined"
  );
}

function publicKey(): string {
  const value = ioBroker.states.get(
    `${ioBroker.namespace}.${PUBLIC_KEY_STATE}`,
  )?.val;
  return typeof value === "string" ? value.trim() : "";
}

/** The public key from the cache, else fetched directly once the connection
 *  exists — a cold app start may run before used states were loaded. */
async function loadedPublicKey(): Promise<string> {
  const key = publicKey();
  if (key) return key;
  if (typeof ioBroker.getState !== "function") return "";
  try {
    const state = await ioBroker.getState(
      `${ioBroker.namespace}.${PUBLIC_KEY_STATE}`,
      true,
    );
    return typeof state?.val === "string" ? state.val.trim() : "";
  } catch {
    return "";
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function serviceWorker(): Promise<ServiceWorkerRegistration> {
  if (registration) return registration;
  registration = await navigator.serviceWorker.ready;
  return registration;
}

async function registerSubscription(
  subscription: PushSubscription,
): Promise<void> {
  const result = (await ioBroker.sendTo(ioBroker.namespace, "push", {
    action: "subscribe",
    deviceId: phone.deviceId,
    name: phone.name,
    subscription: subscription.toJSON(),
  })) as { ok?: boolean; error?: string } | undefined;
  if (!result?.ok) {
    throw new Error(result?.error ?? "The adapter rejected the subscription.");
  }
}

export function initPush(): void {
  if (initialized) return;
  initialized = true;
  push.supported = hasSupport();
  push.permission =
    typeof Notification === "undefined"
      ? "unsupported"
      : (Notification.permission as PushStatus["permission"]);
  registerProgramStateId(`${ioBroker.namespace}.${PUBLIC_KEY_STATE}`);
  if (!push.supported) return;
  void serviceWorker()
    .then(async (reg) => {
      const key = await loadedPublicKey();
      const subscription = await reg.pushManager.getSubscription();
      const matches =
        !!subscription &&
        !!key &&
        pushKeyMatches(subscription.options?.applicationServerKey, key);
      push.subscribed = matches;
      if (matches && Notification.permission === "granted") {
        // Reconcile: the adapter may have lost the record or the browser may
        // have rotated the endpoint while the app was closed.
        await registerSubscription(subscription);
      }
    })
    .catch(() => {
      // The worker is not ready yet; the toggle still works later.
    });
}

export async function enablePush(): Promise<void> {
  if (!push.supported) {
    push.error = "Push is not supported in this browser.";
    return;
  }
  push.busy = true;
  push.error = "";
  try {
    const permission = await Notification.requestPermission();
    push.permission = permission as PushStatus["permission"];
    if (permission !== "granted") {
      push.error =
        permission === "denied"
          ? "Notifications are blocked in the browser settings."
          : "Notification permission was not granted.";
      return;
    }
    const key = publicKey();
    if (!key) {
      push.error = "Push is not configured on the adapter.";
      return;
    }
    const reg = await serviceWorker();
    const existing = await reg.pushManager.getSubscription();
    const usable =
      existing && pushKeyMatches(existing.options?.applicationServerKey, key);
    // A key rotation leaves a subscription bound to the old VAPID key; the
    // browser cannot reuse it, so drop it and create one with the new key.
    if (existing && !usable) await existing.unsubscribe();
    const subscription = usable
      ? existing
      : await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64ToUint8Array(key),
        });
    await registerSubscription(subscription);
    push.subscribed = true;
  } catch (error) {
    push.error = errorText(error);
  } finally {
    push.busy = false;
  }
}

export async function disablePush(): Promise<void> {
  push.busy = true;
  push.error = "";
  try {
    const reg = await serviceWorker();
    const subscription = await reg.pushManager.getSubscription();
    await subscription?.unsubscribe();
    await ioBroker.sendTo(ioBroker.namespace, "push", {
      action: "unsubscribe",
      deviceId: phone.deviceId,
    });
    push.subscribed = false;
  } catch (error) {
    push.error = errorText(error);
  } finally {
    push.busy = false;
  }
}

/** Ask the adapter for a new VAPID pair. Every existing subscription becomes
 *  invalid; the adapter stores the keys and restarts once. */
export async function regeneratePushKeys(): Promise<void> {
  push.busy = true;
  push.error = "";
  try {
    const result = (await ioBroker.sendTo(ioBroker.namespace, "push", {
      action: "regenerate",
      confirm: true,
    })) as { ok?: boolean; error?: string } | undefined;
    if (!result?.ok) {
      throw new Error(result?.error ?? "The adapter rejected the request.");
    }
    push.subscribed = false;
  } catch (error) {
    push.error = errorText(error);
    throw error;
  } finally {
    push.busy = false;
  }
}
