<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import Icon from "#lib/components/common/Icon.svelte";
  import type { IPluginIndex, IPluginManifest } from "#lib/iplugin/manifest.ts";
  import { safeNavigatePath } from "#lib/iplugin/messages.ts";
  import { frameUrl, hostMessageAllowed, hubEntries } from "./host";

  let {
    index,
    error = "",
    base,
    namespace,
    theme,
  }: {
    index: IPluginIndex | null;
    error?: string;
    base: string;
    namespace: string;
    theme: "light" | "dark";
  } = $props();

  let selected = $state<IPluginManifest | null>(null);
  let frame = $state<HTMLIFrameElement | null>(null);
  let hostError = $state("");
  const entries = $derived(hubEntries(index));
  const primary = $derived(entries.filter((plugin) => !plugin.optional));
  const optional = $derived(entries.filter((plugin) => plugin.optional));
  // One iPlugin needs no picker: open it directly.
  const solo = $derived(entries.length === 1 ? entries[0] : null);
  const active = $derived(selected ?? solo);
  // The built iPlugin derives its socket from the page host. In Vite dev that
  // is the dev server, which has no broker socket; point it at the broker the
  // SPA itself uses. Production keeps its relative `../` base.
  const devSocket = import.meta.env.DEV
    ? String(import.meta.env.VITE_SOCKET_URL ?? "")
    : "";
  const frameSrc = $derived(
    active
      ? frameUrl(
          base,
          active,
          index?.builtAt ?? 0,
          namespace,
          theme,
          true,
          devSocket,
        )
      : "",
  );
  const externalSrc = $derived(
    active
      ? frameUrl(
          base,
          active,
          index?.builtAt ?? 0,
          namespace,
          theme,
          false,
          devSocket,
        )
      : "",
  );

  $effect(() => {
    if (selected && !entries.some((entry) => entry.id === selected?.id)) {
      selected = null;
    }
  });

  $effect(() => {
    if (!frame?.contentWindow || !active) return;
    frame.contentWindow.postMessage(
      { type: "theme", dark: theme === "dark" },
      globalThis.location.origin,
    );
  });

  onMount(() => {
    const listener = (event: MessageEvent) => {
      const message = event.data;
      if (
        !hostMessageAllowed(
          message,
          event.origin,
          globalThis.location.origin,
          event.source,
          frame?.contentWindow,
        )
      ) {
        return;
      }
      if (message.type === "navigate") {
        const path = safeNavigatePath(message.path);
        // The main UI is a hash SPA: goto("/states") would leave the app.
        if (path) void goto(`#${path}`);
      } else if (message.type === "error") {
        hostError = message.message;
      }
    };
    globalThis.window.addEventListener("message", listener);
    return () => globalThis.window.removeEventListener("message", listener);
  });
</script>

<div class="iplugin-hub" class:solo={!!solo}>
  {#if !solo}
    <div class="iplugin-list card">
      {#snippet pluginRow(plugin: IPluginManifest)}
        <button
          type="button"
          class="iplugin-row"
          class:active={selected?.id === plugin.id}
          onclick={() => {
            selected = plugin;
            hostError = "";
          }}
        >
          <Icon value={plugin.icon || "widgets"} size={22} />
          <span class="iplugin-name">{plugin.title}</span>
          {#if plugin.description}
            <span class="hint text-muted iplugin-desc"
              >{plugin.description}</span
            >
          {/if}
        </button>
      {/snippet}

      {#each primary as plugin (plugin.id)}
        {@render pluginRow(plugin)}
      {/each}
      {#if optional.length}
        <p class="iplugin-group label-mono text-muted">Optional</p>
        {#each optional as plugin (plugin.id)}
          {@render pluginRow(plugin)}
        {/each}
      {/if}
      {#if !entries.length}
        <p class="hint text-muted">No iPlugins are installed.</p>
      {/if}
      {#if error}<p class="hint text-danger">{error}</p>{/if}
    </div>
  {/if}

  {#if active}
    <div class="iplugin-frame card">
      <div class="frame-head">
        <span class="iplugin-name">{active.title}</span>
        <a
          class="btn btn-sm"
          href={externalSrc}
          target="_blank"
          rel="noreferrer">Open in new tab</a
        >
      </div>
      {#if hostError}<p class="hint text-danger">{hostError}</p>{/if}
      <iframe bind:this={frame} src={frameSrc} title={active.title}></iframe>
    </div>
  {:else}
    <div class="card iplugin-empty">
      <p class="hint text-muted">Select an iPlugin to open it.</p>
    </div>
  {/if}
</div>

<style>
  .iplugin-hub {
    display: grid;
    grid-template-columns: minmax(15rem, 18rem) minmax(0, 1fr);
    gap: 1rem;
    align-items: start;
  }

  .iplugin-hub.solo {
    grid-template-columns: minmax(0, 1fr);
  }

  .iplugin-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem;
  }

  .iplugin-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    width: 100%;
    padding: 0.6rem;
    border: 1px solid transparent;
    border-radius: var(--border-radius-sm, 6px);
    background: transparent;
    color: var(--text-color);
    text-align: left;
    cursor: pointer;
  }

  .iplugin-row:hover {
    background: var(--row-hover);
  }

  .iplugin-row.active {
    border-color: var(--primary-color);
    background: var(--row-hover);
  }

  .iplugin-name {
    font-weight: 600;
  }

  .iplugin-group {
    margin: 0.5rem 0 0.1rem;
    padding: 0 0.6rem;
  }

  .iplugin-desc {
    width: 100%;
    line-height: 1.3;
  }

  .iplugin-frame {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    min-width: 0;
  }

  .frame-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  iframe {
    width: 100%;
    height: calc(100vh - 14rem);
    min-height: 24rem;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 6px);
    background: var(--surface-color);
  }

  .iplugin-empty {
    padding: 1rem;
  }

  @media (max-width: 820px) {
    .iplugin-hub {
      grid-template-columns: minmax(0, 1fr);
    }

    iframe {
      height: 70vh;
    }
  }
</style>
