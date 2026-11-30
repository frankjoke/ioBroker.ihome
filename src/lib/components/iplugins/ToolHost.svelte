<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { safeNavigatePath } from "#lib/iplugin/messages.ts";
  import type { IPluginManifest } from "#lib/iplugin/manifest.ts";
  import { hostMessageAllowed, toolFrameUrl } from "./host";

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
  const devWeb = import.meta.env.DEV
    ? String(import.meta.env.VITE_IOBROKER_ORIGIN ?? "")
    : "";
  const src = $derived(
    toolFrameUrl(base, entry, builtAt, namespace, theme, query, devSocket) +
      (devWeb ? `&webBase=${encodeURIComponent(devWeb)}` : ""),
  );

  let frame = $state<HTMLIFrameElement | null>(null);
  let hostError = $state("");

  /** Called by the main bar when one of the tool's tabs is clicked. */
  export function selectTab(tab: string): void {
    frame?.contentWindow?.postMessage(
      { type: "selectTab", tab },
      globalThis.location.origin,
    );
  }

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
        onQuery?.(message.query);
      }
    };
    globalThis.window.addEventListener("message", listener);
    return () => globalThis.window.removeEventListener("message", listener);
  });
</script>

<div class="tool-host">
  {#if hostError}<p class="hint text-danger">{hostError}</p>{/if}
  <iframe bind:this={frame} {src} title={entry.title}></iframe>
</div>

<style>
  .tool-host {
    display: flex;
    flex-direction: column;
    min-width: 0;
    height: calc(100dvh - 4.5rem);
  }

  iframe {
    width: 100%;
    height: 100%;
    border: 0;
    background: transparent;
  }
</style>
