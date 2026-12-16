<script lang="ts">
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { untrack } from "svelte";
  import { getStorage } from "#lib/tools.svelte.js";
  import PinModal from "#lib/components/common/PinModal.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import Icon from "#lib/components/common/Icon.svelte";
  import { iHomeInstanceIds } from "#lib/config/instance-options.ts";
  import { profileUrl } from "#lib/config/profile-url.ts";
  import { NAMESPACE_PATTERN } from "#lib/config/namespace-profile.ts";
  import {
    effectivePin,
    isDefaultPin,
    isUnlocked,
  } from "#lib/config/pin.svelte.ts";
  import {
    settingsSaveFailed,
    updateSettings,
  } from "#lib/stores/settings.svelte.ts";
  import { appBaseUrl } from "#lib/config/frame-url.ts";
  import { adminUrlBase } from "#lib/transport.ts";
  import {
    pinCacheFor,
    withPinCache,
    type PinCache,
  } from "#lib/config/pin-cache.ts";
  import ioPackage from "../../../../io-package.json";
  import PhoneCard from "#lib/components/config/PhoneCard.svelte";
  import ExternalAccessCard from "#lib/components/config/ExternalAccessCard.svelte";
  import ExternalSessionsCard from "#lib/components/config/ExternalSessionsCard.svelte";
  import BackupRestoreCard from "#lib/components/config/BackupRestoreCard.svelte";
  import { getPlugins, loadPlugins } from "#lib/stores/plugins.svelte.ts";
  import { push, regeneratePushKeys } from "#lib/stores/push.svelte.ts";
  import { sessionClass } from "#lib/config/session-locality.svelte.ts";
  import { showsExternalPolicyCard } from "#lib/config/locality.ts";

  let { section = "" }: { section?: string } = $props();

  const storage = getStorage();
  let namespaceDraft = $state(untrack(() => ioBroker.namespace ?? ""));
  let lastRunningNamespace = "";
  $effect(() => {
    if (ioBroker.namespace && ioBroker.namespace !== lastRunningNamespace) {
      lastRunningNamespace = ioBroker.namespace;
      namespaceDraft = ioBroker.namespace;
    }
  });
  const namespaceValid = $derived(
    NAMESPACE_PATTERN.test(namespaceDraft.trim()),
  );
  const pinCache = $derived(pinCacheFor(storage.pinCache, ioBroker.namespace));
  const isConnected = $derived(!!ioBroker.connected);
  const installedInstances = $derived.by(() => {
    const objects = ioBroker.objects as Map<string, any>;
    void objects.size; // track the object cache filling after the first connect
    return iHomeInstanceIds(objects);
  });
  const instanceMissing = $derived(
    isConnected &&
      installedInstances.length > 0 &&
      !!namespaceDraft.trim() &&
      !installedInstances.includes(namespaceDraft.trim()),
  );
  function setPinCache(patch: Partial<PinCache>): void {
    storage.pinCache = withPinCache(
      storage.pinCache,
      ioBroker.namespace,
      patch,
    );
  }
  /** The fieldset is editable after an unlock, or when the PIN is skipped. */
  const locked = $derived(!isUnlocked() && pinCache.pinDisabled !== true);
  /** The plugin card is optional; the core policy card must stay reachable,
   *  including while force-external is on (it is the only way back). */
  const caddyPlugin = $derived(
    getPlugins().some(
      (plugin) => plugin.id === "external-access" && plugin.enabled,
    ),
  );
  const session = $derived(sessionClass());
  const showExternalCard = $derived(showsExternalPolicyCard(session));

  // The plugin list can only load after the socket is up; the Caddy item
  // appears once it has.
  let pluginsAsked = false;
  $effect(() => {
    if (!isConnected || pluginsAsked) return;
    pluginsAsked = true;
    void loadPlugins().catch(() => undefined);
  });

  /** One collapsible item per form; the line keeps what fits, the editor the rest. */
  let openSection = $state(untrack(() => section));
  $effect(() => {
    if (section) openSection = section;
  });

  /** A tab with one section shows it permanently open, without a fold line. */
  const singleConnection = $derived(section === "connection");

  function visible(name: string): boolean {
    if (!section) return true;
    if (section === "security") {
      return (
        name === "security" ||
        name === "external" ||
        name === "caddy" ||
        name === "push" ||
        name === "backup"
      );
    }
    return section === name;
  }

  /** What local frame/HTML links should start with in this view: relative in
   *  production (follows the page origin, so it works locally and through
   *  iobroker.pro), the broker's absolute base in dev. */
  const pageBase = appBaseUrl({
    dev: import.meta.env.DEV,
    origin: import.meta.env.VITE_IOBROKER_ORIGIN || "http://localhost:8082",
  });

  /**
   * The broker the live socket is actually on. The fields above may hold an
   * edit that has not been applied yet, so they must not be shown as "in use".
   */
  function activeBrokerUrl(): string {
    // What the connect actually resolved (ioBrokerConnect sets it per
    // connect): the ws default uses connectOptions.url, the io2 origin and an
    // explicit address land in brokerUrl.
    return ioBroker.brokerUrl ?? (ioBroker as any).connectOptions?.url ?? "";
  }

  function applyAndReload() {
    const next = namespaceDraft.trim();
    if (!NAMESPACE_PATTERN.test(next)) {
      profileMessage = "Namespace must look like ihome.0 or ihome.1.";
      return;
    }
    storage.namespace = next;
    const url = new URL(location.href);
    url.searchParams.set("namespace", next);
    history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    location.reload();
  }

  let profileMessage = $state("");

  async function copyProfileLink(): Promise<void> {
    try {
      const instance = namespaceDraft.trim();
      if (!NAMESPACE_PATTERN.test(instance)) {
        profileMessage = "Namespace must look like ihome.0 or ihome.1.";
        return;
      }
      await navigator.clipboard.writeText(profileUrl(location.href, instance));
      profileMessage = "Profile link copied.";
    } catch (failure) {
      profileMessage =
        failure instanceof Error ? failure.message : String(failure);
    }
  }

  function toggle(id: string) {
    openSection = openSection === id ? "" : id;
  }

  /** The free line is a mouse convenience; controls keep their own hit areas. */
  function onLineClick(event: MouseEvent, id: string) {
    const target = event.target as HTMLElement;
    if (
      target.closest(".item-actions, button, input, select, textarea, a, label")
    ) {
      return;
    }
    toggle(id);
  }

  let askingPin = $state(false);
  /** The change flow: current PIN first, then the new one. */
  let pinStep = $state<"off" | "verify" | "new">("off");
  /** Push keys: rotate only after an explicit confirmation. */
  let askRegenerate = $state(false);
  let pushMessage = $state("");

  /** True while the shipped default (or a missing/malformed value) is in force. */
  const pinIsDefault = $derived(isDefaultPin(pinCache.pin));
  /** What the prompt compares an entry against. */
  const storedPin = $derived(effectivePin(pinCache.pin));

  /** Empty, `/*` or a leading `/` means "derive the host; page only". */
  const adminUrlValid = $derived.by(() => {
    const raw = String(storage.adminUrl ?? "").trim();
    if (!raw) return true;
    if (raw.startsWith("/") && !raw.startsWith("//")) return true;
    return !!adminUrlBase(
      raw,
      typeof location === "undefined" ? false : location.protocol === "https:",
    );
  });

  /**
   * The connection save. While the default PIN is still in force it does not
   * proceed: the change prompt opens instead, and the reload happens from there
   * once a real PIN is stored (D-04).
   */
  function saveConnection() {
    if (!namespaceValid) {
      profileMessage = "Namespace must look like ihome.0 or ihome.1.";
      return;
    }
    if (pinIsDefault) {
      askingPin = true;
      return;
    }
    applyAndReload();
  }

  /** What the app is actually talking to, in the operator's words — the
   *  answer to "why is it offline?" (ioBroker.transport, set per connect). */
  function transportLabel(): string {
    if (ioBroker.transport === "io2")
      return "the web adapter's socket on this page's server";
    if (ioBroker.transport === "ws") return "the admin socket (ws-server)";
    return "nothing yet";
  }
