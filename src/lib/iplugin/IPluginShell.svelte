<script lang="ts">
  import type { Snippet } from "svelte";
  import ToastHost from "#lib/components/common/ToastHost.svelte";

  let {
    title,
    namespace,
    connected,
    error = "",
    embedded = false,
    children,
  }: {
    title: string;
    namespace: string;
    connected: boolean;
    error?: string;
    embedded?: boolean;
    children?: Snippet;
  } = $props();
</script>

<div class="iplugin-shell" class:embedded>
  {#if !embedded}
    <header class="iplugin-head">
      <div>
        <h1>{title}</h1>
        <p class="hint text-muted">
          <span class="mono">{namespace}</span>
          <span class="status" class:connected></span>
          {connected ? "connected" : "connecting…"}
        </p>
      </div>
    </header>
  {/if}

  {#if error}<p class="hint text-danger">{error}</p>{/if}

  <div class="iplugin-content">
    {@render children?.()}
  </div>

  <ToastHost />
</div>

<style>
  .iplugin-shell {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 100%;
    max-width: 1100px;
    margin: 0 auto;
    padding: 1rem;
    box-sizing: border-box;
  }

  .iplugin-shell.embedded {
    padding: 1rem;
  }

  .iplugin-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  h1 {
    margin: 0 0 0.25rem;
    font-size: var(--headline-md);
  }

  .iplugin-head p {
    margin: 0;
  }

  .status {
    display: inline-block;
    width: 0.45rem;
    height: 0.45rem;
    margin: 0 0.35rem 0 0.5rem;
    border-radius: 50%;
    background: var(--danger-color, #c0392b);
    vertical-align: middle;
  }

  .status.connected {
    background: var(--success-color, #2e8b57);
  }

  .iplugin-content {
    min-width: 0;
    flex: 1 1 auto;
  }
</style>
