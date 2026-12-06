<script lang="ts">
  import type { Output, OutputType } from "#logic/types.ts";
  import type { LogicDef } from "#logic/types.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { getVariables } from "#lib/stores/variables.svelte.ts";
  import { stateIdFor, variableNameFor } from "#lib/config/variables.ts";
  import { idWithName } from "#lib/config/format.ts";
  import { stateIdRef } from "#lib/components/common/state-id-menu.svelte.ts";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import RoleSelect from "#lib/components/common/RoleSelect.svelte";
  import { stateRoles } from "#lib/config/state-settings.ts";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";

  let {
    output,
    stateNames,
    logicId,
    kind = "function",
    reading = "",
    multiline = false,
    logics = [],
    onchange,
  }: {
    output: Output;
    /** The live output reading, shown next to the target. */
    reading?: string;
    /** Long/JSON readings get a small textarea instead of a one-line input. */
    multiline?: boolean;
    stateNames: string[];
    /** The logic id, for the derived logic-state id. */
    logicId: string;
    /** A state machine writes its state index as `multistate`. */
    kind?: "machine" | "function";
    /** The document's logics, for the picker's Logic tab. */
    logics?: LogicDef[];
    onchange: (output: Output) => void;
  } = $props();

  const LOGIC_TYPES = [
    "boolean",
    "number",
    "string",
    "object",
    "mixed",
  ] as const;
  const MACHINE_TYPES = ["multistate", "object", "mixed"] as const;
  const STATE_TYPES = [
    "boolean",
    "number",
    "string",
    "object",
    "mixed",
    "multistate",
  ] as const;
  const typeOptions = $derived(
    kind === "machine" ? MACHINE_TYPES : LOGIC_TYPES,
  );

  const stateRef = $derived(output.scope === "state" ? output.ref : "");
  const logicStateId = $derived(`${ioBroker.namespace}.Logic.${logicId}`);
  const stateTargetName = $derived(
    output.scope === "state" && stateRef
      ? variableNameFor(stateRef, getVariables())
      : "",
  );
  const stateTargetId = $derived(
    output.scope === "state" && stateRef
      ? stateIdFor(stateRef, getVariables())
      : "",
  );
  const stateTargetObject = $derived(
    stateTargetId ? ioBroker.objects.get(stateTargetId) : undefined,
  );
  /** A logic cannot target its own output state. */
  const otherLogics = $derived(logics.filter((logic) => logic.id !== logicId));
  let picking = $state(false);

  /** Selecting "Existing state" must not change the target until a state is
   *  actually picked: the picker opens and the select keeps the real target. */
  function chooseScope(select: HTMLSelectElement): void {
    const scope = select.value as "memory" | "logic" | "state";
    if (scope === "state" && !stateRef) {
      picking = true;
      select.value = output.scope;
      return;
    }
    setTarget(scope);
  }

  /** The three kinds of output target. */
  function setTarget(scope: "memory" | "logic" | "state") {
    if (scope === "memory") {
      onchange({
        scope: "memory",
        name: output.scope === "memory" ? output.name : "",
        forward: output.forward,
      });
      return;
    }
    if (scope === "logic") {
      onchange({
        scope: "logic",
        type:
          kind === "machine" &&
          (output.scope === "memory" ||
            (output.type !== "object" && output.type !== "mixed"))
            ? "multistate"
            : output.scope === "memory"
              ? "boolean"
              : output.type,
        ...(output.scope === "logic" && output.role
          ? { role: output.role }
          : {}),
        on: output.scope === "memory" ? undefined : output.on,
        map: output.scope === "memory" ? undefined : output.map,
        forward: output.forward,
      });
      return;
    }
    // An existing state needs a ref: keep the current one, else pick.
    if (stateRef) {
      onchange({
        scope: "state",
        ref: stateRef,
        type: output.scope === "memory" ? "boolean" : output.type,
        on: output.scope === "memory" ? undefined : output.on,
        map: output.scope === "memory" ? undefined : output.map,
        forward: output.forward,
      });
      return;
    }
    picking = true;
  }

  function realId(ref: string): string {
    return (
      getVariables().find((v) => v.kind === "state" && v.name === ref)
        ?.stateId ?? ref
    );
  }

  /** The selected state's declared type, so the field shows the truth. */
  function stateType(ref: string): OutputType | undefined {
    const common = ioBroker.objects.get(realId(ref))?.common;
    const type = common?.type;
    // `json` is the old name of a JSON string; both show as object.
    if (type === "json") return "object";
    if (
      type === "string" &&
      (common?.role === "json" || common?.role === "text.json")
    )
      return "object";
    if (
      type === "boolean" ||
      type === "number" ||
      type === "string" ||
      type === "mixed" ||
      type === "multistate"
    ) {
      return type;
    }
    return undefined;
  }

  /** A machine's ihome output is always `multistate`. */
  const shownLogicType = $derived(
    output.scope === "logic"
      ? kind === "machine" &&
        output.type !== "object" &&
        output.type !== "mixed"
        ? "multistate"
        : output.type
      : "boolean",
  );

  const shownType = $derived(
    output.scope === "state"
      ? (stateType(stateRef) ??
          (output.type === "object" ? "string" : output.type))
      : shownLogicType,
  );

  /** The selected state's role, shown read-only beside the type/unit. */
  function stateRole(ref: string): string {
    return String(ioBroker.objects.get(realId(ref))?.common?.role ?? "");
  }

  /** The selected state's unit; a foreign state is never written to. */
  function stateUnit(ref: string): string {
    return String(ioBroker.objects.get(realId(ref))?.common?.unit ?? "");
  }

  const roles = $derived(
    stateRoles(
      ioBroker.objects as Map<string, any>,
      output.scope === "logic" ? (output.role ?? "") : "",
    ),
  );

  function setDecimals(text: string): void {
    if (output.scope !== "logic" || output.type !== "number") return;
    const raw = text.trim();
    const parsed = raw ? Number(raw) : NaN;
    const decimals =
      Number.isInteger(parsed) && parsed >= 0 && parsed <= 20
        ? parsed
        : undefined;
    onchange({ ...output, decimals });
  }

  /** One field: a state is the output; no state means adapter memory. */
  function setRef(ref: string) {
    if (!ref) {
      onchange({
        scope: "memory",
        name: output.scope === "memory" ? output.name : "",
        forward: output.forward,
      });
      return;
    }
    const currentType = output.scope === "memory" ? "boolean" : output.type;
    onchange({
      scope: "state",
      ref,
      // The state's own type wins; it is what the engine will write.
      type:
        stateType(ref) ??
        (currentType === "object"
          ? "string"
          : output.scope === "state"
            ? currentType
            : "boolean"),
      map: output.scope === "state" ? output.map : undefined,
      forward: output.forward,
    });
  }
