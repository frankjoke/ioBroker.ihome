// The logic document (instance.config.logicList), edited by the SPA and run by
// the adapter. Same registry pattern as pages/templates: a debounced
// whole-document write, a load kind that refuses to overwrite an unreadable
// document, and an echo guard for our own write.
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { configId } from "#lib/config/config-id.ts";
import {
  parseLogicDocument,
  validateLogicDocument,
  type Issue,
} from "#logic/validate.ts";
import type { LogicDocument } from "#logic/types.ts";
import { toStatementBodies } from "#logic/function-bodies.ts";
import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
import { getVariables } from "#lib/stores/variables.svelte.ts";

export const logicListId = () => configId("logicList", ioBroker.namespace);

const emptyDocument = (): LogicDocument => ({ version: 3, logics: [] });

let logicDocument = $state<LogicDocument>(emptyDocument());
let loadKind = $state<"pending" | "absent" | "loaded" | "unreadable">(
  "pending",
);
let saveFailed = $state(false);
let initPromise: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastSent: string | null = null;
/** Validation issues of the document in hand; errors block the write unless
 *  the saved document is already invalid (then editing must stay possible). */
let issues = $state<Issue[]>([]);
let savedHasErrors = false;

export function getLogicDocument(): LogicDocument {
  return logicDocument;
}

export function logicsLoadKind(): typeof loadKind {
  return loadKind;
}

export function logicSaveFailed(): boolean {
  return saveFailed;
}

export function logicIssues(): Issue[] {
  return issues;
}

/** True while the document in hand has errors, so nothing is persisted. */
export function logicBlocked(): boolean {
  return issues.some((issue) => issue.severity === "error");
}

/** False until the document was read, and false for an unreadable one. */
export function isLogicsWritable(): boolean {
  return loadKind === "loaded" || loadKind === "absent";
}

async function ensureLogicsObject() {
  const obj = await ioBroker.getObject(logicListId());
  if (!obj) {
    await ioBroker.emitAsync("setObject", logicListId(), {
      type: "state",
      common: {
        name: "iHome logic documents",
        type: "string",
        role: "text.json",
        read: true,
        write: true,
      },
      native: {},
    });
  }
}

/** The one write. Returns false when the document may not be written. */
async function writeLogicsNow(): Promise<boolean> {
  // The document may have changed under us (a newer version from another
  // client, an unreadable one); never overwrite what we cannot read.
  if (!isLogicsWritable()) {
    saveFailed = true;
    return false;
  }
  const snapshot = JSON.stringify(logicDocument);
  const doc = parseLogicDocument(snapshot);
  if (!doc) {
    saveFailed = true;
    return false;
  }
  issues = validateLogicDocument(doc, {
    variables: getVariables().map((variable) => variable.name),
  });
  const hasErrors = issues.some((issue) => issue.severity === "error");
  // A saved document that is already invalid must stay editable: blocking
  // every write makes a broken logic impossible to disable or repair.
  if (hasErrors && !savedHasErrors) return false;
  // A disconnected socket resolves without sending; never report success.
  if (!ioBroker.connected) {
    saveFailed = true;
    return false;
  }
  lastSent = snapshot;
  try {
    await ioBroker.setState(logicListId(), snapshot);
    saveFailed = false;
    savedHasErrors = hasErrors;
    return true;
  } catch (e) {
    saveFailed = true;
    console.error("save logics:", e);
    return false;
  }
}

export function saveLogics(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void writeLogicsNow();
  }, 250);
}

/** Write a pending change now. A caller that leaves the page (template apply
 *  navigates away) must await this, or the iframe dies with the timer. */
export async function flushLogics(): Promise<boolean> {
  if (!saveTimer) return true;
  clearTimeout(saveTimer);
  saveTimer = null;
  return await writeLogicsNow();
}

/** The editor's only write path; refuses while the document is unreadable. */
export function commitLogics(next: LogicDocument): boolean {
  if (!isLogicsWritable()) {
    console.error(
      "logicList is not readable (no successful load) — the change was not saved",
    );
    return false;
  }
  logicDocument = next;
  issues = validateLogicDocument(next, {
    variables: getVariables().map((variable) => variable.name),
  });
  saveLogics();
  return isLogicsWritable();
}

/** Load the document; an absent one is a valid empty document. */
export function initLogics(): Promise<void> {
  // Subscribed so a write from another tab/tool reaches this store's onUpdate.
  registerProgramStateId(logicListId());
  if (!initPromise) {
    initPromise = (async () => {
      const until = Date.now() + 10_000;
      while (!ioBroker.connected && Date.now() < until) {
        await ioBroker.wait(200);
      }
      try {
        await ensureLogicsObject();
      } catch (e) {
        console.error("initLogics ensureLogicsObject:", e);
      }
      const st = await ioBroker.getState(logicListId(), true);
      if (!st) {
        loadKind = "absent";
        initPromise = null;
        return;
      }
      st.onUpdate = (_cl: unknown, state: { val?: unknown }) => {
        const parsed = parseLogicDocument(state?.val);
        if (!parsed) {
          // A newer or broken document arrived after load: stop writing.
          if (state?.val != null && state.val !== "") {
            loadKind = "unreadable";
            if (saveTimer) {
              clearTimeout(saveTimer);
              saveTimer = null;
            }
          }
          return true;
        }
        const doc = toStatementBodies(parsed);
        const asString = JSON.stringify(doc);
        if (lastSent !== null && lastSent === asString) return true;
        logicDocument = doc;
        issues = validateLogicDocument(doc, {
          variables: getVariables().map((variable) => variable.name),
        });
        savedHasErrors = issues.some((issue) => issue.severity === "error");
        loadKind = "loaded";
        return true;
      };
      const parsed = parseLogicDocument(st.value);
      if (parsed) {
        loadKind = "loaded";
        const doc = toStatementBodies(parsed);
        logicDocument = doc;
        issues = validateLogicDocument(doc, {
          variables: getVariables().map((variable) => variable.name),
        });
        savedHasErrors = issues.some((issue) => issue.severity === "error");
      } else if (st.value != null && st.value !== "") {
        loadKind = "unreadable";
        console.error(
          "logicList is unreadable — leaving it untouched rather than overwriting it",
        );
      } else {
        loadKind = "absent";
      }
    })().catch((e) => {
      console.error("initLogics:", e);
      initPromise = null;
    });
  }
  return initPromise;
}

/** Re-read the document after the adapter writes it (e.g. a collection install). */
export async function reloadLogics(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  initPromise = null;
  await initLogics();
}
