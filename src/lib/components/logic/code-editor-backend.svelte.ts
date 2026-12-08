/**
 * The editing surface inside `CodeField`. The shared field renders its chrome
 * (inserts, validation, hints) around whichever surface is registered here, so
 * a tool can swap in a richer editor without the shared component importing it.
 */
export interface CodeEditorHandle {
  /** Record the caret before a toolbar button takes focus. */
  rememberSelection: () => void;
  /** Insert at the remembered caret (or append when the field never had focus). */
  insert: (text: string, selection?: { from: number; to: number }) => void;
  focusEditor: () => void;
  toggleCommentSelection: () => void;
  /** Re-indent the document (JSON and JS/statements). */
  formatCode: () => void;
}

/** A Svelte component that exports the `CodeEditorHandle` methods. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let backend = $state<any>(null);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function setCodeEditorBackend(component: any): void {
  backend = component;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getCodeEditorBackend(): any {
  return backend;
}
