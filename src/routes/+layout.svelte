<script>
  import "../app.css";
  import { onMount, tick, untrack } from "svelte";
  import { appBase } from "#lib/config/app-base.ts";
  import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import { building, dev } from "$app/env";
  import {
    DEFAULT_NAMESPACE,
    ioBrokerStart,
  } from "#lib/ioBrokerConnect.svelte.js";
  import { FALLBACK_BROKER } from "#lib/broker-config.ts";
  import { cloudPageUrl, shouldJumpToCloud } from "#lib/transport.ts";
  import { resolveNamespace } from "#lib/config/namespace-profile.ts";
  import { withPinCache } from "#lib/config/pin-cache.ts";
  import { SIZE_UNIT } from "#lib/config/size-ops.ts";
  import {
    APP_STORAGE_OPTIONS,
    defineStorage,
    canReload,
  } from "#lib/tools.svelte.js";
  import {
    loadUsedStates,
    reloadUsedStates,
    statesAreReady,
  } from "#lib/states.svelte.js";
  import { getPagesLoadKind } from "#lib/stores/pages.svelte.js";
  import {
    getCanonicalRegistry,
    getUsedStateIds,
  } from "#lib/stores/devices.svelte.ts";
  import { backfillDeviceEnums, initRegistry } from "#lib/registry.svelte.js";
  import { initFunctions } from "#lib/functions.svelte.js";
  import { initTemplateBundles } from "#lib/template-bundles.svelte.js";
  import { initVariables } from "#lib/variables.svelte.js";
  import {
    getPageRegistry,
    initPages,
    loadViewState,
    migrateLayout,
    waitForEnumCache,
  } from "#lib/stores/pages.svelte.js";
  import { initTemplates } from "#lib/stores/templates.svelte.js";
  import { initLogics } from "#lib/stores/logics.svelte.ts";
  import {
    applyOverrideValue,
    initOverrides,
  } from "#lib/stores/overrides.svelte.ts";
  import { overrideListId } from "#lib/config/source-overrides.ts";
  import {
    applyDeviceMigration,
    dryRunDeviceMigration,
  } from "#lib/stores/device-migration.svelte.ts";
  import { initPhone } from "#lib/stores/phone.svelte.ts";
  import { initPush } from "#lib/stores/push.svelte.ts";
  import { getTemplateRegistry } from "#lib/stores/templates.svelte.js";
  import { seedPages } from "#lib/config/pages-ops.ts";
  import { applyTheme, getTheme, themeStorage } from "#lib/theme.svelte.js";
  import { isValidPin } from "#lib/config/pin.svelte.ts";
  import {
    configGateNeeded,
    getActiveUser,
    initAccess,
    isAccessDenied,
    isAccessReady,
    needsUiPin,
    refreshAccess,
    unlockConfig,
    unlockUi,
  } from "#lib/config/access.svelte.ts";
  import { getUserList } from "#lib/stores/users.svelte.ts";
  import { routeAllowed } from "#lib/config/users.ts";
  import UserPinGate from "#lib/components/common/UserPinGate.svelte";
  import { effectiveUi, uiCss } from "#lib/config/ui-settings.ts";
  import { setAgeHalf } from "#lib/config/format.ts";
  import {
    getSettings,
    initSettings,
    updateSettings,
  } from "#lib/stores/settings.svelte.ts";
  import AppBar from "#lib/components/AppBar.svelte";
  import ToastHost from "#lib/components/common/ToastHost.svelte";
  import MessageToasts from "#lib/components/common/MessageToasts.svelte";
  import StateIdMenuHost from "#lib/components/common/StateIdMenuHost.svelte";
  import {
    connectionState,
    registerAliveState,
  } from "#lib/stores/connection.svelte.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";
  import { initIconPool } from "#lib/stores/icon-pool.svelte.ts";
  import { initHistoryDerived } from "#lib/stores/history-derived.svelte.ts";
  import {
    applySparklinesValue,
    initSparklines,
    sparkListId,
  } from "#lib/stores/sparklines.svelte.ts";
  import { flushViews, patchView, readView } from "#lib/stores/page-view.ts";

  let { children } = $props();

  /** Display routes own the viewport; only configuration pages remember a place. */
  const remembersPosition = (id) => !!id && id !== "/" && !id.startsWith("/p/");

  let restoringScroll = true;

  // The last user scroll is the offset to remember; navigation itself never
  // writes one (SvelteKit also runs beforeNavigate for the initial load).
  const rememberScroll = () => {
    if (restoringScroll) return;
    const id = page.route?.id;
    if (remembersPosition(id)) patchView(id, { scrollY: window.scrollY });
  };

  beforeNavigate(({ shallow, type }) => {
    if (shallow && type === "goto") return;

    flushViews();
  });

  /**
   * The content often arrives after the route does (documents, plugins), so the
   * saved offset is retried for a moment until the page is tall enough. A
   * wheel/touch/key cancels it, so returning never fights the user.
   */
  const restoreScroll = (target) => {
    restoringScroll = true;
    const started = performance.now();
    let cancelled = false;
    const finish = (save) => {
      if (cancelled) return;
      cancelled = true;
      restoringScroll = false;
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
      if (save) rememberScroll();
    };
    // A user scroll wins; a timeout keeps the stored target for the next visit.
    const stop = () => finish(true);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    const attempt = () => {
      if (cancelled) return;
      window.scrollTo({ top: target, behavior: "auto" });
      if (
        Math.abs(window.scrollY - target) <= 2 ||
        performance.now() - started > 2500
      ) {
        finish(false);
        return;
      }
      requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
  };

  const restoreHere = () => {
    const id = page.route?.id;
    const y = remembersPosition(id) ? readView(id)?.scrollY : undefined;
    if (y === undefined) {
      restoringScroll = false;
      return;
    }
    void tick().then(() => restoreScroll(y));
  };

  afterNavigate(restoreHere);

  onMount(() => {
    window.addEventListener("scroll", rememberScroll, { passive: true });
    restoreHere(); // afterNavigate does not fire for the initial hash route
    const save = () => flushViews();
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", rememberScroll);
      window.removeEventListener("pagehide", save);
    };
  });

  const storage = defineStorage(...APP_STORAGE_OPTIONS);

  // A `?namespace=ihome.N` profile wins over the stored value; legacy stored
  // namespaces (`admin.0`, `iHome`, …) fall back to the default.
  const queryNamespace = (
    new URLSearchParams(location.search).get("namespace") ?? ""
  ).trim();
  const namespace = resolveNamespace(
    queryNamespace,
    storage.namespace,
    DEFAULT_NAMESPACE,
  );
  if (
    queryNamespace &&
    namespace === queryNamespace &&
    storage.namespace !== namespace
  ) {
    storage.namespace = namespace;
  }

  // Keep the profile in the address bar. Internal links are plain `#/…`
  // hrefs and drop the query; without this, a refresh falls back to the
  // stored namespace (and a fresh browser to ihome.0). The default instance
  // stays clean unless the URL asked for it explicitly.
  function pinNamespaceInUrl() {
    const url = new URL(location.href);
    if (url.searchParams.get("namespace") === namespace) return;
    if (namespace === DEFAULT_NAMESPACE && !queryNamespace) return;
    url.searchParams.set("namespace", namespace);
    history.replaceState(history.state, "", url);
  }

  afterNavigate(({ shallow, type }) => {
    if (shallow && type === "goto") return;

    return pinNamespaceInUrl();
  });

  $effect(() => {
    page.url.href;
    pinNamespaceInUrl();
  });

  onMount(() => {
    const pin = () => pinNamespaceInUrl();
    window.addEventListener("hashchange", pin);
    window.addEventListener("popstate", pin);
    return () => {
      window.removeEventListener("hashchange", pin);
      window.removeEventListener("popstate", pin);
    };
  });

  // Where the app talks to ioBroker is not decided here: the connect resolves
  // it (transport.ts) — an explicit address, the stored host:port, the web
  // adapter's own socket when one serves this page, or the admin port. The
  // info file has to be fetched for that, and connectIOBroker is async.
  const explicit =
    import.meta.env.VITE_SOCKET_URL ||
    new URLSearchParams(location.search).get("socket") ||
    "";
  const hostPort = storage.hostPort || FALLBACK_BROKER;
  // Automatic role/template icon defaults need the pool before the first tile
  // renders; the store waits for the connection itself.
  void initIconPool();

  const ioBroker = ioBrokerStart({
    namespace,
    explicit,
    hostPort,
    fetchInfo: (
      // The web adapter writes it inside the app's own directory (iqontrol
      // loads `_socket/info.js`), not next to it. The timeout matters: a broker
      // host that is down while the network is up must not leave the app
      // socket-less forever — after 2 s the rule table's fallback takes over.
    ) =>
      fetch(new URL("_socket/info.js", document.baseURI).href, {
        signal: AbortSignal.timeout(2000),
      })
        .then((r) => (r.ok ? r.text() : null))
        .catch(() => null),
  });

  /**
   * The cloud hand-over. On a phone or an installed PWA that is used at home
   * and away, a local ioBroker that cannot be reached means "try the cloud
   * page" — where the browser's iobroker.pro session is the login. Off by
   * default and never with an address the operator pinned (transport.ts
   * decides); a wall display stays on its own page and shows offline. Only a
   * page load that *never* connected jumps: a hiccup in a running session is
   * the client's own job to ride out, not a reason to change address. The
   * notice is on screen for a moment, so the move is not a mystery.
   */
  let cloudNotice = $state(false);
  let cloudJumped = false;
  let everConnected = false;
  $effect(() => {
    if (ioBroker.connected) everConnected = true;
  });
  const cloudTarget = $derived(
    shouldJumpToCloud({
      enabled: storage.cloudFallback === true,
      cloudHost: storage.cloudHost,
      explicit,
      hostPort,
      pageHost: location.host,
    }),
  );
  $effect(() => {
    if (cloudJumped || ioBroker.connected || !cloudTarget) return;
    // The connect gives up after 10 s; leave it a little room, then hand over.
    const timer = setTimeout(() => {
      if (cloudJumped || ioBroker.connected || everConnected) return;
      cloudJumped = true;
      cloudNotice = true;
      setTimeout(() => {
        // The connection may have come up while the notice was read.
        if (ioBroker.connected) return;
        const url = cloudPageUrl(storage.cloudHost, location.pathname);
        if (url) window.location.href = url;
      }, 2000);
    }, 12000);
    return () => clearTimeout(timer);
  });

  const current = $derived(String(page.route?.id ?? "/"));
  const accessRoute = $derived.by(() => {
    if (current !== "/tool/[id]") return current;
    const toolId = page.params?.id ?? "";
    const hash = page.url.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    return `/tool/${toolId}${query ? `?${query}` : ""}`;
  });
  const isConnected = $derived(!!ioBroker.connected);
  // The display routes own the whole viewport: no config header, no page
  // padding, no max width (spec §3). Their own slim bar is inside the page.
  // The layout route joins them: the spike renders the display behind its sheet,
  // so it needs the real width and no padding.
  const isDisplay = $derived(
    current === "/" || current.startsWith("/p/") || current === "/layout",
  );
  /** A page that is one embedded frame (Admin, a plugin page) owns the
   *  viewport too: no max width, padding or card frame inside app-main. */
  const isFramePage = $derived(
    current === "/admin" ||
      current === "/plugin/[id]" ||
      current.startsWith("/tool/"),
  );

  const activeUser = $derived(getActiveUser());
  const accessReady = $derived(isAccessReady());
  const accessDenied = $derived(isAccessDenied());
  const uiPinNeeded = $derived(needsUiPin());
  const configPinNeeded = $derived(!isDisplay && configGateNeeded());
  const routeOk = $derived(routeAllowed(activeUser, accessRoute));
  const pageLoading = $derived(
    isDisplay &&
      accessReady &&
      !accessDenied &&
      uiPinNeeded === false &&
      routeOk &&
      (!isConnected ||
        getPagesLoadKind() === null ||
        !statesAreReady()),
  );
  const connectMessage = $derived(
    !accessReady || !isConnected ? "Trying to connect…" : "Loading page…",
  );
  function setPinCache(patch) {
    storage.pinCache = withPinCache(storage.pinCache, namespace, patch);
  }
  /** The display defaults, published as custom properties for every component. */
  const ui = $derived(effectiveUi(getSettings()));

  // A wall display stays open for days; a periodic reload clears a socket that
  // died without an event. Display view mode only: config pages, the layout
  // editor, dialogs and the cog menu hold in-memory state. Visible pages only
  // (a phone in a pocket already reloads on return). Any config write restarts
  // the count, so configuring never meets a reload.
  $effect(() => {
    const minutes = ui.reloadMinutes;
    ioBroker.configChangedAt; // tracked: a config write re-arms the timer
    if (minutes <= 0) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && canReload())
        location.reload();
    }, minutes * 60_000);
    return () => clearInterval(id);
  });

  /**
   * The settings doc is the truth; the storage keys are its cache.
   * @param {Record<string, unknown>} s
   */
  function applySettings(s) {
    // The flag has no third state: an absent key means off (D-3), so a stale
    // cache can never claim the editor is locked.
    setPinCache({
      lockPencil: s.lockPencil === true,
      pinDisabled: s.pinDisabled === true,
      ...(isValidPin(s.pin) ? { pin: s.pin } : {}),
    });
    // Also a display rule, so it applies before the next redraw.
    setAgeHalf(s["ui.ageHalf"] !== false);
  }

  // The used set grows while the app loads (the registry and the pages arrive
  // after the first connect): subscribe again whenever it does, so no device
  // tile is left without live values. The connect itself subscribes once; this
  // covers everything after it, and a reconnect re-arms the same set.
  $effect(() => {
    void getUserList();
    untrack(() => refreshAccess());
  });

  $effect(() => {
    getUsedStateIds(); // tracked: the $state version and the id sets
    if (!ioBroker.connected) return;
    void initAccess(storage);
    ioBroker.syncSubscriptions();
    // Reconcile the push subscription on every app open, not only when the
    // Security tab's phone card happens to mount.
    initPush();
    // Fetch ids that only now became used (a raw slot source added in the
    // editor, a new control): subscribing alone does not load their value.
    void loadUsedStates();
    // Also the retry for a settings read that found no socket on first try.
    void initSettings(applySettings);
  });

  // Connection problems are sticky toasts: they stay until the state clears.
  // The short grace period keeps the initial connect attempt from flashing an
  // error toast.
  let lastConnection;
  let connectionTimer = null;
  $effect(() => {
    registerAliveState();
    const current = connectionState();
    if (current === lastConnection) return;
    lastConnection = current;
    if (connectionTimer) {
      clearTimeout(connectionTimer);
      connectionTimer = null;
    }
    if (current === "error") {
      toast.dismissKey("adapter");
      connectionTimer = setTimeout(() => {
        if (connectionState() === "error") {
          toast.error("No connection to ioBroker", {
            key: "connection",
            sticky: true,
          });
        }
      }, 2000);
    } else if (current === "warning") {
      toast.dismissKey("connection");
      toast.warning("iobroker.ihome adapter not running!", {
        key: "adapter",
        sticky: true,
      });
    } else if (current === "ok") {
      toast.dismissKey("connection");
      toast.dismissKey("adapter");
    } else {
      toast.dismissKey("connection");
    }
  });

  // Load all device states once the socket is up and the object cache is ready,
  // then again for any state objects that appear later. Pages read the shared
  // reactive ioBroker.states map directly.
  $effect(() => {
    if (!ioBroker.connected) return;
    void ioBroker.objects.size;
    void reloadUsedStates(); // Fill any device whose functions/favorites are empty from the broker's own
    // enum membership, once the enums are in (a no-op when nothing changed).
    void (async () => {
      // Settings carry the installation's size-unit marker; load them before
      // the registries so a migrated document is never doubled a second time.
      await initSettings(applySettings);
      await initHistoryDerived();
      await initSparklines();
      // both gates: the registry must be loaded and the enum cache populated
      await initRegistry();
      await waitForEnumCache();
      backfillDeviceEnums();
      // One-time bridge from a filter-based document to placements (A15). It
      // needs the pages *and* the complete device list, so it runs here and not
      // inside initPages (a partial device list would migrate sections to empty).
      // `initPages` is memoised: this is either the same load or the first one.
      await initPages(seedDisplayPages);
      // The v2 conversion needs the user templates (the chain's suggestions)
      // and the variable library (a source may name a variable, not a state).
      await initVariables();
      await initTemplates();
      await initLogics();
      await initOverrides();
      // Migrate from the *canonical* device list — a synchronous snapshot — not
      // from the enriched display store, which polls every 50ms and can still
      // hold the pre-backfill (or empty) device set (review C2). Without devices
      // the migration would freeze `tiles: []` into the user's document.
      const canonical = getCanonicalRegistry().devices ?? [];
      if (canonical.length) {
        await migrateLayout(canonical, getTemplateRegistry().templates);
        // The one-time device → override migration reports what it would do;
        // its write path (`applyDeviceMigration(true)`) is a user-confirmed
        // step and is never called from here.
        await dryRunDeviceMigration();
        // One-time device → override conversion: backups first, marker last.
        // Once the marker is set this refuses at once; the device code can then
        // be removed without touching a migrated installation.
        const migrated = await applyDeviceMigration(true);
        if (migrated.status === "ready") {
          console.info(
            `[migration] applied: changed=${migrated.changed}, ${migrated.log.length} note(s)`,
          );
        }
      }
      // The per-document markers are the durable record; this installation
      // marker stops an older client (whose parse drops them) from making the
      // next load double the sizes again.
      if (
        getSettings().sizeUnit !== SIZE_UNIT &&
        getPageRegistry().sizeUnit === SIZE_UNIT &&
        getCanonicalRegistry().sizeUnit === SIZE_UNIT &&
        getTemplateRegistry().sizeUnit === SIZE_UNIT
      ) {
        await updateSettings({ sizeUnit: SIZE_UNIT });
      }
    })();
  });

  /** The first-run page set: one Home page with a getting-started tile. */
  function seedDisplayPages() {
    return seedPages();
  }

  // Live config: a page that saves overrides or sparklines reaches every open
  // tool through the program state, no reload needed.
  $effect(() => {
    const value = ioBroker.states?.get?.(
      overrideListId(ioBroker.namespace),
    )?.val;
    if (value !== undefined) applyOverrideValue(value);
  });
  $effect(() => {
    const value = ioBroker.states?.get?.(sparkListId())?.val;
    if (value !== undefined) applySparklinesValue(value);
  });

  $effect(() => {
    // keep <html> in sync with the persisted theme
    themeStorage.theme;
    applyTheme();
  });

  onMount(() => {
    if (queryNamespace && namespace !== queryNamespace) {
      toast.warning(
        `Profile “${queryNamespace}” is not a valid iHome instance; using ${namespace}.`,
        { key: "namespace" },
      );
    }
    initRegistry();
    initFunctions();
    initTemplateBundles();
    initVariables();
    initTemplates();
    initLogics();
    initOverrides();
    // The phone reporter runs on every route: a PWA cold start on the
    // dashboard must register and heartbeat without opening Server & Security.
    initPhone();
    void initSettings(applySettings);
    void initHistoryDerived();
    void initSparklines();
    loadViewState();
    // Registered here rather than by SvelteKit: its own call uses
    // `updateViaCache: 'imports'`, and the ioBroker web adapter serves
    // service-worker.js with `Cache-Control: max-age=6000` — so the update
    // check could sit on a cached copy for 100 minutes and a deployed build
    // looked like it never arrived. `none` re-fetches the worker every time.
    if (!dev && !building && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register(`${appBase()}service-worker.js`, {
        updateViaCache: "none",
      });
    }
    // Seed the display pages from the broker's own enums, once (spec §9).
    initPages(seedDisplayPages);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (getTheme() === "auto") applyTheme();
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  });
</script>

