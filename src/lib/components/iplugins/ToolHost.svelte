<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { safeNavigatePath } from "#lib/iplugin/messages.ts";
  import type { IPluginManifest } from "#lib/iplugin/manifest.ts";
  import { hostMessageAllowed, toolFrameUrl } from "./host";
  import { toolStandaloneUrl } from "#lib/iplugin/tool-links.ts";

  let {
    entry,
    builtAt,
    base,
    namespace,
    theme,
    query = {},
    onQuery,
  }: {
    entry: IPluginManifest;
    builtAt: number;
    base: string;
    namespace: string;
    theme: "light" | "dark";
    query?: Record<string, string>;
    /** The tool reported its internal tab while embedded. */
    onQuery?: (query: Record<string, string>) => void;
  } = $props();

  const devSocket = import.meta.env.DEV
    ? String(import.meta.env.VITE_SOCKET_URL ?? "")
    : "";
  const src = $derived(
    toolFrameUrl(base, entry, builtAt, namespace, theme, query, devSocket),
  );
  // The iframe keeps its initial query; Open in tab follows the live tab.
  let liveQuery = $derived(query);
  const standalone = $derived(
    toolStandaloneUrl(base, entry, builtAt, liveQuery),
  );

  let frame = $state<HTMLIFrameElement | null>(null);
  let hostError = $state("");

  $effect(() => {
    if (!frame?.contentWindow) return;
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
        if (path) void goto(`#${path}`);
      } else if (message.type === "error") {
        hostError = message.message;
      } else if (message.type === "query") {
        liveQuery = message.query;
        onQuery?.(message.query);
      }
    };
    globalThis.window.addEventListener("message", listener);
    return () => globalThis.window.removeEventListener("message", listener);
  });
</script>

<div class="tool-host card">
  <div class="frame-head">
    <span class="tool-name">{entry.title}</span>
    <a class="btn btn-sm" href={standalone} target="_blank" rel="noreferrer"
      >Open in tab</a
    >
  </div>
  {#if hostError}<p class="hint text-danger">{hostError}</p>{/if}
  <iframe bind:this={frame} {src} title={entry.title}></iframe>
</div>

<style>
  .tool-host {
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

  .tool-name {
    font-weight: 600;
  }

  iframe {
    width: 100%;
    height: calc(100vh - 14rem);
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-sm, 6px);
    background: var(--surface-color);
  }
</style>
