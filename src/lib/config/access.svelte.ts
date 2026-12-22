// Active iHome user and the UI/config PIN gates. This is UI-level access
// control, not a broker security boundary.
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { sessionClass } from "#lib/config/session-locality.svelte.ts";
import {
  canConfigure,
  resolveIdentity,
  type IhomeUser,
} from "#lib/config/users.ts";
import { derivePin, pinStillValid, type PinDef } from "#lib/config/pin-pattern.ts";
import { setActiveUserName, currentStateFrom as stateFrom } from "#lib/config/user-from.ts";
import { getUserList, initUsers } from "#lib/stores/users.svelte.ts";

interface AccessStorage {
  userTokens?: Record<string, { token?: string }>;
  localUsers?: Record<string, string>;
}

let activeUser = $state<IhomeUser | null>(null);
let denied = $state(false);
let accessReady = $state(false);
let uiUnlocked = $state<string | null>(null);
let configUnlocked = $state<string | null>(null);
let boundStorage: AccessStorage | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let lastUserName = "";
let appliedAuthKey = "";

function brokerAuthKey(): string {
  const user = activeUser?.brokerUser ?? "";
  const password = activeUser?.brokerPassword ?? "";
  return user && password ? `${user}\u0000${password}` : "";
}

export async function initAccess(storage: AccessStorage | any): Promise<void> {
  boundStorage = storage;
  await initUsers();
  refreshAccess();
  accessReady = true;
  if (!timer) {
    timer = setInterval(() => refreshAccess(), 15_000);
  }
}

export function refreshAccess(): void {
  const doc = getUserList();
  const local = !sessionClass().external;
  const ns = ioBroker.namespace || "ihome.0";
  const storedToken = boundStorage?.userTokens?.[ns]?.token ?? "";
  const storedLocalUser = boundStorage?.localUsers?.[ns] ?? "";
  const result = resolveIdentity({
    users: doc.users ?? [],
    search: typeof location !== "undefined" ? location.search : "",
    storedToken,
    storedLocalUser,
    local,
  });
  if (result.tokenToStore && boundStorage) {
    boundStorage.userTokens = {
      ...(boundStorage.userTokens ?? {}),
      [ns]: { token: result.tokenToStore },
    };
  }
  if (result.localUserToStore && boundStorage) {
    boundStorage.localUsers = {
      ...(boundStorage.localUsers ?? {}),
      [ns]: result.localUserToStore,
    };
  }
  const nextName = result.user?.name ?? "";
  if (nextName !== lastUserName) {
    uiUnlocked = null;
    configUnlocked = null;
    lastUserName = nextName;
  }
  activeUser = result.user;
  denied = result.denied;
  setActiveUserName(
    nextName,
    activeUser?.brokerUser,
    activeUser?.brokerPassword,
  );
  const authKey = brokerAuthKey();
  if (authKey !== appliedAuthKey) {
    appliedAuthKey = authKey;
    void (ioBroker as any)
      .connectIOBroker({
        ...((ioBroker as any).connectOptions ?? {}),
        rectreateSocket: true,
      })
      .catch(() => undefined);
  }
  const now = new Date();
  if (
    activeUser?.uiPin &&
    uiUnlocked !== null &&
    !pinStillValid(activeUser.uiPin, uiUnlocked, now)
  )
    uiUnlocked = null;
  if (
    activeUser?.configPin &&
    configUnlocked !== null &&
    !pinStillValid(activeUser.configPin, configUnlocked, now)
  )
    configUnlocked = null;
}

export function getActiveUser(): IhomeUser | null {
  return activeUser;
}

export function isAccessDenied(): boolean {
  return denied;
}

export function isAccessReady(): boolean {
  return accessReady;
}

export function needsUiPin(): boolean {
  return !!activeUser?.uiPin && uiUnlocked === null;
}

export function isUiUnlocked(): boolean {
  return uiUnlocked !== null;
}

export function unlockUi(entry: string): boolean {
  const pin = activeUser?.uiPin;
  if (!pin) {
    uiUnlocked = "";
    return true;
  }
  const current = derivePin(pin, new Date());
  if (!current || current !== entry) return false;
  uiUnlocked = current;
  return true;
}

export function needsConfigPin(): boolean {
  return !!activeUser?.configPin && configUnlocked === null;
}

export function isConfigUnlocked(): boolean {
  return configUnlocked !== null;
}

export function unlockConfig(entry: string): boolean {
  const pin = activeUser?.configPin;
  if (!pin) {
    configUnlocked = "";
    return true;
  }
  const current = derivePin(pin, new Date());
  if (!current || current !== entry) return false;
  configUnlocked = current;
  return true;
}

export function configGateNeeded(): boolean {
  return canConfigure(activeUser) && needsConfigPin();
}

export function currentStateFrom(): string {
  return stateFrom(ioBroker.namespace || "ihome.0");
}

export function currentPin(pin: PinDef | undefined): string | null {
  return pin ? derivePin(pin, new Date()) : null;
}
