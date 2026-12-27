<script lang="ts">
  import { untrack } from "svelte";
  import IconButton from "#lib/components/common/IconButton.svelte";
  import ConfirmModal from "#lib/components/common/ConfirmModal.svelte";
  import NameModal from "#lib/components/common/NameModal.svelte";
  import PinDefEditor from "#lib/components/config/PinDefEditor.svelte";
  import { appBase } from "#lib/config/app-base.ts";
  import { parseHttpInSettings } from "#lib/config/http-in-endpoints.ts";
  import { userWebhookPath } from "#lib/config/user-webhooks.ts";
  import {
    buildUserLinks,
    generateToken,
    makeUser,
    userNameProblem,
    userListProblem,
    type IhomeUser,
    type UserRole,
    USER_LIST_VERSION,
  } from "#lib/config/users.ts";
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import {
    commitUsers,
    getUsersLoadKind,
    getUserList,
    initUsers,
    usersSaveFailed,
  } from "#lib/stores/users.svelte.ts";
  import { getPageRegistry } from "#lib/stores/pages.svelte.ts";
  import {
    ensureUserWebhook,
    getExternalStatus,
    loadExternalAccess,
    rotateWebhookToken,
    webhookLink,
  } from "#lib/stores/external-access.svelte.ts";
  import { getPlugins, loadPlugins } from "#lib/stores/plugins.svelte.ts";
  import { copyText } from "#lib/utils/clipboard.ts";
  import { deleteTitle } from "#lib/utils/delete-title.ts";
  import { onMount } from "svelte";

  const doc = $derived(getUserList());
  const users = $derived(doc.users ?? []);
  const pages = $derived(getPageRegistry().pages ?? []);
  const publicUrl = $derived.by(() => {
    const status = getExternalStatus();
    const pub = status?.publicUrl as { url?: string } | undefined;
    return pub?.url ?? "";
  });
  const loadKind = $derived(getUsersLoadKind());
  const saveFailed = $derived(usersSaveFailed());

  let selected = $state<string | null>(null);
  let draft = $state<IhomeUser | null>(null);
  let error = $state("");
  let copied = $state("");
  let pendingCreate = $state(false);
  let pendingDelete = $state<IhomeUser | null>(null);
  let busy = $state(false);
  let webhookBusy = $state(false);
  let webhookNote = $state("");

  onMount(() => {
    void initUsers();
    void loadExternalAccess().catch(() => undefined);
    void loadPlugins().catch(() => undefined);
  });

  $effect(() => {
    if (!selected) return;
    if (!users.some((u) => u.name === selected)) {
      selected = null;
      draft = null;
    }
  });

  const saved = $derived(
    selected ? (users.find((u) => u.name === selected) ?? null) : null,
  );
  const open = $derived(!!saved && !!draft);
  const dirty = $derived(
    !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved),
  );
  const candidateUsers = $derived.by(() => {
    if (!draft || !selected) return users;
    return users.map((u) => (u.name === selected ? draft : u));
  });
  const enabledAdmins = $derived(
    users.filter((u) => u.enabled && u.role === "admin").length,
  );
  const lastEnabledAdmin = (user: IhomeUser): boolean =>
    user.enabled && user.role === "admin" && enabledAdmins <= 1;
  const candidateDoc = $derived({
    version: USER_LIST_VERSION as 1,
    updatedAt: Date.now(),
    users: candidateUsers,
  });
  const nameProblem = $derived(
    draft ? userNameProblem(users, draft.name, selected ?? undefined) : null,
  );
  const docProblem = $derived(
    dirty && draft ? userListProblem(candidateDoc as any) : null,
  );
  const canSave = $derived(
    open && dirty && !nameProblem && !docProblem && !busy,
  );
  const links = $derived(
    draft
      ? buildUserLinks({
          origin: typeof location === "undefined" ? "" : location.origin,
          basePath: appBase(),
          publicUrl,
          user: draft,
        })
      : null,
  );
  const httpView = $derived(
    parseHttpInSettings(
      getPlugins().find((plugin) => plugin.id === "http.in")?.settings,
    ),
  );
  const webhookName = $derived(saved?.name ?? "");
  const webhookPath = $derived(webhookName ? userWebhookPath(webhookName) : "");
  const webhookEndpoint = $derived(
    webhookPath
      ? httpView.endpoints.find((endpoint) => endpoint.path === `/${webhookPath}`)
      : undefined,
  );
  const webhookToken = $derived(webhookEndpoint?.token ?? "");
  const webhookUrl = $derived.by(() => {
    if (!webhookName || !webhookToken) return "";
    const origin =
      publicUrl || (typeof location === "undefined" ? "" : location.origin);
    return webhookLink(origin, `/${webhookPath}`, webhookToken);
  });

  function selectUser(user: IhomeUser): void {
    if (selected === user.name) {
      selected = null;
      draft = null;
      error = "";
      return;
    }
    selected = user.name;
    draft = $state.snapshot(user) as IhomeUser;
    if (draft.role === "guest") {
      draft.configPin = undefined;
      draft.uiPin = draft.uiPin ?? { kind: "static", value: "" };
    }
    error = "";
    webhookNote = "";
  }

  async function ensureWebhookFor(name: string): Promise<void> {
    if (!name) return;
    webhookBusy = true;
    webhookNote = "";
    try {
      const result = await ensureUserWebhook(
        name,
        ioBroker.namespace || "ihome.0",
      );
      webhookNote = result.note;
    } catch (failure) {
      webhookNote = failure instanceof Error ? failure.message : String(failure);
    } finally {
      webhookBusy = false;
    }
  }

  async function regenerateWebhook(): Promise<void> {
    if (!webhookName) return;
    if (!webhookEndpoint) {
      await ensureWebhookFor(webhookName);
      return;
    }
    webhookBusy = true;
    webhookNote = "";
    try {
      await rotateWebhookToken(webhookPath);
    } catch (failure) {
      webhookNote = failure instanceof Error ? failure.message : String(failure);
    } finally {
      webhookBusy = false;
    }
  }

  function patch(update: Partial<IhomeUser>): void {
    if (draft) draft = { ...draft, ...update };
  }

  function setRole(role: UserRole): void {
    if (!draft) return;
    if (role === "guest") {
      draft = {
        ...draft,
        role,
        configPin: undefined,
        uiPin: draft.uiPin ?? { kind: "static", value: "" },
      };
      return;
    }
    draft = { ...draft, role };
  }

  function togglePage(id: string, checked: boolean): void {
    if (!draft) return;
    const next = new Set(draft.pages ?? []);
    if (checked) next.add(id);
    else next.delete(id);
    draft = { ...draft, pages: [...next] };
  }

  async function createUser(name: string): Promise<void> {
    const next = makeUser(name, "ui");
    if (userListProblem({ ...doc, users: [...users, next] })) {
      error = "Could not create user.";
      return;
    }
    busy = true;
    const ok = await commitUsers([...users, next]);
    busy = false;
    if (!ok) {
      error = "Not saved — ioBroker unreachable or invalid user list.";
      return;
    }
    selected = name;
    draft = $state.snapshot(next) as IhomeUser;
    error = "";
    void ensureWebhookFor(name);
  }

  async function save(): Promise<void> {
    if (!draft || !selected || !canSave) return;
    const next = users.map((u) => (u.name === selected ? draft! : u));
    busy = true;
    const ok = await commitUsers(next);
    busy = false;
    if (!ok) {
      error = "Not saved — check the fields or connection.";
      return;
    }
    selected = draft.name;
    draft = $state.snapshot(draft) as IhomeUser;
    error = "";
    void ensureWebhookFor(selected);
  }

  async function toggleEnabled(user: IhomeUser): Promise<void> {
    if (busy || lastEnabledAdmin(user)) return;
    const enabled = !user.enabled;
    const next = users.map((u) =>
      u.name === user.name ? { ...u, enabled } : u,
    );
    busy = true;
    const ok = await commitUsers(next);
    busy = false;
    if (!ok) {
      error = "Not saved — check the fields or connection.";
      return;
    }
    if (draft?.name === user.name) draft = { ...draft, enabled };
    error = "";
  }

  async function confirmDelete(): Promise<void> {
    const removed = pendingDelete;
    pendingDelete = null;
    if (!removed) return;
    const next = users.filter((u) => u.name !== removed.name);
    busy = true;
    const ok = await commitUsers(next);
    busy = false;
    if (!ok) {
      error = "Cannot delete — at least one enabled administrator is required.";
      return;
    }
    if (selected === removed.name) {
      selected = null;
      draft = null;
    }
    error = "";
  }

  async function copy(text: string, which: string): Promise<void> {
    const ok = await copyText(text);
    copied = ok ? which : "";
    if (ok) setTimeout(() => (copied = ""), 1500);
  }

  function regenerateToken(): void {
    if (!draft) return;
    draft = { ...draft, token: generateToken() };
  }

  function roleLabel(role: UserRole): string {
    return role === "admin"
      ? "Administrator"
      : role === "config"
        ? "Config"
        : role === "ui"
          ? "UI"
          : "Guest";
  }
