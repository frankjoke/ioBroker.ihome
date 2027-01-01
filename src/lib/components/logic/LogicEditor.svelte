<script lang="ts">
  import type { Input, LogicDef, Output } from "#logic/types.ts";
  import type { Issue } from "#logic/validate.ts";
  import { renameCodeRefs } from "#logic/expr-code.ts";
  import InputsEditor from "./InputsEditor.svelte";
  import OutputEditor from "./OutputEditor.svelte";
  import CodeField from "./CodeField.svelte";
  import MachineEditor from "./MachineEditor.svelte";
  import MultiSelect from "#lib/components/common/MultiSelect.svelte";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    roomList,
    enumLabelFromObject,
    roomsOf,
    functionsOf,
  } from "#lib/config/rooms.ts";
  import { stateIdFor } from "#lib/config/variables.ts";
  import { getVariables } from "#lib/stores/variables.svelte.ts";

  /** The logic's body only. Its identity, save and close live on the list line
   *  that opened it, so nothing is shown twice (UI-DESIGN §5.3). */
  let {
    draft = $bindable(),
    issues = [],
    logics = [],
    dirty = false,
    reading = "",
    multiline = false,
  }: {
    draft: LogicDef;
    issues: Issue[];
    /** The whole document's logics: their outputs are event sources (D29). */
    logics?: LogicDef[];
    /** The draft differs from the saved logic: testing would run the old one. */
    dirty?: boolean;
    /** The live output value, shown beside the output target. */
    reading?: string;
    multiline?: boolean;
  } = $props();

  const output = $derived<Output>(
    draft.output ?? { scope: "memory", name: draft.id },
  );
  /** The open inputs row; focusing the result closes it. */
  let inputRow = $state<string | null>(null);
  const RESULT_PLACEHOLDER = "if ($value > 20) return true;\nreturn this.NOOP";
  const stateNames = $derived(
    draft.kind === "machine" ? Object.keys(draft.states) : [],
  );

  const roomOptions = $derived(
    roomList(ioBroker.enums).map((r) => ({
      value: r.id,
      label: r.label,
      icon: r.icon,
    })),
  );
  const functionOptions = $derived(
    (((ioBroker.enums as any)?.getList("functions") as any[]) ?? []).map(
      (e: any) => ({ value: e._id, label: enumLabelFromObject(e) }),
    ),
  );
  const ownRooms = $derived(
    (draft.enums ?? []).filter((e) => e.startsWith("enum.rooms.")),
  );
  const ownFunctions = $derived(
    (draft.enums ?? []).filter((e) => e.startsWith("enum.functions.")),
  );

  /** A state output's own organisation: shown until the logic overrides a part. */
  const inherited = $derived.by(() => {
    const out = draft.output;
    if (out?.scope !== "state" || !out.ref) {
      return { rooms: [] as string[], functions: [] as string[] };
    }
    const id = stateIdFor(out.ref, getVariables());
    return {
      rooms: roomsOf(ioBroker.enums, id),
      functions: functionsOf(ioBroker.enums, id),
    };
  });
  const shownRooms = $derived(ownRooms.length ? ownRooms : inherited.rooms);
  const shownFunctions = $derived(
    ownFunctions.length ? ownFunctions : inherited.functions,
  );

  /** A part with no entries inherits from the output state. */
  function setOrg(part: "rooms" | "functions", ids: string[]) {
    const keep = (draft.enums ?? []).filter(
      (e) => !e.startsWith(`enum.${part}.`),
    );
    patch({ enums: keep.length || ids.length ? [...keep, ...ids] : undefined });
  }

  function patch(update: Partial<LogicDef>) {
    draft = { ...draft, ...update } as LogicDef;
  }

  function renameRefs(value: unknown, from: string, to: string): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => renameRefs(item, from, to));
    }
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        if (key === "code" && typeof item === "string") {
          out[key] = renameCodeRefs(item, from, to);
        } else if ((key === "ref" || key === "on") && item === from) {
          out[key] = to;
        } else out[key] = renameRefs(item, from, to);
      }
      return out;
    }
    return value;
  }

  /** Renaming an input rewrites its rows, conditions and set targets. */
  function renameInput(oldName: string, newName: string) {
    const inputs = draft.inputs ?? {};
    if (!newName || newName === oldName || newName in inputs) return;
    const rebuilt: Record<string, Input> = {};
    for (const [key, value] of Object.entries(inputs)) {
      rebuilt[key === oldName ? newName : key] = value;
    }
    const rest = { ...draft } as Record<string, unknown>;
    delete rest.inputs;
    draft = {
      ...(renameRefs(rest, oldName, newName) as object),
      inputs: rebuilt,
    } as LogicDef;
  }

  let testing = $state(false);
  let testMessage = $state("");
  let testError = $state(false);

  // A test result describes the saved action; any edit invalidates it.
  $effect(() => {
    draft;
    testMessage = "";
    testError = false;
  });

  function formatTestValue(value: unknown): string {
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value);
    } catch {
      return "(unprintable)";
    }
  }

  async function testAction() {
    if (dirty || draft.enabled === false || testing) return;
    testing = true;
    testMessage = "";
    testError = false;
    try {
      const result = (await ioBroker.sendTo(ioBroker.namespace, "logicTest", {
        id: draft.id,
      })) as { ok?: boolean; value?: unknown; error?: string } | undefined;
      if (result?.ok) {
        testMessage =
          result.value === undefined
            ? "Action ran."
            : `Result: ${formatTestValue(result.value)}`;
      } else {
        testMessage = `Test failed: ${result?.error ?? "no reply"}`;
        testError = true;
      }
    } catch (error) {
      testMessage = `Test failed: ${error instanceof Error ? error.message : String(error)}`;
      testError = true;
    } finally {
      testing = false;
    }
  }
