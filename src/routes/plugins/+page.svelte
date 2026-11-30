<script lang="ts">
  import PluginHub from "#lib/components/plugins/PluginHub.svelte";
</script>

<svelte:head>
  <title>Plugins - iHome</title>
</svelte:head>

<div class="iplugins-page">
  <PluginHub />
</div>

<style>
  .iplugins-page {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1rem;
  }
</style>
