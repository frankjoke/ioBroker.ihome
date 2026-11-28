<script lang="ts">
  import { page as route } from "$app/state";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { getStorage } from "#lib/tools.svelte.js";
  import { adminPageUrl } from "#lib/transport.ts";
  import { isLocalUi } from "#lib/config/session-locality.svelte.ts";

  const storage = getStorage();
  /** The ioBroker Admin tabs are local-only (see builtin-pages.ts). */
  const local = $derived(isLocalUi());

  /** The hash router keeps `?tab=` inside the hash, not in `searchParams`. */
  function adminTab(): string {
    const hash = route.url.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    const tab = new URLSearchParams(query).get("tab") ?? "";
    return tab === "objects" || tab === "enums" ? tab : "overview";
  }

  /** The configured admin port, so a non-default admin instance still opens
   *  from the host this page was served from. */
  const adminPort = $derived(
    Number(
      (ioBroker.objects as unknown as Map<string, any>).get(
        "system.adapter.admin.0",
      )?.native?.port,
    ) || undefined,
  );

  /** The stored Host:Port may hold an unsaved edit; when it is empty the live
   *  broker address decides where the admin UI is. */
  const url = $derived(
    adminPageUrl({
      hostPort: storage.hostPort,
      adminUrl: storage.adminUrl,
      brokerUrl: ioBroker.brokerUrl,
      cloudHost: storage.cloudHost,
      adminPort,
      protocol: typeof location === "undefined" ? "http:" : location.protocol,
      host: typeof location === "undefined" ? "" : location.host,
      tab: adminTab(),
    }),
  );
</script>

<svelte:head>
  <title>Admin - iHome</title>
</svelte:head>

<div class="admin-page">
  {#if local}
    <iframe src={url} title="ioBroker Admin"></iframe>
  {:else}
    <p class="blocked text-muted">
      The ioBroker Admin page is only available on the local network.
    </p>
  {/if}
</div>

<style>
  /* The admin UI is a full page of its own: no local heading, the bar's
     "Plugins › Admin" already names it. */
  .admin-page {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    min-height: 24rem;
  }

  .blocked {
    margin: 0;
    padding: 2rem;
    text-align: center;
  }

  iframe {
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
    border: 0;
    background-color: var(--surface-color);
  }
</style>
