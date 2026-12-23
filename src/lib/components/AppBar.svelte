<script lang="ts">
  import { appBase } from "#lib/config/app-base.ts";
  import { goto } from "$app/navigation";
  import { page as route } from "$app/state";
  import { DEFAULT_NAMESPACE, ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    getPageRegistry,
    setLastPage,
    view,
  } from "#lib/stores/pages.svelte.js";

  import {
    closeSheet,
    isPinAsked,
    openSheetGated,
    pinAskTitle,
    resolvePinAsk,
    sheet,
  } from "#lib/stores/sheet.svelte.js";
  import {
    clearRequestedLayout,
    pages as configPages,
    pageHref,
    requestLayoutConfig,
    wantsTileConfig,
  } from "#lib/pages.js";
  import Icon from "#lib/components/common/Icon.svelte";
  import { adapterIcon, pluginPageIcon } from "#lib/config/icon-ops.ts";
  import UserPinGate from "#lib/components/common/UserPinGate.svelte";
  import { getActiveUser, unlockConfig } from "#lib/config/access.svelte.ts";
  import MobileTabMenu from "#lib/components/common/MobileTabMenu.svelte";
  import { contrastColor } from "#lib/config/format.ts";
  import { inspectGradient, isHexColor } from "#lib/config/appearance.ts";
  import { pluginPageHref } from "#lib/config/plugin-pages.ts";
  import { BUILTIN_PAGES, adminPageHref } from "#lib/config/builtin-pages.ts";
  import {
    isLocalUi,
    sessionClass,
  } from "#lib/config/session-locality.svelte.ts";
  import { withoutSecured } from "#lib/config/secured.ts";
  import {
    getPluginPages,
    initPluginPages,
  } from "#lib/stores/plugin-pages.svelte.ts";
  import {
    ensureIPluginIndex,
    getIPluginIndex,
    getToolList,
  } from "#lib/stores/iplugin-index.svelte.ts";
  import { toolHostPath } from "#lib/iplugin/tool-links.ts";
  import type { IPluginManifest } from "#lib/iplugin/manifest.ts";
  import { getActiveTool } from "#lib/stores/tool-view.svelte.ts";
  import { canAdmin, canConfigure, visiblePages } from "#lib/config/users.ts";

  import {
    getSettings,
    isSettingsLoaded,
  } from "#lib/stores/settings.svelte.ts";
  import { effectiveHidePencil } from "#lib/config/settings-ops.ts";
  import {
    connectionState,
    registerAliveState,
  } from "#lib/stores/connection.svelte.ts";

  /**
   * One bar for the whole app, in two states. The left half follows the state:
   * the tree's pages + a pencil (which opens the layout editor) on the display,
   * the editor's own tabs + an eye (back to the display) in the editor. The
   * right half — theme, connection, system settings — never moves.
   */
  const routeId = $derived(route.route?.id ?? "/");
  const activeUser = $derived(getActiveUser());
  const appBasePath = $derived(appBase().replace(/\/$/, ""));
  const isDisplay = $derived(routeId === "/" || routeId.startsWith("/p/"));
  /** An external session over plain http is the unsafe exposure case. */
  const session = $derived(sessionClass());
  const insecureExternal = $derived(
    session.external &&
      (globalThis.location?.protocol ?? "https:") !== "https:",
  );

  /** The hash router keeps `?tab=` inside the hash, not in `searchParams`. */
  const adminTab = $derived.by(() => {
    if (routeId !== "/admin") return "overview";
    const hash = route.url.hash;
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
    const tab = new URLSearchParams(query).get("tab") ?? "";
    return tab === "objects" || tab === "enums" ? tab : "overview";
  });
  const currentConfig = $derived(configPages.find((p) => p.id === routeId));
  const builtinPages = $derived(
    canAdmin(activeUser) ? withoutSecured(BUILTIN_PAGES, true) : [],
  );
  const pluginPageList = $derived(
    canAdmin(activeUser) ? getPluginPages().pages : [],
  );
  const ipluginIndex = $derived(getIPluginIndex());
  const toolList = $derived.by(() => {
    if (canAdmin(activeUser)) return getToolList();
    if (activeUser?.role === "config") {
      return getToolList().filter((tool) =>
        ["settings", "workbench"].includes(tool.id),
      );
    }
    return [];
  });
  const activeTool = $derived(getActiveTool());
  const toolTabs = $derived(
    activeTool
      ? activeTool.id === "settings" && !canAdmin(activeUser)
        ? activeTool.tabs.filter((tab) =>
            ["interface", "pages", "templates", "icons"].includes(tab.id),
          )
        : activeTool.tabs
      : [],
  );
  const currentPluginPage = $derived.by(() => {
    if (routeId !== "/plugin/[id]") return undefined;
    const id = route.params?.id ?? "";
    return getPluginPages().pages.find((page) => page.id === id);
  });
  const currentLabel = $derived(
    isDisplay
      ? ""
      : currentPluginPage
        ? `Plugins › ${currentPluginPage.title}`
        : routeId === "/admin"
          ? `Plugins › ${BUILTIN_PAGES.find((page) => page.tab === adminTab)?.title ?? "Admin"}`
          : (currentConfig?.label ?? "Configuration"),
  );

  const currentIcon = $derived(
    currentPluginPage
      ? currentPluginPage.icon || "web_asset"
      : routeId === "/admin"
        ? "settings_applications"
        : (currentConfig?.icon ?? "settings"),
  );

  const adminIcon = $derived(
    adapterIcon(ioBroker.objects as Map<string, any>, "admin"),
  );

  const currentPluginIcon = $derived(
    currentPluginPage
      ? pluginPageIcon(ioBroker.objects as Map<string, any>, currentPluginPage)
      : undefined,
  );

  const currentIconImage = $derived(
    routeId === "/admin" ? adminIcon : currentPluginIcon,
  );

  function pageMenuIcon(page: { icon: string; url: string }) {
    return pluginPageIcon(ioBroker.objects as Map<string, any>, page);
  }

  /** Relative standalone URL: the row's open-in-tab button uses it. */
  function toolHref(tool: IPluginManifest): string {
    const builtAt = ipluginIndex?.builtAt ?? 0;
    // The standalone app cannot derive the broker socket from Vite in dev;
    // pass the same one the embedded frame gets so it connects immediately.
    const socket = import.meta.env.DEV
      ? String(import.meta.env.VITE_SOCKET_URL ?? "")
      : "";
    const webBase = import.meta.env.DEV
      ? String(import.meta.env.VITE_IOBROKER_ORIGIN ?? "")
      : "";
    const query =
      (socket ? `&socket=${encodeURIComponent(socket)}` : "") +
      (webBase ? `&webBase=${encodeURIComponent(webBase)}` : "");
    return `${appBasePath}/iplugins/${tool.id}.html?v=${builtAt}${query}`;
  }

  function openTool(event: MouseEvent, tool: IPluginManifest): void {
    event.preventDefault();
    if (tool.defaultMode === "tab") {
      globalThis.open(toolHref(tool), "_blank", "noopener");
      return;
    }
    cogMenuOpen = false;
    void goto(`#${toolHostPath(tool.id)}`);
  }

  /** The cog menu is the configuration navigation on every screen size. */
  let cogMenuOpen = $state(false);
  let pageMenuOpen = $state(false);
  $effect(() => {
    routeId;
    cogMenuOpen = false;
    pageMenuOpen = false;
  });

  const treePages = $derived(
    visiblePages(activeUser, getPageRegistry().pages ?? []),
  );
  /**
   * Which tree page the display is showing (a bookmarked id, else the last one).
   * A stale or empty value — the page it names was deleted meanwhile — falls back
   * to the first page, so a tab is always highlighted (A29).
   */
  const currentId = $derived.by(() => {
    if (!isDisplay) return "";
    const wanted = route.params?.id ?? view.lastPage ?? "";

    return treePages.some((p) => p.id === wanted)
      ? wanted
      : (treePages[0]?.id ?? "");
  });
  const currentPage = $derived(treePages.find((p) => p.id === currentId));
  const status = $derived(connectionState());
  const statusText = $derived(
    status === "error"
      ? {
          title: "Configuration — not connected",
          label: "Configuration, not connected",
        }
      : status === "warning"
        ? {
            title: "Configuration — connected, iHome adapter is not active",
            label: "Configuration, connected, iHome adapter is not active",
          }
        : status === "pending"
          ? {
              title: "Configuration — connected, checking iHome adapter",
              label: "Configuration, connected, checking iHome adapter",
            }
          : {
              title: "Configuration — connected",
              label: "Configuration, connected",
            },
  );
  $effect(() => {
    registerAliveState();
  });
  $effect(() => {
    if (!ioBroker.connected) return;
    void initPluginPages();
  });
  $effect(() => {
    void ensureIPluginIndex(new URL(appBase(), globalThis.location.href).href);
  });
  /** The UI page can hide the pencil for everyone; until the settings document
   *  is read, hide it — an unauthorized pencil must not flash in. */
  const hidePencil = $derived(
    !canConfigure(activeUser) ||
      !isSettingsLoaded() ||
      effectiveHidePencil(getSettings().hidePencil),
  );

  /**
   * A tab is a folder tab for its own page: it wears the page's solid
   * background, so the strip reads as the folder the display is open in, and
   * its label takes the colour that reads on that background — a cream page in
   * the dark theme stays legible. A page without one (or with a gradient/image
   * — too loud at tab size) wears the display's own background and keeps the
   * ambient text colour.
   */
  function tabTint(page: { background?: { kind?: string; value?: string } }) {
    const bg = page.background;
    // A solid page wears that colour; a gradient wears the colour it starts
    // with — which is what sits at the top of the page, right under the bar.
    const solid =
      bg?.kind === "solid" && isHexColor(bg.value) ? bg.value : undefined;
    const from =
      bg?.kind === "gradient" ? inspectGradient(bg.value)?.from : undefined;
    const colour = solid ?? (from && isHexColor(from) ? from : undefined);
    // What sits below the bar: the page's own colour, else the app background.
    const page_ = colour ?? "var(--background-color)";
    // A closed folder is invisible without a colour of its own — only the open
    // one wears the page, so the strip is folders and not a row of chips.
    const fill = colour ?? "transparent";
    const fg = colour ? `; --tab-fg: ${contrastColor(colour)}` : "";
    return `--tab-page: ${page_}; --tab-bg: ${fill}${fg};`;
  }

  /** Ctrl/Cmd+click a page tab → open that page in the layout sheet.
   *  Capture phase: SvelteKit's router listens earlier than a delegated
   *  `onclick`, so a plain click would already have pushed the hash before a
   *  bubble handler could say no. */
  function onPageClick(event: MouseEvent, id: string) {
    if (wantsTileConfig(event)) {
      // Also suppresses the browser's open-in-new-tab for this hash link.
      event.preventDefault();
      requestLayoutConfig({ pageId: id });
      openSheetGated();
      return;
    }
    // In the editor the tabs move the sheet to that page. `goto` keeps the
    // sheet open (module state), unlike a hash edit, which reloads the router.
    if (sheet.open) {
      event.preventDefault();
      setLastPage(id);
      void goto(`#/p/${id}`);
      return;
    }
    setLastPage(id);
  }

  /**
   * The pencil opens the sheet on the page being viewed; the eye closes it
   * again. With the pencil lock on, a fresh open asks for the PIN first
   * (`openSheetGated`) — closing is never gated. It is a mode of this page,
   * not a place to go, so nothing navigates and nothing is handed off: the
   * cursor is already where the display is. (It must not set a handoff either
   * — that would clobber one already in flight, say the tile the devices page
   * is sending us back to.)
   *
   * The plain click is swallowed: from the installed URL (/ihome/index.html)
   * the anchor's href (/ihome/) is a different document, and that full reload
   * dropped the sheet that had just been opened.
   */
  function onPencilClick(event: MouseEvent) {
    event.preventDefault();
    if (sheet.open) {
      closeSheet();
      return;
    }
    openSheetGated();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") {
      cogMenuOpen = false;
      pageMenuOpen = false;
    }
  }}
  onclick={(e) => {
    if (!cogMenuOpen && !pageMenuOpen) return;
    const target = e.target as Element | null;
    if (
      target?.closest(
        ".cog-menu, .pages-menu, .menu-panel, .menu-backdrop, .config-menu",
      )
    ) {
      return;
    }
    cogMenuOpen = false;
    pageMenuOpen = false;
  }}
