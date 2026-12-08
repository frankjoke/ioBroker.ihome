<script lang="ts">
  import { tick } from "svelte";
  import type { Snippet } from "svelte";
  import {
    checkExpression,
    checkStatement,
    highlightCode,
  } from "#logic/expr-code.ts";
  import type { Input, LogicDef } from "#logic/types.ts";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import SnippetSelect from "#lib/components/templates/SnippetSelect.svelte";
  import { getFunctions } from "#lib/stores/functions.svelte.ts";
  import {
    gotoInsertAt,
    insertAtCaret,
    insertRange,
    toggleComment,
  } from "./code-field";
  import {
    getCodeEditorBackend,
    type CodeEditorHandle,
  } from "./code-editor-backend.svelte.ts";

  let {
    code,
    onchange,
    label,
    placeholder,
    hint,
    minRows = 2,
    allowNoop = false,
    mode = "expression",
    allowGoto = false,
    stateNames = [],
    logics = [],
    inputs = {},
    quickInserts = [],
    examples = [],
    onfocus,
    allowConstants = true,
    fnPicker = false,
  }: {
    code: string;
    onchange: (code: string) => void;
    label: string;
    placeholder?: string;
    /** Muted help under the field: a line, or a list snippet. */
    hint?: string | Snippet;
    minRows?: number;
    allowNoop?: boolean;
    /** A single expression, or a block of statements. */
    mode?: "expression" | "statements";
    /** Offer the Goto insert (statement blocks). */
    allowGoto?: boolean;
    /** The machine's states, offered by the Goto insert after `— stay —`. */
    stateNames?: string[];
    /** The document's logics, for the picker's Logic tab. */
    logics?: LogicDef[];
    /** The logic's own variables/events, as quick-insert badges. */
    inputs?: Record<string, Input>;
    /** Extra quick-insert badges (e.g. the override's $.siblings). */
    quickInserts?: { label: string; insert: string; title?: string }[];
    /** Whole-body examples; replaces the generic snippet picker. */
    examples?: { id: string; name: string; code: string }[];
    /** Include constants in the state picker's Variables tab (formulas). */
    allowConstants?: boolean;
    /** The field took focus (the caller may close another editor). */
    onfocus?: () => void;
    /** Offer saved callable functions as `fn(name)` inserts. */
    fnPicker?: boolean;
  } = $props();

  const STATEMENT_PLACEHOLDER =
    'set("light", true)\nlog("motion on")\ngoto("On")';

  /** A richer surface (CodeMirror) when the hosting tool registered one. */
  const backend = $derived(getCodeEditorBackend());
  let cm = $state<CodeEditorHandle | null>(null);
  /** Right-click/long-press menu position, viewport coordinates. */
  let menu = $state<{ x: number; y: number } | null>(null);
  let editor = $state<HTMLDivElement>();
  let textarea = $state<HTMLTextAreaElement>();
  let highlight = $state<HTMLPreElement>();
  let picking = $state(false);
  let composing = $state(false);
  /** The caret to insert at: captured before the picker or a badge takes focus. */
  let start = $state(0);
  let end = $state(0);
  /** Whether the textarea had focus when the insert button was pressed. */
  let focusedBeforePress = $state(false);

  const problem = $derived(
    mode === "statements" ? checkStatement(code) : checkExpression(code),
  );
  const spans = $derived(highlightCode(code));
  const inputEntries = $derived(Object.entries(inputs));
  const callableChoices = $derived(
    fnPicker ? getFunctions().filter((entry) => entry.callable === true) : [],
  );
  const errorId = $props.id();
  const hintId = `${errorId}-hint`;

  /** Grow between the rows minimum and the CSS max-height. */
  function grow() {
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
    syncScroll();
  }

  $effect(() => {
    code;
    grow();
  });

  $effect(() => {
    if (!editor) return;
    let width = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      grow();
    });
    observer.observe(editor);
    document.fonts?.ready.then(grow);
    return () => observer.disconnect();
  });

  function syncScroll() {
    if (!textarea || !highlight) return;
    highlight.scrollTop = textarea.scrollTop;
    highlight.scrollLeft = textarea.scrollLeft;
  }

  function onInput(event: Event) {
    onchange((event.currentTarget as HTMLTextAreaElement).value);
    grow();
  }

  function rememberSelection() {
    if (cm) {
      cm.rememberSelection();
      return;
    }
    if (!textarea) return;
    focusedBeforePress = document.activeElement === textarea;
    start = textarea.selectionStart;
    end = textarea.selectionEnd;
  }

  async function insertText(
    text: string,
    selection?: { from: number; to: number },
  ) {
    picking = false;
    if (cm) {
      cm.insert(text, selection);
      return;
    }
    // A button pressed without a focused field appends instead of inserting at 0.
    const [from, to] = insertRange(focusedBeforePress, start, end, code.length);
    const next = insertAtCaret(code, from, to, text);
    onchange(next.text);
    await tick();
    const base = next.caret - text.length;
    const startAt = base + (selection?.from ?? text.length);
    const endAt = base + (selection?.to ?? selection?.from ?? text.length);
    textarea?.focus();
    textarea?.setSelectionRange(startAt, endAt);
    start = startAt;
    end = endAt;
    focusedBeforePress = true;
  }

  function insertReference(name: string) {
    return insertText(`get(${JSON.stringify(name)})`);
  }

  async function toggleCommentSelection() {
    if (cm) {
      cm.toggleCommentSelection();
      return;
    }
    const next = toggleComment(code, start, end, focusedBeforePress);
    onchange(next.text);
    await tick();
    textarea?.focus();
    textarea?.setSelectionRange(next.start, next.end);
    start = next.start;
    end = next.end;
    focusedBeforePress = true;
  }
