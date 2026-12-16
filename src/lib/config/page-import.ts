// Non-destructive page import from an iHome backup: every imported page becomes
// a fresh copy with a new id and an i# suffix; existing pages stay untouched.

import { remapBackupPart } from "#adapter/backup-model.ts";
import { parsePageRegistry } from "#lib/config/pages-ops.ts";
import { slugify } from "#lib/config/slug.ts";
import { newId } from "#lib/utils/ids.ts";
import { deepCopy } from "#lib/utils/json.ts";
import type { Page, PageRegistry } from "#lib/types/display.ts";

export interface ImportedPageSummary {
  sourceTitle: string;
  title: string;
  id: string;
  sections: number;
  tiles: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function importedCopy(source: Page, id: string, title: string): Page {
  const copy = deepCopy(source);
  return {
    ...copy,
    id,
    title,
    groups: (copy.groups ?? []).map((group) => ({
      ...group,
      id: newId(),
      tiles: (group.tiles ?? []).map((tile) => ({
        ...tile,
        id: newId(),
      })),
    })),
  };
}

function maxImportNumber(pages: readonly Page[]): number {
  let max = 0;
  for (const page of pages) {
    const match = /\(i(\d+)\)\s*$/.exec(String(page.title ?? ""));
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}

export function planPageImport(
  current: PageRegistry | null | undefined,
  incoming: readonly Page[],
): { pages: Page[]; added: ImportedPageSummary[] } {
  const existing = current?.pages ?? [];
  const pages = [...existing];
  const usedTitles = new Set(
    existing.map((page) => String(page.title ?? "").trim().toLowerCase()),
  );
  const usedIds = new Set(existing.map((page) => page.id));
  const added: ImportedPageSummary[] = [];
  let next = maxImportNumber(existing) + 1;

  for (const source of incoming) {
    const sourceTitle =
      String(source.title ?? "").trim() || "Page";
    const slug = slugify(sourceTitle) || "page";
    let n = next;
    let title = `${sourceTitle} (i${n})`;
    let id = `${slug}-i${n}`;
    while (usedTitles.has(title.toLowerCase()) || usedIds.has(id)) {
      n += 1;
      title = `${sourceTitle} (i${n})`;
      id = `${slug}-i${n}`;
    }
    next = n + 1;
    const copy = importedCopy(source, id, title);
    pages.push(copy);
    usedTitles.add(title.toLowerCase());
    usedIds.add(id);
    added.push({
      sourceTitle,
      title,
      id,
      sections: copy.groups.length,
      tiles: copy.groups.reduce(
        (count, group) => count + (group.tiles?.length ?? 0),
        0,
      ),
    });
  }
  return { pages, added };
}

export function addImportedPages(
  current: PageRegistry,
  incoming: readonly Page[],
): { registry: PageRegistry; added: ImportedPageSummary[] } {
  const plan = planPageImport(current, incoming);
  return {
    registry: {
      ...current,
      updatedAt: Date.now(),
      pages: plan.pages,
    },
    added: plan.added,
  };
}

/** Validate a backup file and extract its page list, remapped to this instance. */
export function pagesFromBackup(
  backup: unknown,
  targetNamespace: string,
): { pages: Page[] } | { error: string } {
  if (
    !isRecord(backup) ||
    backup.format !== "ihome-backup" ||
    backup.version !== 1
  ) {
    return { error: "Not a version 1 iHome backup." };
  }
  const sourceNamespace = isRecord(backup.source)
    ? backup.source.namespace
    : undefined;
  if (
    typeof sourceNamespace !== "string" ||
    !/^ihome\.\d+$/.test(sourceNamespace)
  ) {
    return { error: "The backup has an invalid source namespace." };
  }
  const parts = backup.parts;
  const ui = isRecord(parts) && isRecord(parts.ui) ? parts.ui : null;
  const documents = ui && isRecord(ui.documents) ? ui.documents : null;
  const pageList = documents ? documents.pageList : undefined;
  if (pageList == null) {
    return { error: "This backup contains no pages to import." };
  }
  let raw: unknown = pageList;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { error: "The backup's page list is invalid." };
    }
  }
  const remapped = remapBackupPart(
    "ui",
    { documents: { pageList: raw } },
    sourceNamespace,
    targetNamespace,
  );
  const value = isRecord(remapped.value) &&
    isRecord(remapped.value.documents)
    ? remapped.value.documents.pageList
    : null;
  const parsed = parsePageRegistry(value);
  if (!parsed) return { error: "The backup's page list is invalid." };
  return { pages: parsed.pages ?? [] };
}
