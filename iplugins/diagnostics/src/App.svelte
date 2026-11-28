<script lang="ts">
  import { onMount } from "svelte";
  import IPluginShell from "#lib/iplugin/IPluginShell.svelte";
  import { loadIconLibrary, type MdiCategory } from "#lib/iplugin/boot.ts";
  import type { IPluginContext } from "#lib/iplugin/context.ts";
  import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";
  import { BUILTIN_ICONS } from "#lib/config/icon-library.ts";
  import { formatValue } from "#lib/config/format.ts";
  import { listTemplates } from "#lib/config/template-files.ts";
  import {
    TEMPLATE_KINDS,
    type TemplateKind,
  } from "#lib/config/template-file.ts";
  import Icon from "#lib/components/common/Icon.svelte";
  import ThemeToggle from "#lib/ThemeToggle.svelte";
  import { applyTheme, getTheme } from "#lib/theme.svelte.js";

  let { context }: { context: IPluginContext } = $props();

  const STATE_ID = "0_userdata.0.Test.BIndicator";
  const connected = $derived(context.ioBroker.connected > 0);
  const socketInfo = $derived(new URL("_socket/info.js", context.appBase).href);
  const iconLibrary = $derived(
    new URL("icon-library.js", context.appBase).href,
  );
  const testState = $derived(
    context.ioBroker.states.get(STATE_ID) as
      { val?: unknown; ack?: boolean; from?: string } | undefined,
  );

  let stateBusy = $state(false);
  let stateError = $state("");
  let builtinLoaded = $state(0);

  let mdiCount = $state(0);
  let mdiCategories = $state(0);
  let mdiNames = $state<string[]>([]);
  let mdiError = $state("");
  let mdiLoading = $state(true);

  interface TemplateRow {
    kind: TemplateKind;
    count: number;
    names: string[];
    error?: string;
  }

  let templateRows = $state<TemplateRow[]>(
    TEMPLATE_KINDS.map((kind) => ({ kind, count: 0, names: [] })),
  );
  let templatesLoading = $state(true);

  function failureText(failure: unknown): string {
    return failure instanceof Error ? failure.message : String(failure);
  }

  function categoryName(category: MdiCategory): string {
    return category.name?.en ?? Object.values(category.name ?? {})[0] ?? "";
  }

  async function prepareTestState(): Promise<void> {
    try {
      const object = await context.ioBroker.getObject(STATE_ID, true);
      if (!object) {
        await context.ioBroker.emitAsync("setObject", STATE_ID, {
          type: "state",
          common: {
            name: "iPlugin test value",
            type: "number",
            role: "value",
            read: true,
            write: true,
            def: 0,
          },
          native: {},
        });
      }
      await context.ioBroker.getState(STATE_ID, true);
      stateError = "";
    } catch (failure) {
      stateError = failureText(failure);
    }
  }

  async function writeNext(): Promise<void> {
    stateBusy = true;
    try {
      const next = Number(testState?.val ?? 0) + 1;
      await context.ioBroker.setState(STATE_ID, next);
      await context.ioBroker.getState(STATE_ID, true);
      toast.success(`Wrote ${next} to ${STATE_ID}`);
      stateError = "";
    } catch (failure) {
      stateError = failureText(failure);
    } finally {
      stateBusy = false;
    }
  }

  async function loadMdi(): Promise<void> {
    try {
      const library = await loadIconLibrary(context.appBase);
      mdiCount = library.icons.length;
      mdiCategories = library.categories.length;
      mdiNames = library.categories.slice(0, 8).map(categoryName);
      mdiError = "";
    } catch (failure) {
      mdiError = failureText(failure);
    } finally {
      mdiLoading = false;
    }
  }

  async function loadTemplates(): Promise<void> {
    const rows = await Promise.all(
      TEMPLATE_KINDS.map(async (kind): Promise<TemplateRow> => {
        try {
          const entries = await listTemplates(kind);
          return {
            kind,
            count: entries.length,
            names: entries
              .map((entry) => {
                const definition = entry.file?.definition as
                  { name?: unknown } | undefined;
                return typeof definition?.name === "string"
                  ? definition.name
                  : entry.id;
              })
              .slice(0, 3),
          };
        } catch (failure) {
          return { kind, count: 0, names: [], error: failureText(failure) };
        }
      }),
    );
    templateRows = rows;
    templatesLoading = false;
  }

  onMount(() => {
    registerProgramStateId(STATE_ID);
    context.ioBroker.syncSubscriptions();
    void prepareTestState();
    void loadMdi();
    void loadTemplates();

    let loaded = 0;
    for (const icon of BUILTIN_ICONS) {
      const image = new globalThis.Image();
      image.onload = () => {
        loaded += 1;
        builtinLoaded = loaded;
      };
      image.src = icon.value;
    }
  });

  $effect(() => {
    if (connected) context.ioBroker.syncSubscriptions();
  });

  let themeObserved = false;
  $effect(() => {
    void getTheme();
    if (themeObserved && !context.embedded) applyTheme();
    themeObserved = true;
  });
</script>

<IPluginShell
  title="iPlugin diagnostics"
  namespace={context.namespace}
  {connected}
  embedded={context.embedded}
