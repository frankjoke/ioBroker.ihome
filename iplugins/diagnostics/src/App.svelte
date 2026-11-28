<script lang="ts">
  import { formatValue } from "$lib/config/format";

  const sample = formatValue(21.5, "°C", "value.temperature");
</script>

<main class="diagnostics">
  <h1>iPlugin diagnostics</h1>
  <p class="hint text-muted">
    Build, socket, templates and icons are checked here.
  </p>
  <p class="mono">{sample}</p>
</main>

<style>
  .diagnostics {
    max-width: 900px;
    margin: 0 auto;
    padding: 1rem;
  }

  h1 {
    margin: 0 0 0.5rem;
    font-size: var(--headline-md);
  }
</style>
