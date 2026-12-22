<script lang="ts">
  import {
    derivePin,
    pinDefProblem,
    type PinDef,
  } from "#lib/config/pin-pattern.ts";

  let {
    value = $bindable(),
    label = "PIN",
    required = false,
    allowOff = true,
  }: {
    value: PinDef | undefined;
    label?: string;
    required?: boolean;
    allowOff?: boolean;
  } = $props();

  let now = $state(new Date());
  $effect(() => {
    const timer = setInterval(() => (now = new Date()), 15_000);
    return () => clearInterval(timer);
  });

  const mode = $derived(value?.kind ?? (allowOff ? "off" : "static"));
  const problem = $derived(value ? pinDefProblem(value) : null);
  const current = $derived(value && !problem ? derivePin(value, now) : null);

  function setMode(next: "off" | "static" | "variable"): void {
    if (next === "off" && !allowOff) return;
    value =
      next === "off"
        ? undefined
        : next === "static"
          ? { kind: "static", value: "" }
          : { kind: "variable", pattern: "" };
  }

  function setText(text: string): void {
    if (!value) return;
    value =
      value.kind === "static"
        ? { kind: "static", value: text }
        : { kind: "variable", pattern: text };
  }
</script>

<div class="field pin-def">
  <span class="label-mono">{label}{required ? " (required)" : ""}</span>
  <div class="row">
    <select
      aria-label={`${label} mode`}
      value={mode}
      onchange={(e) =>
        setMode(e.currentTarget.value as "off" | "static" | "variable")}
    >
      {#if allowOff}
        <option value="off">Off</option>
      {/if}
      <option value="static">Static digits</option>
      <option value="variable">Variable from date/time</option>
    </select>
    {#if value}
      <input
        type="text"
        inputmode={value.kind === "static" ? "numeric" : "text"}
        maxlength={value.kind === "static" ? 6 : 40}
        placeholder={value.kind === "static" ? "4-6 digits" : "month:day2-3"}
        value={value.kind === "static" ? value.value : value.pattern}
        oninput={(e) => setText(e.currentTarget.value)}
        aria-label={`${label} value`}
      />
    {/if}
  </div>
  {#if value?.kind === "variable"}
    <span class="hint text-muted">
      Tokens: year, year2, month, month2, day, day2, hour, hour1, hour2 ·
      optional offset e.g. <code>-3</code>.
    </span>
  {/if}
  {#if problem}
    <span class="hint text-danger">{problem}</span>
  {:else if value}
    <span class="hint text-muted">
      Current PIN: <strong class="mono">{current ?? "— (not valid now)"}</strong>
    </span>
  {/if}
</div>

<style>
  .pin-def {
    gap: 0.25rem;
  }
  .row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .row select {
    flex: 0 0 auto;
  }
  .row input {
    flex: 1 1 auto;
    min-width: 0;
  }
</style>
