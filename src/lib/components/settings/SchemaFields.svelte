<script lang="ts">
  import type { SettingsField } from "#adapter/settings-schema.ts";
  import {
    selectChoices,
    structuredValue,
    valueProblem,
    visibleFields,
    type ArrayHooks,
  } from "#lib/config/schema-values.ts";
  import SchemaFields from "./SchemaFields.svelte";
  import SchemaRows from "./SchemaRows.svelte";
  import {
    lookupMac,
    lookupTelegramChat,
    testTelegramChat,
  } from "#lib/stores/plugins.svelte.ts";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import ColorSelect from "#lib/components/common/ColorSelect.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import IconPicker from "#lib/components/common/IconPicker.svelte";
  import SourcePicker from "#lib/components/discovery/SourcePicker.svelte";

  let {
    schema,
    value,
    onchange,
    hooks,
    context = undefined,
  }: {
    schema: SettingsField[];
    value: Record<string, unknown>;
    onchange: (name: string, next: unknown) => void;
    hooks?: Record<string, ArrayHooks>;
    /** Top-level settings values, for fields whose options read a sibling array. */
    context?: Record<string, unknown>;
  } = $props();

  const shown = $derived(visibleFields(schema, value));
  const compactFlow = $derived(schema.some((field) => field.compact === true));

  function set(name: string, next: unknown): void {
    onchange(name, next);
  }

  function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  let lookupBusy = $state("");
  let lookupError = $state("");
  let lookupErrorField = $state("");
  let lookupNote = $state("");
  let lookupNoteField = $state("");
  let actionBusy = $state("");
  let actionError = $state("");
  let actionErrorField = $state("");
  let actionNote = $state("");
  let actionNoteField = $state("");
  let statePickerFor = $state("");
  let iconPickerFor = $state("");

  /** Fill a `lookup: "mac"` field from the same object's host. */
  async function findMac(field: SettingsField): Promise<void> {
    const host = String(value.host ?? "").trim();
    if (!host) {
      lookupErrorField = field.name;
      lookupError = "Enter the host first.";
      return;
    }
    lookupBusy = field.name;
    lookupError = "";
    lookupErrorField = field.name;
    lookupNote = "";
    lookupNoteField = "";
    try {
      const mac = await lookupMac(host);
      if (!mac) {
        lookupError = "No MAC in the neighbour table — is the device online?";
        return;
      }
      set(field.name, mac);
    } catch (error) {
      lookupError = error instanceof Error ? error.message : String(error);
    } finally {
      lookupBusy = "";
    }
  }

  /** Fill a `lookup: "telegram-chat"` field from the token's getUpdates. */
  async function findTelegramChat(field: SettingsField): Promise<void> {
    const token = String(value.token ?? "").trim();
    if (!token) {
      lookupErrorField = field.name;
      lookupError = "Enter the bot token first.";
      return;
    }
    lookupBusy = field.name;
    lookupError = "";
    lookupErrorField = "";
    lookupNote = "";
    lookupNoteField = "";
    try {
      const found = await lookupTelegramChat(token);
      set(field.name, found.chatId);
      lookupNote = found.title
        ? `Detected chat ${found.chatId} (${found.title})`
        : `Detected chat ${found.chatId}`;
      lookupNoteField = field.name;
    } catch (error) {
      lookupError = error instanceof Error ? error.message : String(error);
      lookupErrorField = field.name;
    } finally {
      lookupBusy = "";
    }
  }

  /** Send the Telegram plugin's test message using the entered fields. */
  async function testTelegramMessage(field: SettingsField): Promise<void> {
    const token = String(value.token ?? "").trim();
    const chatId = String(value[field.name] ?? "").trim();
    actionErrorField = field.name;
    actionNoteField = "";
    actionNote = "";
    if (!token) {
      actionError = "Enter the bot token first.";
      return;
    }
    if (!chatId) {
      actionError = "Detect or enter the default chat ID first.";
      return;
    }
    actionBusy = field.name;
    actionError = "";
    actionErrorField = "";
    try {
      const sent = await testTelegramChat(token, chatId);
      actionNote = sent.messageId
        ? `Test message sent to ${chatId} (message ${sent.messageId})`
        : `Test message sent to ${chatId}`;
      actionNoteField = field.name;
    } catch (error) {
      actionError = error instanceof Error ? error.message : String(error);
      actionErrorField = field.name;
    } finally {
      actionBusy = "";
    }
  }

  function selectOptions(field: SettingsField) {
    return selectChoices(field, context ?? value, value[field.name]);
  }

  function textValue(field: SettingsField): string {
    const current = value[field.name];
    return typeof current === "string" ? current : "";
  }

  function jsonValue(field: SettingsField): string {
    const current = value[field.name];
    return typeof current === "string"
      ? current
      : JSON.stringify(current ?? "", null, 2);
  }

  function fieldProblem(field: SettingsField): string | null {
    return valueProblem(field, value[field.name]);
  }

  function asArray(field: SettingsField): unknown {
    const parsed = structuredValue(field, value[field.name]);
    return "value" in parsed ? parsed.value : value[field.name];
  }

  function objectValue(field: SettingsField): Record<string, unknown> {
    const parsed = structuredValue(field, value[field.name]);
    return "value" in parsed ? asRecord(parsed.value) : {};
  }
