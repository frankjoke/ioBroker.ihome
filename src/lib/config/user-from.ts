import { userStateFrom } from "#lib/config/users.ts";

let activeUserName = "";
let activeBrokerUser = "";
let activeBrokerPassword = "";

export function setActiveUserName(
  name: string,
  brokerUser?: string,
  brokerPassword?: string,
): void {
  activeUserName = String(name ?? "").trim();
  activeBrokerUser = String(brokerUser ?? "").trim();
  activeBrokerPassword = String(brokerPassword ?? "");
}

export function currentStateFrom(namespace: string): string {
  return userStateFrom(namespace, activeUserName);
}

export function currentBrokerAuth(): { user?: string; password?: string } {
  return activeBrokerUser && activeBrokerPassword
    ? { user: activeBrokerUser, password: activeBrokerPassword }
    : {};
}
