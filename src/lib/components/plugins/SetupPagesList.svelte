<script lang="ts">
  import { page as route } from "$app/state";
  import { appBase } from "#lib/config/app-base.ts";
  import { BUILTIN_PAGES, adminPageHref } from "#lib/config/builtin-pages.ts";
  import { pluginPageHref } from "#lib/config/plugin-pages.ts";
  import { adapterIcon, pluginPageIcon } from "#lib/config/icon-ops.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";
  import { withoutSecured } from "#lib/config/secured.ts";
  import { getPluginPages } from "#lib/stores/plugin-pages.svelte.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import Icon from "#lib/components/common/Icon.svelte";

  const routeId = $derived(route.route?.id ?? "/");
  const appBasePath = $derived(appBase().replace(/\/$/, ""));
  const builtinPages = $derived(withoutSecured(BUILTIN_PAGES, isLocalUi()));
  const pluginPages = $derived(getPluginPages().pages);
  const adminIcon = $derived(
    adapterIcon(ioBroker.objects as Map<string, any>, "admin"),
  );
  const adminTab = $derived.by(() => {
    if (routeId !== "/admin") return "overview";
    const hash = route.url.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    const tab = new URLSearchParams(query).get("tab") ?? "";
    return tab === "objects" || tab === "enums" ? tab : "overview";
  });

  function pageIcon(page: { icon: string; url: string }) {
    return pluginPageIcon(ioBroker.objects as Map<string, any>, page);
  }
</script>

<div class="card pages-list">
  {#each builtinPages as entry (entry.id)}
    {@const active = routeId === "/admin" && adminTab === entry.tab}
    <a
      class="page-row"
      class:active
      href={adminPageHref(entry.tab, appBasePath)}
      aria-current={active ? "page" : undefined}
    >
      {#if entry.id === "admin" && adminIcon}
        <Icon value={adminIcon.value} owner={adminIcon.owner} size={20} />
      {:else if entry.svg}
        <Icon
          value={entry.svg}
          data={{ $color: "var(--text-color)" }}
          size={20}
        />
      {:else}
        <span class="material-symbols-outlined" aria-hidden="true"
          >{entry.glyph}</span
        >
      {/if}
      <span class="page-name">{entry.title}</span>
      <span class="page-meta text-muted">{entry.meta}</span>
    </a>
  {/each}

  {#each pluginPages as page (page.id)}
    {@const icon = pageIcon(page)}
    {@const active = routeId === "/plugin/[id]" && route.params?.id === page.id}
    {#if page.open === "tab"}
      <a class="page-row" href={page.url} target="_blank" rel="noopener">
        <Icon
          value={icon?.value ?? "web_asset"}
          owner={icon?.owner}
          size={20}
        />
        <span class="page-name">{page.title}</span>
        <span class="material-symbols-outlined page-meta" aria-hidden="true"
          >open_in_new</span
        >
      </a>
    {:else}
      <a
        class="page-row"
        class:active
        href={pluginPageHref(page.id, appBasePath)}
        aria-current={active ? "page" : undefined}
      >
        <Icon
          value={icon?.value ?? "web_asset"}
          owner={icon?.owner}
          size={20}
        />
        <span class="page-name">{page.title}</span>
      </a>
    {/if}
  {/each}

  {#if builtinPages.length === 0 && pluginPages.length === 0}
    <p class="hint text-muted">No pages are configured.</p>
  {/if}
</div>

<style>
  .pages-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem;
  }

  .page-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.6rem;
    border: 1px solid transparent;
    border-radius: var(--border-radius-sm, 6px);
    color: var(--text-color);
    text-decoration: none;
  }

  .page-row:hover {
    background: var(--row-hover);
  }

  .page-row.active {
    border-color: var(--primary-color);
    background: var(--row-hover);
  }

  .page-name {
    font-weight: 600;
  }

  .page-meta {
    margin-left: auto;
    font-size: var(--body-sm);
  }
</style>
