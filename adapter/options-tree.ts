/** Object marker that identifies the shared options root device. */
export const OPTIONS_MARKER = "ihomeOptions";

/**
 * Whether an id belongs to the shared options tree: the object itself or one
 * of its ancestors is the marked root device.
 */
export async function isOptionTreeMember(
  id: string,
  getObject: (id: string) => Promise<Record<string, any> | null | undefined>,
): Promise<boolean> {
  const trimmed = String(id ?? "").trim();
  if (!trimmed || trimmed.startsWith(".") || trimmed.endsWith(".")) {
    return false;
  }
  const parts = trimmed.split(".");
  for (let count = parts.length; count > 0; count--) {
    const object = await getObject(parts.slice(0, count).join("."));
    if (
      object?.type === "device" &&
      object?.native?.[OPTIONS_MARKER] === true
    ) {
      return true;
    }
  }
  return false;
}