<svelte:head>
  <title>iHome</title>
</svelte:head>

<div
  class="app-shell"
  class:display={isDisplay}
  class:config={!isDisplay}
  style={uiCss(ui)}
>
  {#if cloudNotice}
    <p class="cloud-notice" role="status">
      <span class="material-symbols-outlined">cloud_sync</span>
      Local ioBroker not reachable — trying {storage.cloudHost}…
    </p>
  {/if}
  <AppBar />
  <ToastHost />
  <MessageToasts />
  <StateIdMenuHost />

  <main class="app-main" class:full-bleed={isFramePage}>
    {#if !accessReady || pageLoading}
      <div class="center-loading" role="status">
        <span class="spinner material-symbols-outlined" aria-hidden="true"
          >progress_activity</span
        >
        <span>{connectMessage}</span>
      </div>
    {:else if accessDenied}
      <div class="card access-denied">
        <h2>Access denied</h2>
        <p class="text-muted">Open your personal iHome link to continue.</p>
      </div>
    {:else if uiPinNeeded && activeUser?.uiPin}
      <UserPinGate
        pin={activeUser.uiPin}
        title="Enter your iHome PIN"
        hint="The PIN is required to open the UI."
        onSubmit={(entry) => {
          unlockUi(entry);
        }}
      />
    {:else if !routeOk}
      <div class="card access-denied">
        <h2>Access denied</h2>
        <p class="text-muted">This page is not available for your user.</p>
      </div>
    {:else if configPinNeeded && activeUser?.configPin}
      <UserPinGate
        pin={activeUser.configPin}
        title="Enter PIN for the configuration"
        hint="The display stays open; changing its configuration needs the PIN."
        onSubmit={(entry) => {
          unlockConfig(entry);
        }}
        onCancel={() => void goto("#/")}
      />
    {:else}
      {@render children()}
    {/if}
  </main>

  {#if !isConnected}
    <footer class="app-footer">
      <div class="footer-inner">
        <div class="footer-heading">
          <span
            class="status-dot"
            class:ok={isConnected}
            class:connecting={!isConnected}
          ></span>
          <span class="label-mono">Connection</span>
        </div>

        <div class="footer-fields">
          <!-- The connection fields live on Server & Security only: a display
               that is offline must not be a second, ungated way to repoint the
               broker. That page asks for the PIN, like every config route. -->
          <a
            class="btn btn-primary"
            href={`${appBase()}#/tool/settings?tab=connection`}
            >Configure connection</a
          >
        </div>

        {#if isConnected}
          <span class="badge badge-success">connected</span>
        {:else}
          <span class="badge badge-warning"
            >{ioBroker.namespace} · not connected</span
          >
        {/if}
      </div>
    </footer>
  {/if}
</div>

<style>
  .app-shell {
    display: flex;
    flex-direction: column;
    min-height: 100vh;
  }

  /* The config mode: the page wears the soft blue the way the editor's bar
     wears red — one plain colour, no color-mix (see app.css). Every
     non-display route, so the bar tint and the page are the same mode. */
  .app-shell.config {
    background-color: var(--config-bg);
  }

  /* ------------------------------------------------------------ main */

  .app-main {
    flex: 1;
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding: 8px;
  }

  /* An embedded page is the whole page: the frame reads as the window below
     the bar, not as a card in the middle of the configuration background. */
  .app-main.full-bleed {
    display: flex;
    flex-direction: column;
    max-width: none;
    margin: 0;
    padding: 0;
  }

  .center-loading {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    min-height: 55vh;
    padding: 2rem;
    color: var(--text-muted);
  }

  .center-loading .spinner {
    font-size: 2.25rem;
    animation: loading-spin 1.2s linear infinite;
  }

  @keyframes loading-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* The logic log drawer is a split view only where it leaves enough page. */
  @media (min-width: 1180px) {
    :global(body.log-open) .app-main {
      width: auto;
      max-width: none;
      margin-left: 0;
      margin-right: 560px;
    }
  }

  .app-shell.display .app-main {
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-width: none;
    margin: 0;
    padding: 0;
  }

  /* ---------------------------------------------------------- footer */

  .app-footer {
    border-top: 1px solid var(--border-color);
    background-color: var(--surface-container);
    padding: 14px 24px;
    transition: background-color var(--transition-normal);
  }

  .footer-inner {
    max-width: 1200px;
    margin: 0 auto;
    display: flex;
    align-items: flex-end;
    gap: 1.25rem;
    flex-wrap: wrap;
  }

  .footer-heading {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding-bottom: 0.5rem;
  }

  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background-color: var(--warning-color);
  }

  .status-dot.ok {
    background-color: var(--tertiary);
  }

  .status-dot.connecting {
    background-color: var(--warning-color);
    animation: pulse 1.4s ease-in-out infinite;
  }

  @keyframes pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.35;
    }
  }

  .footer-fields {
    display: flex;
    align-items: flex-end;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  /* The moment before the cloud hand-over: on screen, above everything, and
     gone with the navigation it announces. */
  .cloud-notice {
    position: fixed;
    inset: auto 0 0 0;
    z-index: 200;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    margin: 0;
    padding: 0.6rem 1rem;
    background-color: var(--warning-color);
    color: #101418;
    font-size: var(--body-sm);
  }
</style>
