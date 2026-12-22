// The iHome user list document (instance.config.userList). Same registry
// pattern as logics/pages: ensure the state, refuse to overwrite an unreadable
// document, mirror remote changes and write whole documents.
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { configId } from "#lib/config/config-id.ts";
import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
import { getSettings, initSettings } from "#lib/stores/settings.svelte.ts";
import {
  generateToken,
  parseUserList,
  seedUserDocument,
  USER_LIST_VERSION,
  userListProblem,
  type IhomeUser,
  type UserListDocument,
} from "#lib/config/users.ts";

export const userListId = () => configId("userList", ioBroker.namespace);

const emptyDocument = (): UserListDocument => ({
  version: USER_LIST_VERSION,
  updatedAt: 0,
  users: [],
});

let document = $state<UserListDocument>(emptyDocument());
let loadKind = $state<"pending" | "absent" | "loaded" | "unreadable">(
  "pending",
);
let saveFailed = $state(false);
let initPromise: Promise<void> | null = null;
let lastSent: string | null = null;

export function getUserList(): UserListDocument {
  return document;
}

export function getUsersLoadKind(): typeof loadKind {
  return loadKind;
}

export function usersSaveFailed(): boolean {
  return saveFailed;
}

export function isUsersWritable(): boolean {
  return loadKind === "loaded" || loadKind === "absent";
}

async function ensureUsersObject() {
  const obj = await ioBroker.getObject(userListId());
  if (!obj) {
    await ioBroker.emitAsync("setObject", userListId(), {
      type: "state",
      common: {
        name: "iHome user list",
        type: "string",
        role: "text.json",
        read: true,
        write: true,
      },
      native: {},
    });
  }
}

async function writeDocument(doc: UserListDocument): Promise<boolean> {
  if (!ioBroker.connected) {
    saveFailed = true;
    return false;
  }
  const snapshot = JSON.stringify(doc);
  lastSent = snapshot;
  try {
    await ioBroker.setState(userListId(), snapshot);
    document = doc;
    saveFailed = false;
    return true;
  } catch (error) {
    saveFailed = true;
    console.error("save users:", error);
    return false;
  }
}

export function initUsers(): Promise<void> {
  registerProgramStateId(userListId());
  if (!initPromise) {
    initPromise = (async () => {
      const until = Date.now() + 10_000;
      while (!ioBroker.connected && Date.now() < until) {
        await ioBroker.wait(200);
      }
      try {
        await ensureUsersObject();
      } catch (error) {
        console.error("initUsers ensureUsersObject:", error);
      }
      try {
        await initSettings();
      } catch {
        /* fall back to no migrated PIN */
      }
      let st = await ioBroker.getState(userListId(), true);
      if (!st) {
        await ioBroker.wait(300);
        st = await ioBroker.getState(userListId(), true);
      }
      if (!st) {
        const seeded = seedUserDocument(
          getSettings().pin,
          Date.now(),
          generateToken(),
        );
        if (await writeDocument(seeded)) loadKind = "loaded";
        st = await ioBroker.getState(userListId(), true);
        if (!st) {
          loadKind = "absent";
          initPromise = null;
          return;
        }
      }
      st.onUpdate = (_cl: unknown, state: { val?: unknown }) => {
        const raw = state?.val;
        if (raw != null && raw !== "") {
          const parsed = parseUserList(raw);
          if (!parsed) {
            loadKind = "unreadable";
            return true;
          }
          const asString = JSON.stringify(parsed);
          if (lastSent !== null && lastSent === asString) return true;
          document = parsed;
          loadKind = "loaded";
          saveFailed = false;
          return true;
        }
        return true;
      };
      if (st.value == null || st.value === "") {
        const seeded = seedUserDocument(
          getSettings().pin,
          Date.now(),
          generateToken(),
        );
        if (await writeDocument(seeded)) {
          document = seeded;
          loadKind = "loaded";
        } else loadKind = "absent";
        return;
      }
      const parsed = parseUserList(st.value);
      if (parsed) {
        document = parsed;
        loadKind = "loaded";
      } else {
        loadKind = "unreadable";
        console.error(
          "userList is unreadable — leaving it untouched rather than overwriting it",
        );
      }
    })().catch((error) => {
      console.error("initUsers:", error);
      initPromise = null;
    });
  }
  return initPromise;
}

/** The single write path: validate, stamp and save the whole user list. */
export async function commitUsers(users: IhomeUser[]): Promise<boolean> {
  if (!isUsersWritable()) {
    saveFailed = true;
    return false;
  }
  const next: UserListDocument = {
    version: USER_LIST_VERSION,
    updatedAt: Date.now(),
    users: $state.snapshot(users) as IhomeUser[],
  };
  if (userListProblem(next)) {
    saveFailed = true;
    return false;
  }
  const ok = await writeDocument(next);
  if (ok) loadKind = "loaded";
  return ok;
}