</script>

<div class="server-page">
  <fieldset class="lock-zone" disabled={locked}>
    <div class="settings-list">
      <div
        class="item"
        class:open={singleConnection || openSection === "connection"}
        class:section-hidden={!visible("connection")}
      >
        {#if !singleConnection}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={(e) => onLineClick(e, "connection")}>
            <Icon value="lan" size={18} />
            <button
              type="button"
              class="name"
              aria-expanded={openSection === "connection"}
              onclick={() => toggle("connection")}>Connection</button
            >
            <span class="meta mono conn-host"
              >{storage.hostPort || "this server"}</span
            >
            <span class="item-actions">
              {#if isConnected}
                <span class="badge badge-success">connected</span>
              {/if}
            </span>
          </div>
        {/if}
        {#if singleConnection || openSection === "connection"}
          <div class="item-editor settings-card-body">
            <div class="field">
              <label class="label-mono" for="settings-host">Host:Port</label>
              <input
                id="settings-host"
                type="text"
                bind:value={storage.hostPort}
                placeholder="e.g. 192.168.1.10:8081"
              />
              <span class="hint text-muted"
                >Leave empty to use the configured broker fallback, or the host
                serving this page when no fallback is set (socket.io on port
                8081). Editing this while connected is fine — saving reconnects.</span
              >
              <span class="hint text-muted"
                >Page base for local links: <span class="mono">{pageBase}</span
                >. Relative in production, so frames/HTML work locally and
                through iobroker.pro; in dev it points at the broker.</span
              >
            </div>
            <div class="field">
              <label class="label-mono" for="settings-admin-url"
                >Admin page address</label
              >
              <input
                id="settings-admin-url"
                type="text"
                bind:value={storage.adminUrl}
                placeholder="e.g. /#tab-instances or http://host:18083/"
              />
              <span class="hint text-muted"
                >Optional. Leave empty to derive the admin URL from Host:Port
                and the admin adapter's port. Use a full URL or host:port for
                Docker port mappings or a reverse proxy.</span
              >
              <span class="hint text-muted"
                >A value starting with <span class="mono">/</span> keeps the
                derived host:port and changes only the page, e.g.
                <span class="mono">/#tab-instances</span> or
                <span class="mono">/admin/</span>. A
                <span class="mono">#tab-…</span> hash selects the fixed start
                page; Objects/Enums still open their own tabs. End with
                <span class="mono">/*</span> to use the normal Admin tab.</span
              >
              {#if !adminUrlValid}
                <span class="hint text-danger"
                  >Enter a host:port, an http(s) URL, or a page starting with /.</span
                >
              {/if}
            </div>
            <div class="field">
              <label class="label-mono" for="settings-ns">Namespace</label>
              <input
                id="settings-ns"
                type="text"
                list="ihome-instance-list"
                bind:value={namespaceDraft}
              />
              <datalist id="ihome-instance-list">
                {#each [...new Set([...installedInstances, namespaceDraft.trim()].filter(Boolean))] as instance (instance)}
                  <option value={instance}>{instance}</option>
                {/each}
              </datalist>
              <span class="hint text-muted"
                >Identity stamped as "from" on every write, e.g. ihome.0 — the
                adapter's io-package name plus instance. The URL profile
                <span class="mono">?namespace=ihome.N</span> pins a device or bookmark
                to one instance.</span
              >
              {#if !namespaceValid}
                <span class="hint text-danger"
                  >Use the form ihome.0, ihome.1, …</span
                >
              {:else if instanceMissing}
                <span class="hint text-danger"
                  >Instance {namespaceDraft.trim()} does not exist. Create it in Admin
                  → Instances.</span
                >
              {/if}
              <button
                type="button"
                class="btn btn-sm"
                onclick={() => void copyProfileLink()}>Copy profile link</button
              >
              {#if profileMessage}
                <span class="hint text-muted">{profileMessage}</span>
              {/if}
            </div>

            <div class="field">
              <label class="check">
                <input type="checkbox" bind:checked={storage.cloudFallback} />
                <span
                  >Jump to iobroker.pro when the local ioBroker is unreachable</span
                >
              </label>
              <span class="hint text-muted"
                >For a phone or a PWA that is used at home and away: after a
                failed local attempt the app opens its own page on the cloud,
                where the browser's iobroker.pro session is the login. Nothing
                is stored here — off by default, so a wall display stays put and
                shows offline.</span
              >
            </div>
            <div class="field">
              <label class="label-mono" for="settings-cloud"
                >Cloud address</label
              >
              <input
                id="settings-cloud"
                type="text"
                bind:value={storage.cloudHost}
                placeholder="iobroker.pro"
              />
            </div>

            {#if isConnected}
              <p class="conn-note">
                <span class="badge badge-success">connected</span>
                <span class="text-muted"
                  >{ioBroker.namespace} via {activeBrokerUrl()} ({transportLabel()})</span
                >
              </p>
            {/if}
            <button class="btn btn-primary" onclick={saveConnection}>
              {isConnected ? "Save & reconnect" : "Apply & reload"}
            </button>
          </div>
        {/if}
      </div>

      <div
        class="item"
        class:open={openSection === "security"}
        class:section-hidden={!visible("security")}
      >
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(e) => onLineClick(e, "security")}>
          <Icon value="lock" size={18} />
          <button
            type="button"
            class="name"
            aria-expanded={openSection === "security"}
            onclick={() => toggle("security")}>Security Pin</button
          >
          <span class="item-actions">
            <span
              class="badge"
              class:badge-warning={pinIsDefault}
              class:badge-secondary={!pinIsDefault}
              >{pinIsDefault ? "default PIN" : "PIN set"}</span
            >
          </span>
        </div>
        {#if openSection === "security"}
          <div class="item-editor settings-card-body">
            <p class="text-muted hint">
              {pinIsDefault
                ? "The shipped default PIN is still in use — change it to your own. It guards the whole configuration of this ioBroker for every device, and it is a convenience lock, not a security boundary."
                : "A PIN guards the whole configuration of this ioBroker for every device. It is a convenience lock, not a security boundary."}
            </p>
            <p class="text-danger hint">
              Change the shipped default PIN once, then leave the PIN rules as
              they are.
            </p>
            <label class="check">
              <input
                type="checkbox"
                checked={pinCache.lockPencil === true}
                onchange={(event) => {
                  setPinCache({ lockPencil: event.currentTarget.checked });
                  void updateSettings({
                    lockPencil: event.currentTarget.checked,
                  });
                }}
              />
              <span
                >Ask for the PIN before the layout editor (the pencil) opens</span
              >
            </label>
            <label class="check">
              <input
                type="checkbox"
                checked={pinCache.pinDisabled === true}
                onchange={(event) => {
                  setPinCache({ pinDisabled: event.currentTarget.checked });
                  void updateSettings({
                    pinDisabled: event.currentTarget.checked,
                  });
                }}
              />
              <span
                >Skip the PIN for the configuration pages (testing only — anyone
                on this browser can change the setup)</span
              >
            </label>
            {#if settingsSaveFailed()}
              <p class="text-danger hint">Not saved — ioBroker unreachable.</p>
            {/if}
            <button class="btn btn-primary" onclick={() => (pinStep = "verify")}
              >Change PIN</button
            >
          </div>
        {/if}
      </div>

      <div
        class="item"
        class:open={openSection === "backup"}
        class:section-hidden={!visible("backup")}
      >
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(e) => onLineClick(e, "backup")}>
          <Icon value="backup" size={18} />
          <button
            type="button"
            class="name"
            aria-expanded={openSection === "backup"}
            onclick={() => toggle("backup")}>Backup & restore</button
          >
          <span class="item-actions">
            <span class="badge badge-secondary">sensitive</span>
          </span>
        </div>
        {#if openSection === "backup"}
          <div class="item-editor settings-card-body">
            <BackupRestoreCard />
          </div>
        {/if}
      </div>

      <div
        class="item"
        class:open={openSection === "push"}
        class:section-hidden={!visible("push")}
      >
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(e) => onLineClick(e, "push")}>
          <Icon value="notifications" size={18} />
          <button
            type="button"
            class="name"
            aria-expanded={openSection === "push"}
            onclick={() => toggle("push")}>Push notifications</button
          >
        </div>
        {#if openSection === "push"}
          <div class="item-editor settings-card-body">
            <p class="text-muted hint">
              The adapter generates the VAPID key pair once and stores the
              private key encrypted. Regenerating it invalidates every current
              subscription: each phone must enable push again. The adapter
              restarts once.
            </p>
            {#if pushMessage}
              <p class="hint text-muted">{pushMessage}</p>
            {/if}
            <button
              class="btn btn-primary"
              disabled={push.busy}
              onclick={() => {
                pushMessage = "";
                askRegenerate = true;
              }}
            >
              Regenerate keys
            </button>
          </div>
        {/if}
      </div>

      {#if showExternalCard}
        <div
          class="item"
          class:open={openSection === "external"}
          class:section-hidden={!visible("external")}
        >
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="item-line" onclick={(e) => onLineClick(e, "external")}>
            <Icon value="shield_lock" size={18} />
            <button
              type="button"
              class="name"
              aria-expanded={openSection === "external"}
              onclick={() => toggle("external")}>External sessions</button
            >
            <span class="item-actions"
              ><span class="badge badge-secondary"
                >{session.external ? "external" : "local"}</span
              ></span
            >
          </div>
          {#if openSection === "external"}
            <div class="item-editor settings-card-body">
              <ExternalSessionsCard />
            </div>
          {/if}
        </div>

        {#if caddyPlugin}
          <div
            class="item"
            class:open={openSection === "caddy"}
            class:section-hidden={!visible("caddy")}
          >
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="item-line" onclick={(e) => onLineClick(e, "caddy")}>
              <Icon value="key" size={18} />
              <button
                type="button"
                class="name"
                aria-expanded={openSection === "caddy"}
                onclick={() => toggle("caddy")}>Caddy services</button
              >
              <span class="item-actions"
                ><span class="badge badge-secondary">Caddy</span></span
              >
            </div>
            {#if openSection === "caddy"}
              <div class="item-editor">
                <ExternalAccessCard />
              </div>
            {/if}
          </div>
        {/if}
      {/if}

      <div
        class="item"
        class:open={openSection === "about"}
        class:section-hidden={!visible("about")}
      >
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(e) => onLineClick(e, "about")}>
          <Icon value="info" size={18} />
          <button
            type="button"
            class="name"
            aria-expanded={openSection === "about"}
            onclick={() => toggle("about")}>About</button
          >
          <span class="item-actions mono hint text-muted"
            >v{ioPackage.common.version}</span
          >
        </div>
        {#if openSection === "about"}
          <div class="item-editor">
            <p class="hint text-muted">
              Visual interface for ioBroker smart home control
            </p>
          </div>
        {/if}
      </div>
    </div>

    {#if askingPin}
      <PinModal
        title="Choose a new PIN"
        hint="The shipped default PIN is still in use — set your own before the connection can be saved."
        confirmLabel="Save PIN"
        onSubmit={(pin) => {
          setPinCache({ pin });
          askingPin = false;
          // The reload must not beat the broker write, or the new PIN never
          // reaches the settings document; a failed write keeps the page open
          // (the Security card reports it) instead of saving the connection
          // behind a PIN the document does not know.
          void updateSettings({ pin }).then((ok) => {
            if (ok) applyAndReload();
          });
        }}
        onCancel={() => (askingPin = false)}
      />
    {/if}

    {#if pinStep === "verify"}
      <PinModal
        title="Change PIN"
        hint="Enter your current PIN first."
        confirmLabel="Continue"
        expected={storedPin}
        onSubmit={() => (pinStep = "new")}
        onCancel={() => (pinStep = "off")}
      />
    {/if}

    {#if pinStep === "new"}
      <PinModal
        title="Choose a new PIN"
        hint="Digits only, 4 to 6 characters. It guards the configuration on every device."
        confirmLabel="Save PIN"
        onSubmit={(pin) => {
          setPinCache({ pin });
          void updateSettings({ pin });
          pinStep = "off";
        }}
        onCancel={() => (pinStep = "off")}
      />
    {/if}

    {#if askRegenerate}
      <ConfirmModal
        title="Regenerate push keys?"
        confirmLabel="Regenerate"
        onConfirm={() => {
          askRegenerate = false;
          void regeneratePushKeys()
            .then(() => {
              pushMessage =
                "New keys stored. The adapter restarts; enable push again on every phone.";
            })
            .catch((error) => {
              pushMessage =
                error instanceof Error ? error.message : String(error);
            });
        }}
        onCancel={() => (askRegenerate = false)}
      >
        <p class="text-muted">
          Every current push subscription stops working. After the adapter
          restarts, each phone must enable push again.
        </p>
      </ConfirmModal>
    {/if}
  </fieldset>

  <!-- Per-device, not a broker setting: reachable without the config PIN
       because the route gate already asks before the page mounts. It shares
       the Security tab's push section; `visible("push")` includes security. -->
  {#if !section || visible("push")}
    <PhoneCard />
  {/if}

  <!-- The modals above open only from a control inside the fieldset; the
       route-level PIN gate in +layout.svelte is what asks before this page
       mounts at all. -->
</div>

<style>
  .section-hidden {
    display: none;
  }

  .server-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    max-width: 640px;
    margin: 0 auto;
  }

  /* The items, as one all-or-nothing group: `disabled` on the fieldset reaches
     every input and button inside it, so a locked page cannot be typed into —
     which matters, because the fields write straight to localStorage. */
  .lock-zone {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    border: 0;
    margin: 0;
    padding: 0;
    min-inline-size: 0;
  }

  .settings-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .settings-card-body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    align-items: flex-start;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
  }

  .field input {
    width: 100%;
    font-family: var(--font-family);
    font-size: var(--body-sm);
  }

  .hint {
    font-size: var(--body-sm);
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-size: var(--label-mono-size);
    cursor: pointer;
  }

  .meta {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--body-sm);
    color: var(--text-muted);
  }

  .conn-host {
    max-width: 14rem;
  }

  .conn-note {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0;
    font-size: var(--body-sm);
  }
</style>