</script>

<div class="editor-body">
  <div class="block">
    <label class="field">
      <span class="label-mono">Description</span>
      <input
        type="text"
        value={draft.description ?? ""}
        oninput={(e) =>
          patch({ description: e.currentTarget.value || undefined })}
      />
    </label>
  </div>

  <div class="block section-panel">
    <OutputEditor
      {output}
      {reading}
      {multiline}
      {stateNames}
      logicId={draft.id}
      kind={draft.kind}
      {logics}
      onchange={(next) => patch({ output: next })}
    />
    <div class="form-grid">
      <label class="field"
        ><span class="label-mono">Rooms</span>
        <MultiSelect
          options={roomOptions}
          selected={shownRooms}
          enums={ioBroker.enums}
          placeholder="Select…"
          onChange={(ids) => setOrg("rooms", ids)}
        /></label
      >
      <label class="field"
        ><span class="label-mono">Functions</span>
        <MultiSelect
          options={functionOptions}
          selected={shownFunctions}
          enums={ioBroker.enums}
          placeholder="Select…"
          onChange={(ids) => setOrg("functions", ids)}
        /></label
      >
    </div>
  </div>

  <div class="block">
    <InputsEditor
      inputs={draft.inputs ?? {}}
      onchange={(inputs) => patch({ inputs })}
      onRename={renameInput}
      where={draft.id}
      {logics}
      selfId={draft.id}
      bind:editing={inputRow}
    />
  </div>

  {#if draft.kind === "function"}
    <div class="block">
      <div class="test-head">
        <span class="label-mono">Result</span>
        <button
          type="button"
          class="btn btn-sm btn-outline"
          disabled={dirty || draft.enabled === false || testing}
          onclick={() => void testAction()}
          title={dirty
            ? "Save the logic first"
            : draft.enabled === false
              ? "Enable the logic first"
              : "Run the saved action once"}
        >
          <span class="material-symbols-outlined" aria-hidden="true"
            >play_arrow</span
          >
          {testing ? "Testing…" : "Test"}
        </button>
      </div>
      <CodeField
        fnPicker
        code={draft.expr.code}
        label="Result"
        placeholder={RESULT_PLACEHOLDER}
        mode="statements"
        allowNoop
        {logics}
        inputs={draft.inputs}
        onfocus={() => (inputRow = null)}
        onchange={(code) => patch({ expr: { code } })}
      >
        {#snippet hint()}
          <ul class="result-help">
            <li><code>return value</code> — write it as the result</li>
            <li><code>return;</code> or no return — write nothing</li>
            <li>
              <code>noop()</code> / <code>this.NOOP</code> — write nothing
            </li>
            <li><code>this</code> — kept across runs until reload</li>
            <li>
              <code>$value</code>, <code>$previous</code> — the event's value and
              the one before
            </li>
            <li>
              <code>$target</code> — the current output target value (the target state
              or the output memory)
            </li>
            <li>
              <code>$input</code>, <code>$source</code> — which input fired and its
              source ref
            </li>
            <li><code>$from</code> — the writer</li>
            <li>
              <code>get("name")</code> reads an input, memory, variable, or any
              dotted state id; <code>set("name", value)</code> writes the same
            </li>
            <li>
              <code>sunPosition()</code> returns
              <code>&#123; altitude, azimuth &#125;</code> in degrees from the system
              location
            </li>
            <li>
              <code>set("name", value, &#123; ts: epochMs &#125;)</code> writes
              with the source timestamp (also on
              <code>state("name").set(...)</code>); repeated values are kept
              when a <code>ts</code> is given
            </li>
            <li>
              <code>&#123; ack: true &#125;</code> may write a read-only status
              state (an adapter confirmation); a write command without
              <code>ack</code> is refused
            </li>
            <li>
              <code>fetchJson(url, callback, &#123; method: "POST" &#125;)</code
              >
              fetches JSON; <code>headers</code> and <code>body</code> are optional
            </li>
            <li>
              <code>after("10s", callback)</code> or <code>after(5000, callback)</code>
              runs once later; <code>cancel(handle)</code> cancels it
            </li>
            <li>
              <code>astro("dawn", -50, fromMs?)</code> returns the next astro time;
              the offset is in minutes
            </li>
            <li>
              In <code>message</code>/<code>log</code> text use
              <code>{`{{$input}}`}</code>; in code use <code>$input</code> or
              <code>get("$input")</code>
            </li>
            <li>
              Test and init runs have no event: <code>$input</code>,
              <code>$source</code>, <code>$value</code>, <code>$previous</code>
              are undefined
            </li>
          </ul>
        {/snippet}
      </CodeField>
      {#if dirty}
        <p class="test-hint">Save the logic before testing.</p>
      {:else if draft.enabled === false}
        <p class="test-hint">Enable the logic before testing.</p>
      {/if}
      {#if testMessage}
        <p class="test-result" class:text-danger={testError}>{testMessage}</p>
      {/if}
    </div>
  {:else}
    <MachineEditor logic={draft} {logics} onchange={(next) => (draft = next)} />
  {/if}

  {#if issues.length > 0}
    <ul class="issues">
      {#each issues as issue (issue.path + issue.message)}
        <li class:text-danger={issue.severity === "error"}>
          <span class="mono">{issue.path}</span> — {issue.message}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .editor-body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .test-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .test-hint,
  .test-result {
    margin: 0;
    font-size: var(--body-sm);
    color: var(--text-muted);
  }

  .result-help {
    margin: 0.2rem 0 0;
    padding-left: 1.1rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    line-height: 1.4;
  }

  .issues {
    margin: 0;
    padding: 0.5rem 0.75rem 0.5rem 1.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: var(--body-sm);
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-md, 12px);
  }
</style>
