<script lang="ts">
  let { inset = false, grips = false }: { inset?: boolean; grips?: boolean } =
    $props();
</script>

<svg class="editing-outline" class:inset aria-hidden="true">
  <rect
    x="0"
    y="0"
    width="100%"
    height="100%"
    rx={inset ? 10 : 15}
    ry={inset ? 10 : 15}
    fill="none"
  />
</svg>

<!-- The selected tile's resize affordances. The pick layer above the display
     owns the gesture (mouse/pen on the edge; touch on the nearest grip's finger
     target); these marks only show where it bites. -->
{#if grips}
  <div class="grips" class:inset aria-hidden="true">
    <span class="grip right"></span>
    <span class="grip bottom"></span>
    <span class="grip corner"></span>
  </div>
{/if}

<style>
  /* Scoped to the overlay on purpose: an unstyled SVG would paint a black
     default rect and sit in the tile's flex flow. */
  .editing-outline {
    position: absolute;
    top: -3px;
    left: -3px;
    display: block;
    max-width: none;
    width: calc(100% + 6px);
    height: calc(100% + 6px);
    overflow: visible;
    pointer-events: none;
    z-index: 3;
  }

  .editing-outline rect {
    fill: none;
    stroke: var(--primary-color);
    stroke-width: 2;
    stroke-dasharray: 8 6;
    animation: editing-march 0.8s linear infinite;
  }

  /* A single-surface tile clips its children; its outline is drawn just inside
     the edge so the tile's overflow cannot cut it off. */
  .editing-outline.inset {
    top: 2px;
    left: 2px;
    width: calc(100% - 4px);
    height: calc(100% - 4px);
  }

  .grips {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 3;
  }

  .grip {
    position: absolute;
    display: block;
    background: var(--primary-color);
    border: 1px solid var(--surface-color);
    border-radius: 999px;
    box-shadow: var(--shadow-small);
  }

  /* Sit on the dotted line, not on the tile border. */
  .grip.right {
    right: -7px;
    top: 50%;
    width: 7px;
    height: 26px;
    transform: translateY(-50%);
  }

  .grip.bottom {
    bottom: -7px;
    left: 50%;
    width: 26px;
    height: 7px;
    transform: translateX(-50%);
  }

  .grip.corner {
    right: -8px;
    bottom: -8px;
    width: 14px;
    height: 14px;
    border-radius: 4px;
  }

  /* The inset outline cannot draw outside a clipping tile. */
  .grips.inset .grip.right {
    right: 1px;
  }
  .grips.inset .grip.bottom {
    bottom: 1px;
  }
  .grips.inset .grip.corner {
    right: 1px;
    bottom: 1px;
  }

  /* Coarse pointers see the grips and need a slightly larger visual target;
     the finger radius in resize-grip.ts is larger still. */
  @media (pointer: coarse) {
    .grip.right {
      width: 10px;
      height: 34px;
      right: -9px;
    }
    .grip.bottom {
      width: 34px;
      height: 10px;
      bottom: -9px;
    }
    .grip.corner {
      width: 20px;
      height: 20px;
      right: -10px;
      bottom: -10px;
    }
  }

  @keyframes editing-march {
    to {
      stroke-dashoffset: -14;
    }
  }
</style>