>
  <div class="diagnostics">
    <section class="card">
      <div class="card-header"><h2 class="card-title">Connection</h2></div>
      <div class="card-body">
        <dl class="facts">
          <dt>Namespace</dt>
          <dd class="mono">{context.namespace}</dd>
          <dt>Status</dt>
          <dd>{connected ? "Connected" : "Not connected"}</dd>
          {#if context.ioBroker.transport}
            <dt>Transport</dt>
            <dd class="mono">{context.ioBroker.transport}</dd>
          {/if}
          {#if context.ioBroker.brokerUrl}
            <dt>Broker</dt>
            <dd class="mono">{context.ioBroker.brokerUrl}</dd>
          {/if}
          <dt>App base</dt>
          <dd class="mono">{context.appBase}</dd>
          <dt>Socket info</dt>
          <dd class="mono">{socketInfo}</dd>
          <dt>Icon library</dt>
          <dd class="mono">{iconLibrary}</dd>
        </dl>
      </div>
    </section>

    <section class="card">
      <div class="card-header"><h2 class="card-title">Test state</h2></div>
      <div class="card-body">
        <p class="state-id mono">{STATE_ID}</p>
        <p class="state-value">
          {formatValue(testState?.val)}
          {#if testState?.ack !== undefined}
            <span class="badge badge-secondary">
              ack: {testState.ack ? "true" : "false"}
            </span>
          {/if}
        </p>
        {#if testState?.from}
          <p class="hint text-muted mono">from {testState.from}</p>
        {/if}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={!connected || stateBusy}
          onclick={() => void writeNext()}
        >
          Write +1
        </button>
        {#if stateError}<p class="hint text-danger">{stateError}</p>{/if}
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">
          Built-in icons
          <span class="badge badge-secondary">
            {builtinLoaded} / {BUILTIN_ICONS.length} loaded
          </span>
        </h2>
      </div>
      <div class="card-body">
        <div class="icon-grid">
          {#each BUILTIN_ICONS as icon (icon.value)}
            <div class="icon-cell" title={icon.name}>
              <Icon value={icon.value} size={28} />
              <span>{icon.name}</span>
            </div>
          {/each}
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-header"><h2 class="card-title">MDI library</h2></div>
      <div class="card-body">
        {#if mdiLoading}
          <p class="hint text-muted">Loading icon-library.js…</p>
        {:else if mdiError}
          <p class="hint text-danger">{mdiError}</p>
        {:else}
          <p>
            <strong>{mdiCount}</strong> icons in
            <strong>{mdiCategories}</strong> categories.
          </p>
          {#if mdiNames.length}
            <p class="hint text-muted">{mdiNames.join(" · ")}</p>
          {/if}
        {/if}
      </div>
    </section>

    <section class="card">
      <div class="card-header"><h2 class="card-title">Template files</h2></div>
      <div class="card-body">
        {#if templatesLoading}
          <p class="hint text-muted">Reading ihome.meta/templates…</p>
        {:else}
          <div class="kind-grid">
            {#each templateRows as row (row.kind)}
              <div class="kind-cell">
                <span class="kind-name">{row.kind}</span>
                <span class="badge badge-secondary">{row.count}</span>
                {#if row.error}
                  <p class="hint text-danger">{row.error}</p>
                {:else if row.names.length}
                  <p class="hint text-muted">{row.names.join(", ")}</p>
                {:else}
                  <p class="hint text-muted">No files</p>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </section>

    <section class="card">
      <div class="card-header"><h2 class="card-title">Theme</h2></div>
      <div class="card-body">
        {#if context.embedded}
          <p class="hint text-muted">
            The main UI owns the theme while this page is embedded; it sends
            changes to the page.
          </p>
        {:else}
          <ThemeToggle />
          <p class="hint text-muted">
            The page follows the same dark class and tokens as the main UI.
          </p>
        {/if}
      </div>
    </section>
  </div>
</IPluginShell>

<style>
  .diagnostics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
    gap: 0.75rem;
    align-items: start;
  }

  .diagnostics > .card:first-child,
  .diagnostics > .card:nth-child(2) {
    grid-column: 1 / -1;
  }

  h2 {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .facts {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0.35rem 0.75rem;
    margin: 0;
  }

  dt {
    color: var(--text-muted);
    font-size: var(--body-sm);
  }

  dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .state-id {
    margin: 0 0 0.35rem;
    color: var(--text-muted);
  }

  .state-value {
    margin: 0 0 0.5rem;
    font-size: var(--headline-sm);
    font-weight: 600;
  }

  .icon-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(6rem, 1fr));
    gap: 0.5rem;
  }

  .icon-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.35rem;
    padding: 0.5rem;
    border-radius: var(--border-radius-lg);
    background-color: var(--surface-container-low);
    font-size: var(--body-sm);
    text-align: center;
  }

  .kind-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.5rem;
  }

  .kind-cell {
    padding: 0.5rem;
    border-radius: var(--border-radius-lg);
    background-color: var(--surface-container-low);
  }

  .kind-name {
    font-weight: 600;
    margin-right: 0.35rem;
  }

  .kind-cell p {
    margin: 0.35rem 0 0;
  }
</style>