</script>

<div class="schema-fields" class:compact-flow={compactFlow}>
  {#each shown as field (field.name)}
    {@const problem = fieldProblem(field)}
    <div
      class="field"
      class:wide={field.type === "object" || field.type === "array"}
      class:compact={field.compact === true}
    >
      <span class="label-mono">{field.label}</span>
      {#if field.type === "boolean"}
        <label class="check">
          <input
            type="checkbox"
            checked={value[field.name] === undefined
              ? field.default === true
              : value[field.name] === true}
            disabled={field.readonly}
            onchange={(event) => set(field.name, event.currentTarget.checked)}
          />
          <span
            >{value[field.name] === undefined
              ? field.default === true
                ? "on"
                : "off"
              : value[field.name] === true
                ? "on"
                : "off"}</span
          >
        </label>
      {:else if field.type === "select"}
        <select
          value={String(value[field.name] ?? "")}
          disabled={field.readonly}
          onchange={(event) => set(field.name, event.currentTarget.value)}
        >
          {#if field.placeholder}
            <option value="">{field.placeholder}</option>
          {/if}
          {#each selectOptions(field) as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      {:else if field.type === "number"}
        <input
          type="number"
          value={typeof value[field.name] === "number" ? value[field.name] : ""}
          disabled={field.readonly}
          oninput={(event) =>
            set(
              field.name,
              event.currentTarget.value === ""
                ? undefined
                : Number(event.currentTarget.value),
            )}
        />
      {:else if field.type === "json"}
        <textarea
          class="json"
          rows="5"
          spellcheck="false"
          value={jsonValue(field)}
          oninput={(event) => set(field.name, event.currentTarget.value)}
        ></textarea>
      {:else if field.type === "color"}
        <ColorSelect
          label={field.label}
          value={textValue(field) || undefined}
          onChange={(next) => set(field.name, next ?? "")}
        />
      {:else if field.type === "state"}
        <div class="lookup-row">
          <input
            type="text"
            value={String(value[field.name] ?? "")}
            placeholder={field.placeholder}
            disabled={field.readonly}
            oninput={(event) => set(field.name, event.currentTarget.value)}
          />
          <IconButton
            icon="search"
            label="Choose state"
            title="Choose a state"
            disabled={field.readonly}
            onclick={() => (statePickerFor = field.name)}
          />
        </div>
        {#if statePickerFor === field.name}
          <SourcePicker
            mode="state"
            title="Choose state"
            currentState={String(value[field.name] ?? "")}
            onState={(stateId) => {
              set(field.name, stateId);
              statePickerFor = "";
            }}
            onClose={() => (statePickerFor = "")}
          />
        {/if}
      {:else if field.type === "icon"}
        <div class="lookup-row">
          <input
            type="text"
            value={String(value[field.name] ?? "")}
            placeholder={field.placeholder}
            disabled={field.readonly}
            oninput={(event) => set(field.name, event.currentTarget.value)}
          />
          {#if textValue(field)}
            <Icon value={textValue(field)} size={18} />
          {/if}
          <IconButton
            icon="search"
            label="Choose icon"
            title="Choose an icon"
            disabled={field.readonly}
            onclick={() => (iconPickerFor = field.name)}
          />
        </div>
        {#if iconPickerFor === field.name}
          <IconPicker
            icon={textValue(field)}
            onPick={(next) => {
              set(field.name, next);
              iconPickerFor = "";
            }}
            onClose={() => (iconPickerFor = "")}
          />
        {/if}
      {:else if field.type === "object"}
        <div class="section-panel nested">
          <SchemaFields
            schema={field.fields ?? []}
            value={objectValue(field)}
            onchange={(name, next) =>
              set(field.name, { ...objectValue(field), [name]: next })}
            {hooks}
            context={context ?? value}
          />
        </div>
      {:else if field.type === "array"}
        <SchemaRows
          {field}
          rows={asArray(field)}
          onchange={(next) => set(field.name, next)}
          hooks={hooks?.[field.name]}
          context={context ?? value}
        />
      {:else}
        <div class="lookup-row">
          <input
            type="text"
            value={String(value[field.name] ?? "")}
            placeholder={field.placeholder}
            disabled={field.readonly}
            oninput={(event) => set(field.name, event.currentTarget.value)}
          />
          {#if field.lookup === "mac"}
            <IconButton
              icon="search"
              label="Find the MAC for this host"
              title="Read the MAC from the local neighbour table"
              disabled={lookupBusy === field.name || field.readonly}
              onclick={() => void findMac(field)}
            />
          {:else if field.lookup === "telegram-chat"}
            <button
              type="button"
              class="btn btn-outline btn-sm"
              disabled={
                lookupBusy === field.name ||
                actionBusy === field.name ||
                field.readonly
              }
              onclick={() => void findTelegramChat(field)}
            >
              {lookupBusy === field.name ? "Detecting…" : "Detect chat ID"}
            </button>
          {/if}
          {#if field.action === "telegram-test"}
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={
                actionBusy === field.name ||
                lookupBusy === field.name ||
                field.readonly
              }
              onclick={() => void testTelegramMessage(field)}
            >
              {actionBusy === field.name ? "Sending…" : "Send test message"}
            </button>
          {/if}
        </div>
        {#if lookupError && lookupErrorField === field.name}
          <span class="hint text-danger">{lookupError}</span>
        {/if}
        {#if lookupNote && lookupNoteField === field.name}
          <span class="hint text-muted">{lookupNote}</span>
        {/if}
        {#if actionError && actionErrorField === field.name}
          <span class="hint text-danger">{actionError}</span>
        {/if}
        {#if actionNote && actionNoteField === field.name}
          <span class="hint text-muted">{actionNote}</span>
        {/if}
      {/if}
      {#if field.description}
        <span class="hint text-muted">{field.description}</span>
      {/if}
      {#if problem}
        <span class="hint text-danger">{problem}</span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .schema-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.6rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .wide {
    grid-column: 1 / -1;
  }
  .schema-fields.compact-flow {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
  }
  .compact-flow .field {
    flex: 1 1 11rem;
  }
  .compact-flow .field.compact {
    flex: 0 0 6rem;
    width: 6rem;
  }
  .compact-flow .field.compact select {
    width: 100%;
  }
  .compact-flow .field.wide {
    flex: 1 1 100%;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-size: var(--label-mono-size);
    cursor: pointer;
  }
  .nested {
    padding: 0.5rem;
  }
  .lookup-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .lookup-row input {
    flex: 1 1 8rem;
    min-width: 0;
  }
  .lookup-row .btn {
    flex: 0 0 auto;
    white-space: nowrap;
  }
  .json {
    width: 100%;
    font-family: var(--font-code);
    font-size: var(--body-sm);
    resize: vertical;
  }
  .text-danger {
    color: var(--danger-color);
  }
</style>
