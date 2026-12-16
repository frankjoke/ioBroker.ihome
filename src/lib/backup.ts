// SPA client for the adapter's backup command: export, preview, apply and the
// mandatory client-side pre-restore safety download.

import type { BackupPart, BackupPreview } from "#adapter/backup-model.ts";
import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
import { downloadJson } from "#lib/utils/download.ts";

export const BACKUP_TIMEOUT_MS = 120_000;

export type ApplyReply =
  | {
      ok: true;
      applied: BackupPart[];
      warnings: string[];
      restartRequired: boolean;
    }
  | { ok: false; error: string; applied: BackupPart[] };

export interface BackupFlowIO {
  export: () => Promise<{ backup: unknown; fileName: string }>;
  apply: (backup: unknown, parts: BackupPart[]) => Promise<ApplyReply>;
  download: (fileName: string, text: string) => void;
}

function timestamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export function backupFileName(
  namespace: string,
  now: Date = new Date(),
): string {
  return `ihome-backup-${namespace}-${timestamp(now)}.json`;
}

export function parseBackupFile(
  text: string,
): { backup: unknown } | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: "The backup file is not valid JSON." };
  }
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return { error: "The backup file must contain a JSON object." };
  }
  const record = value as Record<string, unknown>;
  if (record.format !== "ihome-backup") {
    return {
      error: 'Not an iHome backup (format must be "ihome-backup").',
    };
  }
  if (record.version !== 1) {
    return {
      error: `Unsupported backup version: ${String(record.version)}.`,
    };
  }
  return { backup: value };
}

function requireConnected(): void {
  if (!ioBroker.connected) throw new Error("Not connected to ioBroker.");
}

async function sendCommand(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  requireConnected();
  const reply = await ioBroker.sendTo(
    ioBroker.namespace,
    "backup",
    payload,
    BACKUP_TIMEOUT_MS,
  );
  if (!reply || typeof reply !== "object") {
    throw new Error("No reply from the iHome adapter.");
  }
  return reply as Record<string, unknown>;
}

function errorText(reply: Record<string, unknown>): string {
  return typeof reply.error === "string" && reply.error
    ? reply.error
    : "The backup command failed.";
}

export async function exportBackup(): Promise<{
  backup: unknown;
  fileName: string;
}> {
  const reply = await sendCommand({ action: "export" });
  if (reply.ok !== true) throw new Error(errorText(reply));
  if (reply.backup == null) throw new Error("The adapter returned no backup.");
  return {
    backup: reply.backup,
    fileName:
      typeof reply.fileName === "string" && reply.fileName
        ? reply.fileName
        : backupFileName(ioBroker.namespace || "ihome.0"),
  };
}

export async function previewBackup(
  backup: unknown,
  parts?: BackupPart[],
): Promise<BackupPreview> {
  const reply = await sendCommand({
    action: "preview",
    backup,
    ...(parts ? { parts } : {}),
  });
  if (reply.ok !== true) throw new Error(errorText(reply));
  if (!reply.preview || typeof reply.preview !== "object") {
    throw new Error("The adapter returned no preview.");
  }
  return reply.preview as BackupPreview;
}

export async function applyBackup(
  backup: unknown,
  parts: BackupPart[],
): Promise<ApplyReply> {
  const reply = await sendCommand({ action: "apply", backup, parts });
  if (reply.ok === true) {
    return {
      ok: true,
      applied: Array.isArray(reply.applied)
        ? (reply.applied as BackupPart[])
        : parts,
      warnings: Array.isArray(reply.warnings)
        ? (reply.warnings as string[])
        : [],
      restartRequired: reply.restartRequired === true,
    };
  }
  if (reply.ok === false) {
    return {
      ok: false,
      error: errorText(reply),
      applied: Array.isArray(reply.applied)
        ? (reply.applied as BackupPart[])
        : [],
    };
  }
  throw new Error("The adapter returned an invalid reply.");
}

export async function restoreWithSafetyBackup(
  backup: unknown,
  parts: BackupPart[],
  io: BackupFlowIO = {
    export: exportBackup,
    apply: applyBackup,
    download: (fileName, text) => downloadJson(fileName, text),
  },
): Promise<ApplyReply> {
  if (parts.length === 0) throw new Error("Select at least one part.");
  const safety = await io.export();
  io.download(safety.fileName, JSON.stringify(safety.backup));
  return await io.apply(backup, parts);
}