</script>

<div class="code-field">
  <div class="code-head">
    <button
      type="button"
      class="btn btn-sm btn-outline"
      title="Insert a state reference at the caret"
      onmousedown={rememberSelection}
      onclick={() => (picking = true)}
    >
      <Icon value="add" size={14} />
      <span>State</span>
    </button>
    {#if allowGoto}
      <select
        aria-label="Insert goto"
        title="Insert a goto at the caret"
        value=""
        onmousedown={rememberSelection}
        onchange={(e) => {
          const text = gotoInsertAt(e.currentTarget.selectedIndex, stateNames);
          e.currentTarget.selectedIndex = 0;
          if (text) insertText(text);
        }}
      >
        <option value="">— goto —</option>
        <option value="">— stay —</option>
        {#each stateNames as state (state)}
          <option value={state}>{state}</option>
        {/each}
      </select>
    {/if}
    {#if allowNoop}
      <button
        type="button"
        class="btn btn-sm btn-outline"
        title="Leave the output unchanged"
        onmousedown={rememberSelection}
        onclick={() =>
          insertText(mode === "statements" ? "return this.NOOP" : "this.NOOP")}
        >No update</button
      >
    {/if}
    <button
      type="button"
      class="btn btn-sm btn-outline"
      title="Comment or uncomment the selection"
      aria-label="Comment or uncomment the selection"
      onmousedown={rememberSelection}
      onclick={toggleCommentSelection}
    >
      <span class="mono">/* */</span>
    </button>
    {#if examples.length}
      <select
        class="example-picker"
        aria-label="Load a function example"
        title="Load a function example"
        value=""
        onchange={(event) => {
          const select = event.currentTarget;
          const example = examples.find((entry) => entry.id === select.value);
          select.selectedIndex = 0;
          if (example) onchange(example.code);
        }}
      >
        <option value="">— example —</option>
        {#each examples as example (example.id)}
          <option value={example.id}>{example.name}</option>
        {/each}
      </select>
    {:else}
      <SnippetSelect
        {mode}
        hideCallables={fnPicker}
        onBeforeOpen={rememberSelection}
        onInsert={insertText}
      />
    {/if}
    {#if callableChoices.length > 0}
      <select
        class="function-picker"
        aria-label="Insert a function call"
        title="Insert a function call"
        value=""
        onmousedown={rememberSelection}
        onchange={(event) => {
          const select = event.currentTarget;
          const entry = callableChoices.find(
            (item) => item.id === select.value,
          );
          select.selectedIndex = 0;
          if (!entry) return;
          const args = entry.params ?? [];
          const prefix = args.length
            ? `fn(${JSON.stringify(entry.name)}, `
            : `fn(${JSON.stringify(entry.name)}`;
          const text = args.length
            ? `${prefix}${args.join(", ")})`
            : `${prefix})`;
          const selection = args.length
            ? { from: prefix.length, to: prefix.length + args[0].length }
            : { from: text.length - 1, to: text.length - 1 };
          void insertText(text, selection);
        }}
      >
        <option value="">— function —</option>
        {#each callableChoices as entry (entry.id)}
          <option value={entry.id}>{entry.name}</option>
        {/each}
      </select>
    {/if}
    {#if inputEntries.length > 0}
      <div class="badges">
        <span class="label-mono">Insert</span>
        {#each inputEntries as [name, input] (name)}
          <button
            type="button"
            class="badge {input.kind === 'event'
              ? 'badge-primary'
              : 'badge-secondary'} badge-button"
            title={`Insert get(${JSON.stringify(name)})`}
            aria-label={`Insert get(${JSON.stringify(name)})`}
            onmousedown={rememberSelection}
            onclick={() => insertReference(name)}>{name}</button
          >
        {/each}
      </div>
    {/if}
    {#if quickInserts.length > 0}
      <div class="badges">
        <span class="label-mono">Insert</span>
        {#each quickInserts as item (item.insert)}
          <button
            type="button"
            class="badge badge-secondary badge-button"
            title={item.title ?? item.insert}
            aria-label={`Insert ${item.insert}`}
            onmousedown={rememberSelection}
            onclick={() => insertText(item.insert)}
          >
            {item.label}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  <div
    bind:this={editor}
    class="editor"
    class:composing
    class:invalid={problem}
  >
    {#if backend}
      {@const Editor = backend}
      <Editor
        bind:this={cm}
        {code}
        {onchange}
        {mode}
        {label}
        {minRows}
        {onfocus}
        onmenu={(x: number, y: number) => {
          cm?.rememberSelection();
          menu = {
            x: Math.min(x, globalThis.innerWidth - 210),
            y: Math.min(y, globalThis.innerHeight - 170),
          };
        }}
        placeholder={placeholder ??
          (mode === "statements" ? STATEMENT_PLACEHOLDER : "")}
      />
    {:else}
      <!-- prettier-ignore -->
      <pre bind:this={highlight} class="highlight" aria-hidden="true">{#each spans as span, index (index)}<span class={span.kind}>{span.text}</span>{/each}</pre>
      <textarea
        bind:this={textarea}
        class="code"
        value={code}
        aria-label={label}
        aria-invalid={problem ? "true" : undefined}
        onfocus={() => onfocus?.()}
        aria-describedby={[problem ? errorId : "", hint ? hintId : ""]
          .filter(Boolean)
          .join(" ") || undefined}
        placeholder={placeholder ??
          (mode === "statements" ? STATEMENT_PLACEHOLDER : undefined)}
        rows={minRows}
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        oninput={onInput}
        onscroll={syncScroll}
        oncompositionstart={() => (composing = true)}
        oncompositionend={() => {
          composing = false;
          grow();
        }}
        onblur={() => {
          // Keyboard users tab to an insert control without a mousedown.
          if (!textarea) return;
          start = textarea.selectionStart;
          end = textarea.selectionEnd;
          focusedBeforePress = true;
        }}
        onselect={rememberSelection}
        onkeyup={rememberSelection}
        onclick={rememberSelection}
      ></textarea>
    {/if}
  </div>

  {#if problem}
    <p id={errorId} class="text-danger">{problem}</p>
  {/if}
  {#if hint}
    {#if typeof hint === "string"}
      <p id={hintId} class="hint text-muted">{hint}</p>
    {:else}
      <div id={hintId} class="hint text-muted">
        {@render hint()}
      </div>
    {/if}
  {/if}
</div>

{#if menu}
  <div
    class="code-menu-backdrop"
    role="presentation"
    onclick={() => (menu = null)}
  ></div>
  <div
    class="code-menu"
    role="menu"
    aria-label="Code actions"
    style={`left:${menu.x}px; top:${menu.y}px`}
  >
    <button
      type="button"
      role="menuitem"
      onclick={() => {
        menu = null;
        picking = true;
      }}>Insert state reference…</button
    >
    <button
      type="button"
      role="menuitem"
      onclick={() => {
        menu = null;
        void toggleCommentSelection();
      }}>Comment / uncomment</button
    >
    <button
      type="button"
      role="menuitem"
      onclick={() => {
        menu = null;
        cm?.formatCode();
      }}>Format code</button
    >
    {#if allowNoop}
      <button
        type="button"
        role="menuitem"
        onclick={() => {
          menu = null;
          void insertText(
            mode === "statements" ? "return this.NOOP" : "this.NOOP",
          );
        }}>No update</button
      >
    {/if}
  </div>
{/if}

{#if picking}
  <SourcePicker
    mode="state"
    title="Insert state reference"
    {logics}
    logicPick="state"
    {allowConstants}
    onState={insertReference}
    onClose={() => (picking = false)}
  />
{/if}

<style>
  .code-field {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    width: 100%;
  }

  .code-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
  }

  .badge-button {
    border: 0;
    cursor: pointer;
    font-family: inherit;
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .badge-button:hover {
    filter: brightness(0.95);
  }

  .editor {
    position: relative;
    width: 100%;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: var(--surface-color);
  }

  .editor:focus-within {
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px
      color-mix(in srgb, var(--primary-color) 35%, transparent);
  }

  .editor.invalid {
    border-color: var(--danger-color);
  }

  .code,
  .highlight {
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    border: 0;
    font-family: var(--font-code);
    font-size: 0.85rem;
    line-height: 1.4;
    padding: 0.35rem 0.5rem;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    tab-size: 4;
    /* Reserve the same gutter in both layers so a classic scrollbar never
       narrows the textarea relative to the overlay. */
    scrollbar-gutter: stable;
  }

  .code {
    display: block;
    position: relative;
    max-height: 15rem;
    overflow-y: auto;
    resize: none;
    color: transparent;
    caret-color: var(--text-color);
    background: transparent;
  }

  .code::placeholder {
    color: var(--text-muted);
    opacity: 1;
  }

  .highlight {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    color: var(--text-color);
  }

  /* During IME composition the textarea's own text is the source of truth. */
  .editor.composing .code {
    color: var(--text-color);
  }

  .editor.composing .highlight {
    visibility: hidden;
  }

  .function {
    color: var(--primary-color);
  }

  .keyword {
    color: var(--secondary-color);
  }

  .literal {
    color: var(--tertiary);
  }

  .comment {
    color: var(--text-muted);
  }

  .hint {
    margin: 0;
    font-size: 0.8rem;
  }

  .plain {
    color: inherit;
  }

  .code-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 70;
  }

  .code-menu {
    position: fixed;
    z-index: 71;
    min-width: 12rem;
    display: flex;
    flex-direction: column;
    padding: 0.25rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 6px);
    background: var(--surface-color);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
  }

  .code-menu button {
    padding: 0.4rem 0.6rem;
    border: 0;
    border-radius: var(--border-radius-sm, 4px);
    background: none;
    color: var(--text-color);
    font: inherit;
    font-size: var(--body-sm);
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
  }

  .code-menu button:hover {
    background: var(--surface-container);
  }
</style>
