<script lang="ts">
  import { libraryChoices, type SnippetMode } from "#lib/config/snippets.ts";
  import { getFunctions } from "#lib/stores/functions.svelte.ts";
  import { getFormulas } from "#lib/stores/formulas.svelte.ts";
  import {
    ensurePluginContributions,
    getPluginContributions,
    pluginContributionsProblem,
  } from "#lib/stores/plugin-contributions.svelte.ts";
  import { getPluginsVersion } from "#lib/stores/plugins.svelte.ts";

  let {
    mode = "both",
    allowFunctions = false,
    onInsert,
    onBeforeOpen,
    label = "Insert a code template",
  }: {
    mode?: SnippetMode;
    /** Include callables, inserted as fn(name, …args) calls. */
    allowFunctions?: boolean;
    onInsert: (text: string, selection?: { from: number; to: number }) => void;
    onBeforeOpen?: () => void;
    label?: string;
  } = $props();

  $effect(() => {
    getPluginsVersion();
    void ensurePluginContributions();
  });

  const pluginSet = $derived(getPluginContributions());
  const choices = $derived(
    libraryChoices(
      getFunctions(),
      getFormulas(),
      mode,
      pluginSet.functions,
      pluginSet.formulas,
      allowFunctions,
    ),
  );
  const functions = $derived(
    choices.filter((entry) => entry.callable === true),
  );
  const snippets = $derived(choices.filter((entry) => entry.callable !== true));
  const byId = $derived(new Map(choices.map((entry) => [entry.id, entry])));

  function pick(choice: (typeof choices)[number]): void {
    if (choice.callable === true) {
      const args = choice.params ?? [];
      const prefix = args.length
        ? `fn(${JSON.stringify(choice.name)}, `
        : `fn(${JSON.stringify(choice.name)}`;
      const text = args.length ? `${prefix}${args.join(", ")})` : `${prefix})`;
      const selection = args.length
        ? { from: prefix.length, to: prefix.length + args[0].length }
        : { from: text.length - 1, to: text.length - 1 };
      onInsert(text, selection);
      return;
    }
    onInsert(choice.code);
  }
</script>

<select
  aria-label={label}
  title={label}
  value=""
  onmousedown={() => onBeforeOpen?.()}
  onchange={(event) => {
    const select = event.currentTarget;
    const choice = byId.get(select.value);
    select.selectedIndex = 0;
    if (choice) pick(choice);
  }}
>
  <option value="">— insert —</option>
  {#if functions.length}
    <optgroup label="ƒ Functions">
      {#each functions as entry (entry.id)}
        <option value={entry.id} title={entry.description ?? undefined}
          >{entry.name}</option
        >
      {/each}
    </optgroup>
  {/if}
  {#if snippets.length}
    <optgroup label="<> Snippets">
      {#each snippets as entry (entry.id)}
        <option value={entry.id} title={entry.description ?? undefined}
          >{entry.name}</option
        >
      {/each}
    </optgroup>
  {/if}
</select>

{#if pluginContributionsProblem() || pluginSet.problems.length}
  <p class="hint text-danger">
    {pluginContributionsProblem() || pluginSet.problems.join(" ")}
  </p>
{/if}
