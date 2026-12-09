<script lang="ts">
  import type { OptionReference } from "#lib/config/option-references.ts";

  let {
    references,
    errors = [],
    busy = false,
  }: {
    references: OptionReference[];
    errors?: string[];
    busy?: boolean;
  } = $props();
</script>

<div class="option-references">
  {#if busy}
    <p class="hint text-muted">Checking references…</p>
  {:else}
    {#if errors.length}
      <p class="hint text-danger">
        References could not be checked:
        {errors.join("; ")}
      </p>
    {/if}
    {#if references.length === 0}
      {#if !errors.length}
        <p class="hint text-muted">No references found.</p>
      {/if}
    {:else}
      <p class="hint text-muted">
        {references.length}
        {references.length === 1 ? "reference" : "references"} — they are not
        rewritten.
      </p>
      <ul class="reference-list">
        {#each references as reference, index (index)}
          <li>
            <span class="reference-where"
              >{reference.instance
                ? `${reference.instance} · `
                : ""}{reference.document} · {reference.path}</span
            >
            <code class="reference-snippet">{reference.snippet}</code>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .reference-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    max-height: 14rem;
    overflow-y: auto;
  }

  .reference-list li {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: 0.3rem 0.4rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 4px);
    background: var(--surface-container-low);
    min-width: 0;
  }

  .reference-where {
    font-family: var(--font-code);
    font-size: var(--body-sm);
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .reference-snippet {
    font-family: var(--font-code);
    font-size: var(--body-sm);
    overflow-wrap: anywhere;
  }
</style>
