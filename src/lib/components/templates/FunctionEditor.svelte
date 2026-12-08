<script lang="ts">
  import CodeField from "#lib/components/logic/CodeField.svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { functionTemplateProblem } from "#lib/config/functions.ts";
  import {
    functionSaveFailed,
    isFunctionsWritable,
  } from "#lib/stores/functions.svelte.ts";
  import type { FunctionTemplate } from "#lib/types/device.ts";
  import type { FunctionTestResult } from "#logic/function-test.ts";

  let {
    template,
    dirty = $bindable(false),
    problem = $bindable<string | null>(null),
    onSave,
  }: {
    template: FunctionTemplate;
    dirty?: boolean;
    problem?: string | null;
    onSave: (template: FunctionTemplate) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let draft = $state<FunctionTemplate>({ ...template });
  let argsText = $state<string[]>([]);
  let testing = $state(false);
  let testResult = $state<FunctionTestResult | null>(null);
  let testReply = $state("");

  $effect(() => {
    if (draft.id !== template.id) {
      draft = { ...template };
      testResult = null;
      testReply = "";
    }
  });

  // A test result describes the saved definition; any edit invalidates it.
  $effect(() => {
    draft;
    testResult = null;
    testReply = "";
  });

  $effect(() => {
    const count =
      template.callable === true ? (template.params?.length ?? 0) : 0;
    if (argsText.length !== count) {
      const next = [...argsText];
      next.length = count;
      argsText = next;
    }
  });

  const writable = $derived(isFunctionsWritable());
  const saveFailed = $derived(functionSaveFailed());
  const validation = $derived(functionTemplateProblem(draft));
  const isDirty = $derived(JSON.stringify(draft) !== JSON.stringify(template));
  const callable = $derived(draft.callable === true);
  const params = $derived(draft.params ?? []);
  $effect(() => {
    dirty = isDirty;
  });
  $effect(() => {
    problem = validation;
  });

  function patch(update: Partial<FunctionTemplate>) {
    draft = { ...draft, ...update };
  }

  /** A snippet is the special case: not compiled, so no fn(name) and no this. */
  function setSnippet(on: boolean) {
    patch({
      callable: on ? undefined : true,
      ...(on ? { useThis: undefined } : {}),
    });
  }

  function setParam(index: number, value: string) {
    const next = [...params];
    next[index] = value;
    patch({ params: next });
  }

  function addParam() {
    patch({ params: [...params, ""] });
  }

  function removeParam(index: number) {
    patch({ params: params.filter((_, i) => i !== index) });
  }

  export function save() {
    if (validation || !isDirty || !writable) return;
    onSave({ ...draft, name: draft.name.trim() || "Untitled" });
  }

  function parseArg(raw: string): unknown {
    const text = raw.trim();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return raw;
    }
  }

  function formatValue(value: unknown): string {
    if (value === undefined) return "undefined";
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value);
    } catch {
      return "(unprintable)";
    }
  }

  async function runTest(): Promise<void> {
    if (dirty || template.callable !== true || testing) return;
    testing = true;
    testResult = null;
    testReply = "";
    try {
      const args = (template.params ?? []).map((_, index) =>
        parseArg(argsText[index] ?? ""),
      );
      const result = (await ioBroker.sendTo(
        ioBroker.namespace,
        "functionTest",
        { id: template.id, args },
      )) as FunctionTestResult | undefined;
      if (!result) {
        testReply = "No reply from the adapter.";
      } else {
        testResult = result;
      }
    } catch (error) {
      testReply = `Test failed: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      testing = false;
    }
  }
</script>

<div class="editor-form">
  <div class="head-row">
    <label class="field name-field"
      ><span class="label-mono">Name</span>
      <input type="text" bind:value={draft.name} /></label
    >
    <label
      class="check"
      title="On: a multi-line body with return. Off: a single expression."
    >
      <input
        type="checkbox"
        checked={draft.mode === "statements"}
        onchange={(e) =>
          patch({
            mode: e.currentTarget.checked ? "statements" : "expression",
          })}
      />
      <span>Statements</span>
    </label>
    <label
      class="check"
      title="Snippet: inserted as raw code in a code field, not callable with fn(name). Leave off to call it as fn(name, …args)."
    >
      <input
        type="checkbox"
        checked={!callable}
        onchange={(e) => setSnippet(e.currentTarget.checked)}
      />
      <span>Snippet</span>
    </label>
    {#if callable}
      <label
        class="check"
        title="Pass the caller's action/logic state object as this; leave off for a pure function."
      >
        <input
          type="checkbox"
          checked={draft.useThis === true}
          onchange={(e) =>
            patch({ useThis: e.currentTarget.checked || undefined })}
        />
        <span>Use this</span>
      </label>
    {/if}
  </div>
  <label class="field"
    ><span class="label-mono">Description</span>
    <input type="text" bind:value={draft.description} /></label
  >
  {#if callable}
    <div class="params section-panel">
      <div class="params-head">
        <span class="label-mono">Parameters</span>
        <button type="button" class="btn btn-sm" onclick={addParam}>
          <span class="material-symbols-outlined">add</span> Parameter
        </button>
      </div>
      {#each params as param, index (index)}
        <div class="param-row">
          <input
            type="text"
            value={param}
            aria-label={`Parameter ${index + 1}`}
            placeholder="name"
            oninput={(e) => setParam(index, e.currentTarget.value)}
          />
          <IconButton
            icon="delete"
            label={`Remove parameter ${index + 1}`}
            onclick={() => removeParam(index)}
          />
        </div>
      {/each}
      {#if params.length === 0}
        <p class="hint text-muted">
          No parameters — the function is called as fn("name").
        </p>
      {/if}
    </div>
  {/if}
  <div class="field">
    <span class="label-mono">{callable ? "Function body" : "Snippet code"}</span
    >
    <CodeField
      code={draft.code}
      onchange={(code) => patch({ code })}
      label={callable ? "Function body" : "Snippet code"}
      mode={draft.mode}
      fnPicker
    />
  </div>

  {#if callable}
    <div class="section">
      <p class="hint text-muted">
        Test runs the saved function; writes, messages and notifications are
        shown, not applied.
      </p>
      {#each template.params ?? [] as param, index (index)}
        <label class="field"
          ><span class="label-mono">{param}</span>
          <input
            type="text"
            bind:value={argsText[index]}
            placeholder="value"
          /></label
        >
      {/each}
      <div class="test-actions">
        <button
          type="button"
          class="btn btn-sm btn-outline"
          disabled={testing || dirty || !!validation}
          onclick={runTest}
          title={dirty
            ? "Save the function first"
            : validation
              ? validation
              : "Run the saved function"}
        >
          <span class="material-symbols-outlined" aria-hidden="true"
            >play_arrow</span
          >
          {testing ? "Testing…" : "Test"}
        </button>
        {#if dirty}
          <span class="hint text-muted">Save before testing.</span>
        {/if}
      </div>
      {#if testReply}
        <p class="text-danger hint">{testReply}</p>
      {/if}
      {#if testResult}
        {#if testResult.ok}
          <div class="test-result">
            <p>
              <span class="label-mono">Result</span>
              <span class="mono">{formatValue(testResult.value)}</span>
            </p>
            {#if testResult.logs.length}
              <p class="label-mono">Logs</p>
              <ul class="test-list">
                {#each testResult.logs as line, index (index)}
                  <li class="mono">{line}</li>
                {/each}
              </ul>
            {/if}
            {#if testResult.writes.length}
              <p class="label-mono">Would write (not applied)</p>
              <ul class="test-list">
                {#each testResult.writes as write, index (index)}
                  <li class="mono">
                    {write.name} = {formatValue(write.value)}
                  </li>
                {/each}
              </ul>
            {/if}
            {#if testResult.messages.length || testResult.notifications.length}
              <p class="label-mono">Would send (not applied)</p>
              <ul class="test-list">
                {#each [...testResult.messages, ...testResult.notifications] as line, index (index)}
                  <li class="mono">{line}</li>
                {/each}
              </ul>
            {/if}
          </div>
        {:else}
          <p class="text-danger hint">
            Test failed: {testResult.error ?? "unknown error"}
          </p>
        {/if}
      {/if}
    </div>
  {/if}

  {#if !writable}
    <p class="text-danger hint">
      Function templates could not be loaded — saving is disabled.
    </p>
  {:else if saveFailed}
    <p class="text-danger hint">Not saved — ioBroker unreachable.</p>
  {/if}
  {#if validation}
    <p class="text-danger hint">{validation}</p>
  {/if}
</div>

<style>
  .editor-form {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
  }

  .head-row {
    display: flex;
    align-items: flex-end;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .head-row .name-field {
    flex: 1 1 14rem;
    min-width: 0;
  }

  .head-row .check {
    padding-bottom: 0.35rem;
  }

  .params {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .params-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .params-head .btn {
    margin-left: auto;
  }

  .param-row {
    display: flex;
    gap: 4px;
    align-items: center;
    padding: 0.35rem 0;
  }

  /* One grey line between parameters, like the local variable rows. */
  .param-row + .param-row {
    border-top: 1px solid var(--border-color);
  }

  .param-row input {
    flex: 1 1 auto;
    min-width: 0;
  }

  .test-actions {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }

  .test-result {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
  }

  .test-result p {
    margin: 0;
    display: flex;
    gap: 6px;
    align-items: baseline;
  }

  .test-list {
    margin: 0;
    padding-left: 18px;
  }

  .hint {
    margin: 0;
    font-size: var(--body-sm);
  }
</style>
