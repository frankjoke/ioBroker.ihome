<script lang="ts">
  import PhoneCard from "./PhoneCard.svelte";

  let { onClose }: { onClose: () => void } = $props();
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === "Escape") onClose();
  }}
/>

<div class="modal" role="dialog" aria-modal="true" aria-label="This phone">
  <div class="modal-card card">
    <div class="head">
      <h3>This phone</h3>
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        title="Close"
        onclick={onClose}
      >
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </div>
    <div class="body">
      <PhoneCard />
    </div>
  </div>
</div>

<style>
  .modal {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.5);
  }
  .modal-card {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    width: min(480px, 100%);
    max-height: min(90vh, 44rem);
    padding: 1rem;
    overflow: auto;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .head h3 {
    margin: 0;
  }
  .body {
    min-height: 0;
  }
</style>
