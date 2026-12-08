<script lang="ts">
  import { onMount } from "svelte";
  import beautify from "js-beautify";
  import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
  import {
    defaultKeymap,
    history,
    historyKeymap,
    indentWithTab,
    toggleComment,
  } from "@codemirror/commands";
  import { javascript } from "@codemirror/lang-javascript";
  import { oneDark } from "@codemirror/theme-one-dark";
  import { indentUnit } from "@codemirror/language";
  import { Compartment } from "@codemirror/state";
  import {
    bracketMatching,
    defaultHighlightStyle,
    HighlightStyle,
    syntaxHighlighting,
  } from "@codemirror/language";
  import { tags as t } from "@lezer/highlight";
  import { EditorState } from "@codemirror/state";
  import {
    EditorView,
    drawSelection,
    highlightActiveLine,
    keymap,
    lineNumbers,
    placeholder as cmPlaceholder,
  } from "@codemirror/view";
  import { getSettings } from "#lib/stores/settings.svelte.ts";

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

  // Interface → Code editor. Values are free-form in the settings document.
  const settings = $derived(getSettings());
  const tabSize = $derived(
    Math.min(8, Math.max(1, Number(settings.codeTabSize) || 2)),
  );
  const showLineNumbers = $derived(settings.codeLineNumbers === true);
  const lineWrap = $derived(settings.codeWrap !== false);
  const oneDarkTheme = $derived(settings.codeColor === "one-dark");
  const codeFont = $derived(
    settings.codeFont === "system"
      ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'
      : '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  );
  const fontSize = $derived(
    settings.codeFontSize === "sm"
      ? 12
      : settings.codeFontSize === "lg"
        ? 15
        : 13,
  );

  const tabComp = new Compartment();
  const gutterComp = new Compartment();
  const wrapComp = new Compartment();
  const themeComp = new Compartment();

  let host = $state<HTMLDivElement>();
  let view: EditorView | null = null;
  // svelte-ignore state_referenced_locally
  let lastEmitted = code;
  /** The caret captured before a toolbar button takes focus. */
  let remembered: { from: number; to: number } | null = null;

  /** The iHome palette: token colours follow the app's light/dark theme. */
  const homeHighlight = HighlightStyle.define([
    {
      tag: [t.keyword, t.controlKeyword, t.moduleKeyword],
      color: "var(--code-keyword)",
    },
    {
      tag: [t.string, t.special(t.string), t.regexp],
      color: "var(--code-string)",
    },
    { tag: [t.number, t.bool, t.null], color: "var(--code-number)" },
    {
      tag: [t.comment, t.lineComment, t.blockComment],
      color: "var(--code-comment)",
      fontStyle: "italic",
    },
    {
      tag: [t.function(t.variableName), t.function(t.propertyName)],
      color: "var(--code-function)",
    },
    {
      tag: [t.typeName, t.className, t.namespace],
      color: "var(--code-string)",
    },
    {
      tag: [t.definition(t.variableName), t.variableName, t.propertyName],
      color: "var(--text-color)",
    },
    {
      tag: [t.operator, t.punctuation, t.separator, t.bracket],
      color: "var(--text-color)",
    },
    { tag: [t.meta, t.annotation], color: "var(--text-muted)" },
  ]);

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
      fontFamily: "var(--cm-font-family)",
      fontVariantLigatures: "contextual",
      fontSize: "var(--cm-font-size, 13px)",
      lineHeight: "1.5",
      maxHeight: "22rem",
      overflow: "auto",
    },
    ".cm-content": {
      padding: "0.35rem 0.5rem",
      caretColor: "var(--text-color)",
      fontWeight: "var(--code-weight, 400)",
    },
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
        syntaxHighlighting(homeHighlight, { fallback: true }),
        javascript(),
        themeComp.of([]),
        tabComp.of([
          EditorState.tabSize.of(tabSize),
          indentUnit.of(" ".repeat(tabSize)),
        ]),
        gutterComp.of(showLineNumbers ? lineNumbers() : []),
        wrapComp.of(lineWrap ? EditorView.lineWrapping : []),
        cmPlaceholder(placeholder),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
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

  export function insert(
    text: string,
    selection?: { from: number; to: number },
  ): void {
    if (!view) {
      onchange(code + text);
      return;
    }
    const length = view.state.doc.length;
    const target = remembered ?? { from: length, to: length };
    remembered = null;
    const from = selection?.from ?? text.length;
    const to = selection?.to ?? from;
    view.dispatch({
      changes: { from: target.from, to: target.to, insert: text },
      selection: { anchor: target.from + from, head: target.from + to },
    });
    view.focus();
  }

  export function focusEditor(): void {
    view?.focus();
  }

  /** JSON when the document is valid JSON, otherwise JavaScript. */
  function formatText(text: string): string | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, tabSize);
      } catch {
        // Not JSON: fall through to the JavaScript formatter.
      }
    }
    try {
      const out = beautify.js_beautify(text, {
        indent_size: tabSize,
        brace_style: "collapse",
        end_with_newline: false,
      });
      return out.trim() && out !== text ? out : null;
    } catch {
      return null;
    }
  }

  export function formatCode(): void {
    if (!view) return;
    const current = view.state.doc.toString();
    const next = formatText(current);
    if (!next) return;
    const anchor = Math.min(view.state.selection.main.anchor, next.length);
    view.dispatch({
      changes: { from: 0, to: current.length, insert: next },
      selection: { anchor },
    });
    view.focus();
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

  // Settings changed (here or on another device): reconfigure in place.
  $effect(() => {
    const next = {
      tabSize,
      showLineNumbers,
      lineWrap,
      oneDarkTheme,
    };
    const editor = view;
    if (!editor) return;
    editor.dispatch({
      effects: [
        tabComp.reconfigure([
          EditorState.tabSize.of(next.tabSize),
          indentUnit.of(" ".repeat(next.tabSize)),
        ]),
        gutterComp.reconfigure(next.showLineNumbers ? lineNumbers() : []),
        wrapComp.reconfigure(next.lineWrap ? EditorView.lineWrapping : []),
        themeComp.reconfigure(next.oneDarkTheme ? oneDark : []),
      ],
    });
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
  style={`--cm-min-rows:${Math.max(1, minRows)};--cm-font-size:${fontSize}px;--cm-font-family:${codeFont}`}
  aria-label={label}
></div>

<style>
  .cm-host {
    min-height: calc(var(--cm-min-rows) * 1.55rem + 0.7rem);
  }
</style>
