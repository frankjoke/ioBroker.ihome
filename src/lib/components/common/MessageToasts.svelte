<script lang="ts">
  import { ioBroker } from "#lib/ioBrokerConnect.svelte.js";
  import { registerProgramStateId } from "#lib/stores/program-states.svelte.ts";
  import {
    messageToastOptions,
    parseMessagePage,
  } from "#lib/config/messages-ops.ts";
  import { toast } from "#lib/stores/toasts.svelte.ts";

  const messagesId = $derived(`${ioBroker.namespace}.info.messages`);
  /** Messages older than the mount are not replayed; newer ones (including
   *  the first page this late-mounted tool receives) are shown. */
  const mountedAt = Date.now();
  let lastSeq = 0;

  $effect(() => {
    const id = messagesId;
    registerProgramStateId(id);
    if (!ioBroker.connected) {
      lastSeq = 0;
      return;
    }
    const page = parseMessagePage(ioBroker.states.get(id)?.val);
    if (!page) return;
    // The adapter restarted and its sequence began again.
    if (page.seq < lastSeq) lastSeq = 0;
    for (const entry of page.entries) {
      if (entry.seq <= lastSeq) continue;
      lastSeq = entry.seq;
      // A page loaded after the message must not replay it; a tool that mounts
      // late still shows messages that arrived after its mount.
      if (entry.ts < mountedAt - 1000) continue;
      const options = messageToastOptions(entry);
      toast.show(entry.message, options.level, {
        sticky: options.sticky,
        timeout: options.timeout,
      });
    }
  });
</script>
