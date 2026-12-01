<script lang="ts">
  import { onMount } from "svelte";
  import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
  import {
    defaultKeymap,
    history,
    historyKeymap,
    indentWithTab,
    toggleComment,
  } from "@codemirror/commands";
  import { javascript } from "@codemirror/lang-javascript";
  import {
    bracketMatching,
    defaultHighlightStyle,
    syntaxHighlighting,
  } from "@codemirror/language";
  import { EditorState } from "@codemirror/state";
  import {
    EditorView,
    drawSelection,
    highlightActiveLine,
    keymap,
    placeholder as cmPlaceholder,
  } from "@codemirror/view";

  /**
   * The Workbench's CodeMirror surface for `CodeField`. The shared field keeps
   * its toolbar, validation and hints; this replaces only the textarea, so the
   * SPA pages stay on the plain editor until they are cut over.
   */
  let {
    code,
    onchange,
    mode = "expression",
    placeholder = "",
    label,
    minRows = 2,
    onfocus,
    onmenu,
  }: {
    code: string;
    onchange: (code: string) => void;
    mode?: "expression" | "statements";
    placeholder?: string;
    label: string;
    minRows?: number;
    onfocus?: () => void;
    /** Right-click or long-press: open the owner's action menu at x/y. */
    onmenu?: (x: number, y: number) => void;
  } = $props();

  let host = $state<HTMLDivElement>();
  let view: EditorView | null = null;
  // svelte-ignore state_referenced_locally
  let lastEmitted = code;
  /** The caret captured before a toolbar button takes focus. */
  let remembered: { from: number; to: number } | null = null;

  const theme = EditorView.theme({
    "&": {
      backgroundColor: "var(--surface-container-low)",
      color: "var(--text-color)",
      border: "1px solid var(--border-color)",
      borderRadius: "var(--border-radius-sm, 6px)",
    },
    "&.cm-focused": {
      outline: "1px solid var(--primary-color)",
      outlineOffset: "-1px",
    },
    ".cm-scroller": {
      fontFamily: "var(--font-family)",
      fontSize: "var(--body-sm)",
      lineHeight: "1.5",
      maxHeight: "22rem",
      overflow: "auto",
    },
    ".cm-content": {
      padding: "0.35rem 0.5rem",
      caretColor: "var(--text-color)",
    },
    ".cm-gutters": { display: "none" },
    ".cm-placeholder": { color: "var(--text-muted)" },
  });

  function buildState(): EditorState {
    return EditorState.create({
      doc: code,
      extensions: [
        history(),
        drawSelection(),
        highlightActiveLine(),
        bracketMatching(),
        closeBrackets(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        javascript(),
        cmPlaceholder(placeholder),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.lineWrapping,
        theme,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const text = update.state.doc.toString();
          lastEmitted = text;
          onchange(text);
        }),
        EditorView.domEventHandlers({
          contextmenu: (event) => {
            event.preventDefault();
            onmenu?.(event.clientX, event.clientY);
            return true;
          },
          focus: () => {
            onfocus?.();
            return false;
          },
        }),
      ],
    });
  }

  export function rememberSelection(): void {
    remember();
  }

  function remember(): void {
    if (!view) return;
    const main = view.state.selection.main;
    remembered = view.hasFocus ? { from: main.from, to: main.to } : null;
  }

  export function insert(text: string): void {
    if (!view) {
      onchange(code + text);
      return;
    }
    const length = view.state.doc.length;
    const target = remembered ?? { from: length, to: length };
    remembered = null;
    view.dispatch({
      changes: { from: target.from, to: target.to, insert: text },
      selection: { anchor: target.from + text.length },
    });
    view.focus();
  }

  export function focusEditor(): void {
    view?.focus();
  }

  export function toggleCommentSelection(): void {
    if (!view) return;
    toggleComment(view);
    view.focus();
  }

  /** A long tap opens the same menu; a drag cancels it (text selection). */
  let longPress: ReturnType<typeof setTimeout> | null = null;
  let pressAt = { x: 0, y: 0 };

  function cancelLongPress(): void {
    if (longPress) clearTimeout(longPress);
    longPress = null;
  }

  onMount(() => {
    if (!host) return;
    view = new EditorView({ state: buildState(), parent: host });

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      cancelLongPress();
      pressAt = { x: event.clientX, y: event.clientY };
      longPress = setTimeout(() => {
        longPress = null;
        // The native selection menu would race ours; drop the selection.
        globalThis.getSelection()?.removeAllRanges();
        onmenu?.(pressAt.x, pressAt.y);
      }, 550);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!longPress) return;
      if (
        Math.abs(event.clientX - pressAt.x) > 10 ||
        Math.abs(event.clientY - pressAt.y) > 10
      ) {
        cancelLongPress();
      }
    };
    host.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", cancelLongPress);
    window.addEventListener("pointercancel", cancelLongPress);

    return () => {
      cancelLongPress();
      host?.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", cancelLongPress);
      window.removeEventListener("pointercancel", cancelLongPress);
      view?.destroy();
      view = null;
    };
  });

  // The parent may replace the code (a template example, a reset): mirror it
  // into the editor without echoing it back through onchange.
  $effect(() => {
    const next = code;
    if (!view || next === lastEmitted) return;
    if (view.state.doc.toString() === next) {
      lastEmitted = next;
      return;
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
    });
    lastEmitted = next;
  });
</script>

<div
  bind:this={host}
  class="cm-host"
  class:multiline={mode === "statements"}
  style={`--cm-min-rows:${Math.max(1, minRows)}`}
  aria-label={label}
></div>

<style>
  .cm-host {
    min-height: calc(var(--cm-min-rows) * 1.55rem + 0.7rem);
  }
</style>