/>

<header
  class="bar"
  class:editing={isDisplay && sheet.open}
  class:view={isDisplay && !sheet.open}
  class:config={!isDisplay}
>
  <nav
    class="tabs"
    class:config={!isDisplay}
    class:pages-menu={isDisplay && treePages.length > 3}
    class:tool-mobile-menu={activeTool && toolTabs.length > 3}
    aria-label={isDisplay ? "Pages" : "Configuration"}
  >
    {#if isDisplay}
      {#each treePages as p (p.id)}
        <a
          class="tab"
          class:active={p.id === currentId}
          href={pageHref(`/p/${p.id}`, appBasePath)}
          style={tabTint(p)}
          aria-current={p.id === currentId ? "page" : undefined}
          onclickcapture={(e) => onPageClick(e, p.id)}
        >
          {#if p.icon}<Icon value={p.icon} size={18} />{/if}
          <span class="tab-label">{p.title}</span>
        </a>
      {/each}
    {:else if activeTool}
      <div
        class="config-tabs tool-tabs"
        class:mobile-tool-tabs={activeTool.tabs.length > 3}
        role="navigation"
        aria-label={activeTool.title}
      >
        {#each toolTabs as t (t.id)}
          <button
            type="button"
            class="tab"
            class:active={activeTool.current === t.id}
            title={t.hint ?? t.label}
            aria-current={activeTool.current === t.id ? "page" : undefined}
            onclick={() => activeTool.select(t.id)}
          >
            {#if t.icon}
              <span class="material-symbols-outlined" aria-hidden="true"
                >{t.icon}</span
              >
            {/if}
            <span class="tab-label">{t.label}</span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="current-page">
        {#if currentIconImage}
          <Icon
            value={currentIconImage.value}
            owner={currentIconImage.owner}
            size={18}
          />
        {:else}
          <span class="material-symbols-outlined" aria-hidden="true"
            >{currentIcon}</span
          >
        {/if}
        <span class="menu-current">{currentLabel}</span>
      </div>
      <div class="config-tabs" role="navigation" aria-label="Configuration">
        {#each configPages.filter((p) => p.id !== "/admin" && p.id !== "/plugins" && p.id !== "/templates" && p.id !== "/setup") as p (p.id)}
          <a
            class="tab"
            class:active={routeId === p.id ||
              (p.id === "/setup" &&
                (routeId === "/plugin/[id]" ||
                  routeId === "/admin" ||
                  routeId === "/plugins" ||
                  routeId === "/templates"))}
            href={pageHref(p.id, appBasePath)}
            aria-current={routeId === p.id ? "page" : undefined}
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >{p.icon}</span
            >
            <span class="tab-label">{p.label}</span>
          </a>
        {/each}
      </div>
    {/if}
  </nav>

  {#if activeTool && toolTabs.length > 3}
    <MobileTabMenu
      tabs={toolTabs}
      current={activeTool.current}
      label={activeTool.title}
      variant="bar"
      onselect={(id) => activeTool.select(id)}
    />
  {/if}

  {#if isDisplay && treePages.length > 3}
    <div class="config-menu">
      <button
        type="button"
        class="icon-btn"
        aria-label="Pages menu"
        aria-haspopup="true"
        aria-expanded={pageMenuOpen}
        aria-controls="pages-menu-panel"
        title="Pages"
        onclick={() => {
          pageMenuOpen = !pageMenuOpen;
          cogMenuOpen = false;
        }}
      >
        <span class="material-symbols-outlined">menu</span>
      </button>
      <span class="menu-current">{currentPage?.title ?? "Pages"}</span>

      {#if pageMenuOpen}
        <nav id="pages-menu-panel" class="menu-panel" aria-label="Pages">
          {#each treePages as p (p.id)}
            <a
              class="menu-item"
              class:active={p.id === currentId}
              href={pageHref(`/p/${p.id}`, appBasePath)}
              aria-current={p.id === currentId ? "page" : undefined}
              onclickcapture={(e) => onPageClick(e, p.id)}
              onclick={() => (pageMenuOpen = false)}
            >
              {#if p.icon}<Icon value={p.icon} size={18} />{/if}
              <span>{p.title}</span>
            </a>
          {/each}
        </nav>
      {/if}
    </div>
  {/if}

  <div class="actions">
    <!-- The editor's mode switch: it sits with the other action icons, not in
         the tab row, so the tabs stay pages and nothing else. The eye is the
         same switch, read the other way. -->
    {#if ioBroker.namespace && (!isDisplay || ioBroker.namespace !== DEFAULT_NAMESPACE || route.url.searchParams.get("namespace") === ioBroker.namespace)}
      <span class="instance-chip" title={`Connected to ${ioBroker.namespace}`}
        >{ioBroker.namespace}</span
      >
    {/if}

    {#if isDisplay}
      {#if !hidePencil || sheet.open}
        <a
          class="icon-btn"
          href={`${appBasePath}/#/`}
          title={sheet.open ? "Back to the display" : "Edit the layout"}
          aria-label={sheet.open ? "Back to the display" : "Edit the layout"}
          onclick={onPencilClick}
        >
          <span class="material-symbols-outlined"
            >{sheet.open ? "visibility" : "edit"}</span
          >
        </a>
      {/if}
    {/if}

    {#if !isDisplay}
      <a
        class="icon-btn"
        href={`${appBasePath}/#/`}
        title="Back to the display"
        aria-label="Back to the display"
      >
        <span class="material-symbols-outlined">visibility</span>
      </a>
    {/if}

    {#if insecureExternal}
      <span
        class="badge badge-warning insecure-chip"
        title="External access over plain http — not a secure way to expose iHome"
      >
        <Icon value="warning" size={18} />
        http
      </span>
    {/if}

    {#if canConfigure(activeUser)}
    <div class="cog-menu">
      <button
        type="button"
        class="icon-btn status-btn"
        class:ok={status === "ok"}
        class:warning={status === "warning"}
        class:error={status === "error"}
        title={statusText.title}
        aria-label="Configuration menu"
        aria-haspopup="true"
        aria-expanded={cogMenuOpen}
        aria-controls="cog-menu-panel"
        onclick={() => {
          cogMenuOpen = !cogMenuOpen;
          pageMenuOpen = false;
        }}
      >
        <span class="material-symbols-outlined">
          {status === "error" ? "construction" : "settings"}
        </span>
      </button>

      {#if cogMenuOpen}
        <nav id="cog-menu-panel" class="menu-panel" aria-label="Configuration">
          <a
            class="menu-item"
            class:active={isDisplay}
            href={`${appBasePath}/#/`}
            aria-current={isDisplay ? "page" : undefined}
            onclick={() => (cogMenuOpen = false)}
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >visibility</span
            >
            <span>UI</span>
          </a>
          <div class="menu-sep"></div>

          {#each configPages.filter((p) => p.id !== "/admin" && p.id !== "/plugins" && p.id !== "/templates" && p.id !== "/setup") as p (p.id)}
            <a
              class="menu-item"
              class:active={routeId === p.id ||
                (p.id === "/setup" &&
                  (routeId === "/plugin/[id]" ||
                    routeId === "/admin" ||
                    routeId === "/plugins" ||
                    routeId === "/templates"))}
              href={pageHref(p.id, appBasePath)}
              aria-current={routeId === p.id ? "page" : undefined}
              onclick={() => (cogMenuOpen = false)}
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >{p.icon}</span
              >
              <span>{p.label}</span>
            </a>
          {/each}

          {#if toolList.length}
            <div class="menu-sep"></div>
            <p class="menu-heading label-mono">Tools</p>
            {#each toolList as tool (tool.id)}
              <div class="menu-item-row">
                <a
                  class="menu-item sub"
                  href={toolHref(tool)}
                  onclick={(event) => openTool(event, tool)}
                >
                  <span class="material-symbols-outlined" aria-hidden="true"
                    >{tool.icon ?? "widgets"}</span
                  >
                  <span>{tool.title}</span>
                </a>
                <button
                  type="button"
                  class="menu-open-tab"
                  title={`Open ${tool.title} in a new tab`}
                  aria-label={`Open ${tool.title} in a new tab`}
                  onclick={() => {
                    cogMenuOpen = false;
                    globalThis.open(toolHref(tool), "_blank", "noopener");
                  }}
                >
                  <span class="material-symbols-outlined">open_in_new</span>
                </button>
              </div>
            {/each}
          {/if}

          {#if builtinPages.length || pluginPageList.length}
            <div class="menu-sep"></div>
            <p class="menu-heading label-mono">Pages</p>
            {#each builtinPages as entry (entry.id)}
              {@const active = routeId === "/admin" && adminTab === entry.tab}
              <a
                class="menu-item sub"
                class:active
                href={adminPageHref(entry.tab, appBasePath)}
                aria-current={active ? "page" : undefined}
                onclick={() => (cogMenuOpen = false)}
              >
                {#if entry.id === "admin" && adminIcon}
                  <Icon
                    value={adminIcon.value}
                    owner={adminIcon.owner}
                    size={18}
                  />
                {:else if entry.svg}
                  <Icon
                    value={entry.svg}
                    data={{ $color: "var(--text-color)" }}
                    size={18}
                  />
                {:else}
                  <span class="material-symbols-outlined" aria-hidden="true"
                    >{entry.glyph}</span
                  >
                {/if}
                <span>{entry.title}</span>
              </a>
            {/each}
            {#each pluginPageList as page (page.id)}
              {@const pageIcon = pageMenuIcon(page)}
              {#if page.open === "tab"}
                <a
                  class="menu-item sub"
                  href={page.url}
                  target="_blank"
                  rel="noopener"
                  onclick={() => (cogMenuOpen = false)}
                >
                  <Icon
                    value={pageIcon?.value ?? "web_asset"}
                    owner={pageIcon?.owner}
                    size={18}
                  />
                  <span>{page.title}</span>
                </a>
              {:else}
                <a
                  class="menu-item sub"
                  class:active={routeId === "/plugin/[id]" &&
                    route.params?.id === page.id}
                  href={pluginPageHref(page.id, appBasePath)}
                  aria-current={routeId === "/plugin/[id]" &&
                  route.params?.id === page.id
                    ? "page"
                    : undefined}
                  onclick={() => (cogMenuOpen = false)}
                >
                  <Icon
                    value={pageIcon?.value ?? "web_asset"}
                    owner={pageIcon?.owner}
                    size={18}
                  />
                  <span>{page.title}</span>
                </a>
              {/if}
            {/each}
          {/if}
        </nav>
      {/if}
    </div>
    {/if}
  </div>
</header>

{#if pageMenuOpen || cogMenuOpen}
  <button
    type="button"
    class="menu-backdrop"
    aria-label="Close the menu"
    onclick={() => {
      pageMenuOpen = false;
      cogMenuOpen = false;
    }}
  ></button>
{/if}

{#if isPinAsked() && activeUser?.configPin}
  <UserPinGate
    pin={activeUser.configPin}
    title={pinAskTitle()}
    onSubmit={(entry) => {
      if (unlockConfig(entry)) resolvePinAsk(true);
    }}
    onCancel={() => {
      // The entrance already handed its target over; a cancelled ask drops it,
      // so nothing stale can sit in the sheet or look like a way back in.
      clearRequestedLayout();
      resolvePinAsk(false);
    }}
  />
{/if}

<style>
  .bar {
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 44px;
    padding: 0.3rem 12px;
    background-color: var(--surface-container-low);
    border-bottom: 1px solid var(--border-color);
    backdrop-filter: blur(8px);
  }

  /* Phones (portrait and landscape) are short on height: the bar scrolls
     away with the page instead of eating a fixed slice of every screen.
     Tablets keep it sticky. */
  @media (max-width: 640px), (max-height: 500px) {
    .bar {
      position: static;
    }
  }

  /* View mode: the page tabs sit on a stronger light gray so the menu is
     easier to pick out from the page below. */
  .bar.view {
    background-color: var(--surface-container-high);
  }

  /* Editing the layout is a different mode than viewing it — the bar tints
     red in both themes, so "am I editing?" is answerable at a glance. */
  .bar.editing {
    background-color: var(--edit-mode-bar);
  }

  /* Config pages are their own mode too: the bar wears a stronger blue and
     the open tab the page's own colour, so it is the folder that opens into
     the page — the display's tab style, on the config tint. */
  .bar.config {
    background-color: var(--config-bar);
    --tab-page: var(--config-bg);
  }

  /* The strip is the folders' edge: tabs stand on the bar's own border line,
     and the strip reaches 1px past it so the open folder's bottom edge can
     paint the line away (see .tab.active). */
  .tabs {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    flex: 1 1 auto;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
    align-self: stretch;
    /* Reaches past the bar's own padding and its 1px border, so the open
       folder's bottom edge can paint that line away (.tab.active). */
    margin-bottom: calc(-0.3rem - 1px);
  }

  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: inherit;
    cursor: pointer;
    padding: 7px 14px 5px;
    /* Folder tab: square at the bottom, framed, wearing its page's colour. */
    border: 1px solid transparent;
    border-bottom: none;
    border-radius: 11px 11px 0 0;
    background-color: var(--tab-bg, transparent);
    color: var(--tab-fg, var(--text-muted));
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    /* Keeps the bar's border visible under the folders that are not open. */
    margin-bottom: 1px;
  }

  .tab:hover {
    text-decoration: none;
    border-color: var(--border-color);
    color: var(--tab-fg, var(--text-color));
  }

  /* The open folder: it wears the page's own colour — which is what sits below
     the bar — and that colour, on its bottom edge, paints the bar's border
     away. So the line opens into the page. */
  .tab.active {
    border-color: var(--border-color);
    background-color: var(--tab-page, var(--background-color));
    border-bottom: 1px solid var(--tab-page, var(--background-color));
    margin-bottom: 0;
    color: var(--tab-fg, var(--text-color));
  }
  /* On a phone the tabs keep their labels and give up the page icons. */
  @media (max-width: 820px) {
    .tab :global(.material-symbols-outlined),
    .tab :global(.icon-img) {
      display: none;
    }
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
  }

  .current-page {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    flex: 1 1 auto;
    padding: 0.25rem 0.1rem;
    cursor: default;
  }

  .current-page .material-symbols-outlined {
    font-size: 20px;
    color: var(--text-muted);
  }

  .current-page .menu-current {
    max-width: none;
  }

  .insecure-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    white-space: nowrap;
  }

  .instance-chip {
    font-family: var(--font-family);
    font-size: var(--label-mono-size);
    letter-spacing: 0.04em;
    color: var(--text-muted);
    padding: 0 0.2rem;
    white-space: nowrap;
  }

  .cog-menu {
    position: relative;
    display: flex;
    align-items: center;
  }

  .cog-menu .menu-panel {
    left: auto;
    right: 0;
  }

  .menu-sep {
    border-top: 1px solid var(--border-color);
    margin: 0.2rem 0;
  }

  /* The configuration pages as folder tabs on tablet/desktop; phones keep the
     current-page label and the cog menu. */
  .config-tabs {
    display: none;
    align-items: flex-end;
    gap: 2px;
    flex: 1 1 auto;
    min-width: 0;
  }

  /* A tool's own tabs replace States/Logic in the bar at every width. */
  .config-tabs.tool-tabs {
    display: flex;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .config-tabs.tool-tabs::-webkit-scrollbar {
    display: none;
  }

  /* A tool with >3 tabs uses the shared phone menu instead of this strip. */
  @media (max-width: 640px) {
    .config-tabs.tool-tabs.mobile-tool-tabs {
      display: none;
    }
    .tabs.tool-mobile-menu {
      display: none;
    }
  }

  @media (min-width: 768px) {
    .bar.config .current-page {
      display: none;
    }
    .bar.config .tabs {
      overflow: visible;
    }
    .bar.config .config-tabs {
      display: flex;
    }
    .bar.config .tab.active {
      background-color: var(--config-bg);
      border-bottom-color: var(--config-bg);
    }
  }

  /* Icons cost the width the labels need on a portrait tablet. */
  @media (max-width: 1023px) {
    .config-tabs .tab :global(.material-symbols-outlined) {
      display: none;
    }
  }

  /* ------------------------------------------------- config menu (small) */

  /* Desktop keeps the tab strip; phones get a menu button instead. */
  .config-menu {
    display: none;
    position: relative;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .menu-current {
    font-size: 13px;
    font-weight: 600;
    max-width: 45vw;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Below the bar, so the menu button and the eye stay usable while open. */
  .menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: default;
  }

  .menu-panel {
    position: absolute;
    top: calc(100% + 0.35rem);
    left: 0;
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 15rem;
    max-width: min(20rem, calc(100vw - 1.5rem));
    max-height: min(70vh, 32rem);
    overflow-y: auto;
    padding: 0.3rem;
    background-color: var(--surface-container-lowest);
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-md, 12px);
    box-shadow: 0 8px 24px rgb(0 0 0 / 18%);
  }

  .menu-item {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.55rem 0.6rem;
    border-radius: var(--border-radius-sm, 4px);
    color: var(--text-color);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }

  .menu-item:hover {
    background-color: var(--surface-container);
    text-decoration: none;
  }

  .menu-item.active {
    background-color: var(--primary-container);
    color: var(--on-primary-container);
  }

  .menu-item .material-symbols-outlined {
    font-size: 18px;
  }

  .menu-item.sub {
    padding-left: 2.1rem;
    font-weight: 400;
  }

  .menu-item-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .menu-item-row .menu-item {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* Every tool row has its own open-in-a-new-tab button (touch and mouse). */
  .menu-open-tab {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    padding: 0.55rem 0.45rem;
    border: 0;
    border-radius: var(--border-radius-sm, 4px);
    background: none;
    color: var(--text-muted);
    cursor: pointer;
  }

  .menu-open-tab:hover {
    background-color: var(--surface-container);
    color: var(--text-color);
  }

  .menu-open-tab .material-symbols-outlined {
    font-size: 18px;
  }

  .menu-heading {
    margin: 0.2rem 0 0;
    padding: 0 0.6rem;
  }

  @media (max-width: 820px) {
    .tabs.pages-menu {
      display: none;
    }
    .config-menu {
      display: flex;
    }
  }

  .status-btn.ok .material-symbols-outlined {
    color: var(--tertiary);
    font-variation-settings:
      "FILL" 1,
      "wght" 400,
      "GRAD" 0,
      "opsz" 24;
  }

  .status-btn.warning .material-symbols-outlined {
    color: var(--warning-color);
  }

  .status-btn.error .material-symbols-outlined {
    color: var(--danger-color);
  }
</style>