</script>

<div class="users-card">
  {#if loadKind === "unreadable"}
    <p class="text-danger hint">
      The stored user list is unreadable — nothing can be saved until it is
      repaired.
    </p>
  {:else if loadKind === "pending" || loadKind === null}
    <p class="text-muted hint">Loading users…</p>
  {/if}

  <div class="users-head">
    <span class="label-mono">Users</span>
    <button
      type="button"
      class="btn btn-primary btn-sm"
      disabled={busy}
      onclick={() => (pendingCreate = true)}>+ User</button
    >
  </div>

  {#if error || docProblem || saveFailed}
    <p class="text-danger hint">{error || docProblem || "Not saved — ioBroker unreachable."}</p>
  {/if}

  <div class="user-list">
    {#each users as user (user.name)}
      {@const isOpen = selected === user.name}
      <div class="item" class:open={isOpen}>
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="item-line" onclick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest(".item-actions, button, input, select, textarea, a, label")) return;
          selectUser(user);
        }}>
          <span class="kind text-muted" role="img" aria-label="User" title="User">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>
          </span>
          <button type="button" class="name" onclick={() => selectUser(user)}>
            {user.name}
          </button>
          <span class="badge badge-secondary">{roleLabel(user.role)}</span>
          {#if user.uiPin}
            <span class="badge badge-secondary">UI PIN</span>
          {/if}
          {#if user.configPin}
            <span class="badge badge-secondary">Config PIN</span>
          {/if}
          {#if !user.enabled}
            <span class="badge badge-warning">disabled</span>
          {/if}
          <span class="item-actions">
            {#if isOpen}
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={!canSave}
                onclick={() => void save()}>Save</button
              >
            {/if}
            <IconButton
              icon={user.enabled ? "person_off" : "person"}
              label={
                lastEnabledAdmin(user)
                  ? `Cannot disable the last enabled administrator`
                  : user.enabled
                    ? `Disable ${user.name}`
                    : `Enable ${user.name}`
              }
              disabled={busy || lastEnabledAdmin(user)}
              onclick={() => void toggleEnabled(user)}
            />
            <IconButton
              icon="delete"
              danger
              label={`Delete ${user.name}`}
              onclick={() => (pendingDelete = user)}
            />
          </span>
        </div>

        {#if isOpen && draft}
          <div class="item-editor user-editor">
            <div class="grid">
              <label class="field">
                <span class="label-mono">Name</span>
                <input
                  type="text"
                  value={draft.name}
                  oninput={(e) => patch({ name: e.currentTarget.value.trim() })}
                  maxlength="32"
                />
                {#if nameProblem}
                  <span class="hint text-danger">{nameProblem}</span>
                {/if}
              </label>
              <label class="field">
                <span class="label-mono">Role</span>
                <select
                  value={draft.role}
                  onchange={(e) => setRole(e.currentTarget.value as UserRole)}
                >
                  <option value="admin">Administrator</option>
                  <option value="config">Config</option>
                  <option value="ui">UI</option>
                  <option value="guest">Guest</option>
                </select>
              </label>
              <label class="check">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onchange={(e) => patch({ enabled: e.currentTarget.checked })}
                />
                <span>Enabled</span>
              </label>
            </div>

            <label class="field">
              <span class="label-mono">Notes</span>
              <input
                type="text"
                value={draft.notes ?? ""}
                oninput={(e) => patch({ notes: e.currentTarget.value || undefined })}
              />
            </label>

            <div class="grid">
              <label class="field">
                <span class="label-mono">Phone state base</span>
                <input
                  type="text"
                  value={draft.phone ?? ""}
                  placeholder="ihome.0.phone.<device-id>"
                  oninput={(e) =>
                    patch({ phone: e.currentTarget.value.trim() || undefined })}
                />
              </label>
              <label class="field">
                <span class="label-mono">Network state base</span>
                <input
                  type="text"
                  value={draft.network ?? ""}
                  placeholder="ihome.0.network.<id>"
                  oninput={(e) =>
                    patch({ network: e.currentTarget.value.trim() || undefined })}
                />
              </label>
            </div>
            <span class="hint text-muted">
              Full state bases used by the presence logic; a configured phone
              base adds this user to house presence. Leave empty for accounts
              that should not count.
            </span>

            {#if links}
              <div class="link-block">
                <span class="label-mono">Links</span>
                <div class="link-row">
                  <input type="text" readonly value={links.external} aria-label="External link" />
                  <button type="button" class="btn btn-sm" onclick={() => void copy(links.external, "external")}>
                    {copied === "external" ? "Copied" : "Copy"}
                  </button>
                </div>
                <div class="link-row">
                  <input type="text" readonly value={links.local} aria-label="Local link" />
                  <button type="button" class="btn btn-sm" onclick={() => void copy(links.local, "local")}>
                    {copied === "local" ? "Copied" : "Copy"}
                  </button>
                </div>
                {#if !publicUrl}
                  <span class="hint text-muted">
                    Set the public URL in Caddy services for the external link; using this device's origin for now.
                  </span>
                {/if}
                <button type="button" class="btn btn-sm" onclick={regenerateToken}>
                  Regenerate token
                </button>
              </div>

              <div class="link-block">
                <span class="label-mono">Webhook (POST message)</span>
                {#if webhookToken && webhookUrl}
                  <div class="link-row">
                    <input
                      type="text"
                      readonly
                      value={webhookUrl}
                      aria-label="Webhook link"
                    />
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => void copy(webhookUrl, "webhook-link")}
                    >
                      {copied === "webhook-link" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <div class="link-row">
                    <input
                      type="text"
                      readonly
                      value={webhookToken}
                      aria-label="Webhook token"
                    />
                    <button
                      type="button"
                      class="btn btn-sm"
                      onclick={() => void copy(webhookToken, "webhook-token")}
                    >
                      {copied === "webhook-token" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={webhookBusy}
                    onclick={() => void regenerateWebhook()}
                  >
                    {webhookBusy ? "Saving…" : "Regenerate webhook token"}
                  </button>
                {:else}
                  <span class="hint text-muted">
                    No per-user webhook token yet.
                  </span>
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={webhookBusy || !webhookName}
                    onclick={() => void ensureWebhookFor(webhookName)}
                  >
                    {webhookBusy ? "Generating…" : "Generate webhook token"}
                  </button>
                {/if}
                {#if webhookNote}
                  <span class="hint text-muted">{webhookNote}</span>
                {/if}
              </div>
            {/if}

            <div class="pin-grid">
              <PinDefEditor
                bind:value={draft.uiPin}
                label="UI PIN"
                required={draft.role === "guest"}
                allowOff={draft.role !== "guest"}
              />
              {#if draft.role !== "guest"}
                <PinDefEditor bind:value={draft.configPin} label="Config PIN" />
              {/if}
            </div>

            {#if draft.role === "guest"}
              <div class="field">
                <span class="label-mono">Allowed pages</span>
                {#if pages.length === 0}
                  <span class="hint text-muted">No pages configured yet.</span>
                {:else}
                  <div class="page-list">
                    {#each pages as page (page.id)}
                      <label class="check">
                        <input
                          type="checkbox"
                          checked={(draft.pages ?? []).includes(page.id)}
                          onchange={(e) => togglePage(page.id, e.currentTarget.checked)}
                        />
                        <span>{page.title}</span>
                      </label>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}

            <div class="grid">
              <label class="field">
                <span class="label-mono">ioBroker user (optional)</span>
                <input
                  type="text"
                  value={draft.brokerUser ?? ""}
                  oninput={(e) => patch({ brokerUser: e.currentTarget.value || undefined })}
                  autocomplete="off"
                />
              </label>
              <label class="field">
                <span class="label-mono">ioBroker password</span>
                <input
                  type="password"
                  value={draft.brokerPassword ?? ""}
                  oninput={(e) => patch({ brokerPassword: e.currentTarget.value || undefined })}
                  autocomplete="new-password"
                />
              </label>
            </div>
          </div>
        {/if}
      </div>
    {/each}
  </div>
</div>

{#if pendingCreate}
  <NameModal
    title="New user"
    confirmLabel="Create"
    validate={(name) => userNameProblem(users, name)}
    onSubmit={(name) => {
      pendingCreate = false;
      void createUser(name);
    }}
    onCancel={() => (pendingCreate = false)}
  />
{/if}

{#if pendingDelete}
  <ConfirmModal
    title={deleteTitle("user", pendingDelete.name)}
    confirmLabel="Delete"
    onConfirm={() => void confirmDelete()}
    onCancel={() => (pendingDelete = null)}
  />
{/if}

<style>
  .users-card {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .users-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .user-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .user-editor {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.75rem;
    align-items: end;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .pin-grid {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .link-block {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .link-row {
    display: flex;
    gap: 0.4rem;
  }
  .link-row input {
    flex: 1 1 auto;
    min-width: 0;
    font-family: ui-monospace, monospace;
    font-size: 0.8rem;
  }
  .page-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  .hint {
    font-size: var(--body-sm);
  }
</style>