</script>

<div class="output">
  <div class="row fields-row top-row">
    {#if reading}
      <label class="field value-field">
        <span class="label-mono">Output: current value</span>
        {#if multiline}
          <textarea
            class="value-text mono"
            readonly
            spellcheck="false"
            rows="2"
            aria-label="Current output value"
            value={reading}
          ></textarea>
        {:else}
          <input
            class="value-input mono"
            readonly
            aria-label="Current output value"
            title={reading}
            value={reading}
          />
        {/if}
      </label>
    {/if}
    <label class="field target-field">
      <span class="label-mono">Target</span>
      <div class="target-line">
        <select
          aria-label="Output target"
          value={output.scope}
          onchange={(e) => chooseScope(e.currentTarget)}
        >
          <option value="logic">ihome state</option>
          <option value="state">Existing state</option>
          <option value="memory">Memory</option>
        </select>
        {#if output.scope === "logic"}
          <span
            class="state-name mono"
            title={logicStateId}
            use:stateIdRef={logicStateId}>{logicStateId}</span
          >
        {:else if output.scope === "state"}
          <span
            class="state-target"
            title={stateTargetId || stateTargetName}
            use:stateIdRef={stateTargetId}
          >
            {#if stateTargetId && stateTargetId !== stateTargetName}
              <span class="state-name mono">{stateTargetName}</span>
              <span class="state-id mono"
                >{idWithName(stateTargetId, stateTargetObject)}</span
              >
            {:else}
              <span class="state-name mono"
                >{idWithName(stateTargetName, stateTargetObject)}</span
              >
            {/if}
          </span>
          <IconButton
            icon="close"
            label="Clear the output state"
            title="Clear the state (use memory)"
            onclick={() => setRef("")}
          />
        {/if}
      </div>
    </label>
  </div>

  {#if output.scope !== "memory"}
    <div class="row fields-row">
      <label
        class="check write-always"
        title="Write even when the value did not change"
      >
        <input
          type="checkbox"
          checked={output.forward === "always"}
          onchange={(e) =>
            onchange({
              ...output,
              forward: e.currentTarget.checked ? "always" : "changed",
            })}
        />
        <span>write always</span>
      </label>
      <label class="field">
        <span class="label-mono">Type</span>
        {#if output.scope === "state"}
          <select
            class="type"
            aria-label="Output type"
            value={shownType}
            disabled
            title="The type comes from the selected state"
          >
            {#each STATE_TYPES as type (type)}
              <option value={type}>{type}</option>
            {/each}
          </select>
        {:else}
          <select
            class="type"
            aria-label="Output type"
            value={shownLogicType}
            onchange={(e) => {
              const type = e.currentTarget.value as OutputType;
              onchange({
                ...output,
                type,
                role:
                  type === "object" || type === "mixed"
                    ? undefined
                    : output.role,
                decimals: type === "number" ? output.decimals : undefined,
              });
            }}
          >
            {#each typeOptions as type (type)}
              <option value={type}>{type}</option>
            {/each}
          </select>
        {/if}
      </label>
      {#if (output.scope === "state" ? shownType : shownLogicType) === "number"}
        <label class="field">
          <span class="label-mono">Unit</span>
          {#if output.scope === "state"}
            <input
              class="unit"
              aria-label="Output unit"
              value={stateUnit(stateRef)}
              disabled
              title="The unit comes from the selected state"
            />
          {:else}
            <input
              class="unit"
              aria-label="Output unit"
              placeholder="unit"
              value={output.unit ?? ""}
              onchange={(e) =>
                onchange({
                  ...output,
                  unit: e.currentTarget.value.trim() || undefined,
                })}
            />
          {/if}
        </label>
        {#if output.scope === "logic"}
          <label class="field">
            <span class="label-mono">Decimals</span>
            <input
              class="decimals"
              inputmode="numeric"
              aria-label="Output decimals"
              placeholder="0-20"
              value={output.decimals ?? ""}
              onchange={(e) => setDecimals(e.currentTarget.value)}
            />
          </label>
        {/if}
      {/if}
      {#if (output.scope === "state" ? shownType : shownLogicType) !== "object" && (output.scope === "state" ? shownType : shownLogicType) !== "mixed"}
        {#if output.scope === "state"}
          <label class="field role-field">
            <span class="label-mono">Role</span>
            <input
              aria-label="Output role"
              value={stateRole(stateRef)}
              disabled
              title="The role comes from the selected state"
            />
          </label>
        {:else}
          <div class="field role-field">
            <span class="label-mono">Role</span>
            <RoleSelect
              value={output.role ?? ""}
              options={roles}
              label="Output role"
              type={shownLogicType}
              placeholder="default by type"
              onchange={(role) =>
                onchange({ ...output, role: role.trim() || undefined })}
            />
          </div>
        {/if}
      {/if}
    </div>
  {/if}

  {#if picking}
    <SourcePicker
      mode="state"
      title="Output state"
      logics={otherLogics}
      logicPick="state"
      currentState={output.scope === "state" ? (output.ref ?? "") : ""}
      onState={(id) => {
        setRef(id);
        picking = false;
      }}
      onClose={() => (picking = false)}
    />
  {/if}

  {#if output.scope !== "memory" && output.type === "boolean" && !(output.scope === "logic" && kind === "machine") && stateNames.length > 0}
    <div class="row">
      <span class="label-mono">True for states</span>
      <input
        class="mono"
        aria-label="True state pattern"
        value={output.on ?? "On*"}
        placeholder="On*"
        onchange={(e) =>
          onchange({
            ...output,
            on: e.currentTarget.value.trim() || "On*",
          })}
      />
      <span class="hint text-muted"> * matches all; will be true </span>
    </div>
  {:else if output.scope !== "memory" && (output.type === "number" || (output.scope === "logic" && shownLogicType === "multistate")) && stateNames.length > 0}
    <div class="row">
      <span class="label-mono">Values</span>
      <span class="hint text-muted">state index, in this order:</span>
      <span class="mono">
        {stateNames.map((state, index) => `${index} = ${state}`).join(" · ")}
      </span>
    </div>
  {/if}
</div>

<style>
  .output {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .fields-row {
    align-items: flex-end;
  }

  .fields-row .field {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    flex: 0 0 auto;
    min-width: 4.5rem;
  }

  .fields-row .field input,
  .fields-row .field select {
    flex: 0 0 auto;
    width: 100%;
  }

  .fields-row .field select.type {
    min-width: 7rem;
  }

  .fields-row .role-field {
    flex: 1 1 12rem;
    min-width: 12rem;
  }

  .fields-row .role-field :global(.role-select) {
    flex: 1 1 auto;
  }

  .row input:not([type="checkbox"]) {
    flex: 1 1 auto;
    min-width: 6rem;
  }

  .state-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .state-target {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
  }

  .state-target .state-name {
    flex: 0 1 auto;
  }

  .state-id {
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--body-sm);
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .write-always {
    align-self: end;
    flex: 0 0 auto;
    padding-bottom: 0.35rem;
  }

  .top-row .field {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 8rem;
  }

  .top-row .value-field {
    flex: 1 1 12rem;
  }

  .top-row .target-field {
    flex: 1 1 14rem;
  }

  .target-line {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  /* The scope select stays compact; the state/logic name takes the rest. */
  .top-row .target-line select {
    flex: 0 0 auto;
    width: auto;
    max-width: 11rem;
  }

  .type {
    flex: 0 0 auto;
  }

  .row input.unit,
  .row input.decimals {
    flex: 0 0 auto;
    width: 5rem;
    min-width: 5rem;
    height: auto;
  }
</style>
