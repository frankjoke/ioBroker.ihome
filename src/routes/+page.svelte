<script lang="ts">
  import DisplayPage from "#lib/components/display/DisplayPage.svelte";
  import { getPageRegistry, view } from "#lib/stores/pages.svelte.js";
  import { getActiveUser } from "#lib/config/access.svelte.ts";
  import { visiblePages } from "#lib/config/users.ts";

  const pages = $derived(
    visiblePages(getActiveUser(), getPageRegistry().pages ?? []),
  );
  // A wall tablet reboots on the page you left it on; a page that no longer
  // exists falls back to the first one.
  const current = $derived(
    pages.find((p) => p.id === view.lastPage) ?? pages[0],
  );
</script>

<svelte:head>
  <title>iHome</title>
</svelte:head>

{#if current}
  <DisplayPage page={current} />
{:else}
  <p class="text-muted hint no-pages">No pages are assigned to your user.</p>
{/if}
