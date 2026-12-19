<script lang="ts">
  import { backgroundCss } from "#lib/config/appearance.ts";
  import { tileTitle } from "#lib/config/template-ops.ts";
  import { detailSpan } from "#lib/config/tile-ops.ts";
  import Icon from "#lib/components/common/Icon.svelte";
  import SlotRenderer from "./SlotRenderer.svelte";
  import TileChart from "./TileChart.svelte";
  import type { ChartSeries } from "#lib/config/tile-parts.ts";
  import { labelShown } from "#lib/config/tile-parts.ts";
  import { fitTail } from "#lib/utils/tail-fit.ts";
  import BadgeChip from "./BadgeChip.svelte";
  import type { EnrichedDevice, SlotControl } from "#lib/types/device.ts";
  import type { Background, Slot } from "#lib/types/display.ts";
  import type { ResolvedBadge, ResolvedStyle } from "#lib/config/rule-ops.ts";

  /**
   * The modal's panel — the dialog's content, and what the tile pane's preview
   * shows below the tile while a slot is shifted between the two (A34). One
   * component, so the preview can never drift from the real modal.
   */
  let {
    device,
    title,
    background,
    rows,
    badges,
    headIcon,
    headValue,
    onClose,
    bodyMaxHeight,
  }: {
    device: EnrichedDevice;
    /** The tile's title: the panel shows the name the tile shows (A34). */
    title?: string;
    /** The tile's painted background; the panel shares it (A34). */
    background?: Background;
    /** The slots that live in the modal, resolved and styled by the tile (A34). */
    rows: {
      slot: Slot;
      /** The resolved control; `feature` names it when the device gave it no
       *  label — the row label falls back to it. */
      control?: SlotControl & { feature?: string };
      style: ResolvedStyle;
      /** The row's own icon (A54), resolved by the tile. */
      icon?: { glyph: string; color?: string; disabled?: boolean };
      /** The row's own chart (A62), resolved by the tile. */
      spark?: ChartSeries;
      /** Set when the slot is the tile's action — then it stays a button. */
      onPrimary?: () => void;
    }[];
    /** Badges that live (also) in the modal — read-only chips in sequence under
     *  the title; their corner anchors are the tile's language (A34). */
    badges?: ResolvedBadge[];
    /** The headline slot's icon (A54): the detail page greets the name with it. */
    headIcon?: { glyph: string; color?: string; disabled?: boolean };
    /** The headline's reading, for an HTML icon's `{{$value}}`. */
    headValue?: unknown;
    /** Given → a close button in the header (the dialog); absent → a preview. */
    onClose?: () => void;
    /** How far the rows may grow before scrolling (the preview leaves less). */
    bodyMaxHeight?: string;
  } = $props();

  const heading = $derived(title || tileTitle(device));

  /** Fit a label in its fixed column without bidi reordering: a label that
   *  fits stays exactly as written; a long one keeps its end after a leading
   *  ellipsis. */
  function tailFit(node: HTMLElement, text: string) {
    let current = text;
    let alive = true;
    const fits = (candidate: string) => {
      node.textContent = candidate;
      return node.scrollWidth <= node.clientWidth + 1;
    };
    const render = () => {
      if (!alive) return;
      node.textContent = current;
      if (!current || node.scrollWidth <= node.clientWidth + 1) return;
      node.textContent = fitTail(current, fits);
    };
    render();
    const observer = new ResizeObserver(render);
    observer.observe(node);
    void document.fonts?.ready.then(render);
    return {
      update(next: string) {
        current = next;
        render();
      },
      destroy() {
        alive = false;
        observer.disconnect();
      },
    };
  }
</script>

<div class="panel" style={backgroundCss(background)}>
  <header class="panel-head">
    <div class="head-main">
      {#if headIcon}
        <span class="head-icon" style:color={headIcon.color}>
          <Icon
            value={headIcon.glyph}
            size={26}
            dim={headIcon.disabled}
            data={{ $value: headValue, $color: headIcon.color }}
          />
        </span>
      {/if}
      <h2>{heading}</h2>
      {#if badges?.length}
        <div class="badges">
          {#each badges as b, i (i)}
            <BadgeChip
              icon={b.icon}
              label={b.label}
              tone={b.tone}
              color={b.color}
              background={b.background}
              bold={b.bold}
              title={b.title}
              value={b.value}
              labelHidden={b.labelHidden}
            />
          {/each}
        </div>
      {/if}
    </div>
    {#if onClose}
      <button
        type="button"
        class="icon-btn"
        title="Close"
        aria-label="Close"
        onclick={onClose}
      >
        <span class="material-symbols-outlined">close</span>
      </button>
    {/if}
  </header>

  {#if rows.length || !badges?.length}
    <div
      class="panel-body"
      style:max-height={bodyMaxHeight}
      style:--panel-max={bodyMaxHeight}
    >
      {#each rows as r, i (i)}
        {#if r.slot.kind === "frame" || r.slot.kind === "html"}
          {#if r.icon || (r.slot.label && labelShown(r.slot, "modal"))}
            <div class="row frame-cap">
              {#if r.icon}
                <span class="row-icon" style:color={r.icon.color}>
                  <Icon
                    value={r.icon.glyph}
                    size={22}
                    dim={r.icon.disabled}
                    data={{
                      $value: r.control?.liveValue,
                      $color: r.icon.color,
                    }}
                  />
                </span>
              {/if}
              {#if r.slot.label && labelShown(r.slot, "modal")}
                <span class="frame-label">{r.slot.label}</span>
              {/if}
            </div>
          {/if}
          <!-- A page has no name column: it takes the panel's whole width, and
               the row's height is what the tile's frame would not have (A38). -->
          <div class="row-frame">
            <SlotRenderer
              slot={r.slot}
              {device}
              control={r.control}
              style={r.style}
              emphasis="secondary"
              home="modal"
            />
          </div>
        {:else}
          <!-- The row is one click target for its action: icon, label and a
               non-interactive value all toggle/press. Buttons and inputs keep
               their own handlers (the icon, the switch widget). -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="row detail-row"
            class:half={detailSpan(r.slot) === "half" && !r.spark}
            class:has-chart={!!r.spark}
            class:actionable={!!r.onPrimary}
            onclick={(event) => {
              if (!r.onPrimary) return;
              const target = event.target as HTMLElement;
              if (target.closest("button, input, select, textarea, a, label")) {
                return;
              }
              r.onPrimary();
            }}
          >
            {#if r.slot.kind !== "link" && r.icon}
              {#if r.onPrimary}
                <!-- The row's icon is its value's action in the detail view
                     too (A54): it toggles like the reading. -->
                <button
                  type="button"
                  class="row-icon action"
                  title="Toggle"
                  aria-label="Toggle"
                  style:color={r.icon.color}
                  onclick={(e) => {
                    e.stopPropagation();
                    r.onPrimary?.();
                  }}
                >
                  <Icon
                    value={r.icon.glyph}
                    size={22}
                    dim={r.icon.disabled}
                    data={{
                      $value: r.control?.liveValue,
                      $color: r.icon.color,
                    }}
                  />
                </button>
              {:else}
                <span class="row-icon" style:color={r.icon.color}>
                  <Icon
                    value={r.icon.glyph}
                    size={22}
                    dim={r.icon.disabled}
                    data={{
                      $value: r.control?.liveValue,
                      $color: r.icon.color,
                    }}
                  />
                </span>
              {/if}
            {/if}
            {#if r.slot.kind !== "link" && labelShown(r.slot, "modal")}
              <span
                class="row-label"
                use:tailFit={String(
                  r.slot.label ||
                    r.control?.label ||
                    r.control?.feature ||
                    r.slot.source ||
                    r.slot.kind,
                )}
              ></span>
            {/if}
            {#if r.spark}
              <div class="row-chart">
                <TileChart series={[r.spark]} showRange />
              </div>
            {/if}
            <div class="row-control">
              <SlotRenderer
                slot={r.slot}
                {device}
                control={r.control}
                style={r.style}
                icon={r.slot.kind === "link" ? r.icon : undefined}
                onPrimary={r.onPrimary}
                emphasis="secondary"
                home="modal"
              />
            </div>
          </div>
        {/if}
      {/each}

      {#if rows.length === 0}
        <p class="text-muted">Nothing to show right now.</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: var(--border-radius-md, 12px);
    background-color: var(--surface-container-lowest);
    color: var(--text-color);
    font-family: var(--ui-font-text, var(--font-family));
    overflow: hidden;
  }

  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.6rem 0.75rem;
    border-bottom: 1px solid var(--border-color);
  }

  /* The name and the modal's chips share the title line (A34) — the panel shows
   * what lives in it, not the device's type and room. */
  .head-main {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    min-width: 0;
  }

  .panel-head h2 {
    margin: 0;
    font-size: 1.05rem;
  }

  /* The detail page's face (A54): the headline's icon greets the name; the
   * rows wear their slot's icon before the label. Rule colours win over the
   * muted default. */
  .head-icon,
  .row-icon {
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
    flex: 0 0 auto;
  }

  /* A row icon that is its value's action: same box, no chrome, keyboard ring
     only. */
  .row-icon.action {
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
    border-radius: var(--border-radius-pill);
  }

  .row.actionable {
    cursor: pointer;
  }

  .frame-cap {
    justify-content: center;
    gap: 0.35rem;
  }

  .frame-label {
    font-size: var(--body-md);
    font-weight: 600;
  }

  /* The badges that live in the modal (A34) — the tile's chips, in sequence. */
  .badges {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-wrap: wrap;
  }

  /* Two half rows share a line; a full row takes both columns and starts the
   * next line. Below 640px the grid is one column and every row is full. */
  .panel-body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 0.5rem 0.75rem;
    padding: 0.6rem 0.75rem;
    overflow-y: auto;
  }

  .panel-body > .row,
  .panel-body > .frame-cap,
  .panel-body > .row-frame,
  .panel-body > p {
    grid-column: 1 / -1;
  }

  .panel-body > .row.half {
    grid-column: span 1;
  }

  @media (max-width: 640px) {
    .panel-body {
      grid-template-columns: 1fr;
    }

    .panel-body > .row.half {
      grid-column: 1 / -1;
    }
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .row.half {
    gap: 0.25rem;
  }

  /* Same columns on every normal detail row: the icon slot stays reserved, the
   * label and value columns are fixed, and only the chart flexes. The starts
   * and the sparkline ends therefore line up on PC and mobile alike. */
  .row.detail-row {
    display: grid;
    grid-template-columns: 22px 5.5rem minmax(0, 1fr) 4rem;
    column-gap: 0.5rem;
  }

  /* No chart: the control (a slider, switch, …) takes the freed middle and
   * starts after the same fixed label, so every slider is the same length. */
  .row.detail-row:not(.has-chart) {
    grid-template-columns: 22px 5.5rem minmax(0, 1fr);
  }

  .row.detail-row > .row-icon {
    grid-column: 1;
  }

  .row.detail-row > .row-label {
    grid-column: 2;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
  }

  .row.detail-row > .row-chart {
    grid-column: 3;
  }

  .row.detail-row > .row-control {
    grid-column: 4;
    justify-content: flex-end;
  }

  .row.detail-row:not(.has-chart) > .row-control {
    grid-column: 3;
  }

  /* A half row shares its line with another; the same three columns and column
   * gap keep the icon/label edge aligned with full rows and the second half's
   * slider equally long. */
  .row.detail-row.half {
    grid-template-columns: 22px 5.5rem minmax(0, 1fr);
  }

  /* The frame's row: full width and no label column. Its height is the panel's
     own budget (`--panel-max`, the same cap the body gets), so the page uses
     the room the surface has — 70vh in the dialog, 30vh in the pane preview —
     instead of a fixed cap (A38). The tile's own size never reaches in here:
     the modal is the enlargement, not a scaled tile. */
  .row-frame {
    height: var(--panel-max, 55vh);
    min-height: 12rem;
  }

  .row-label {
    font-size: var(--body-md);
    font-weight: 600;
    min-width: 0;
  }

  .row-control {
    flex: 1;
    min-width: 0;
    display: flex;
    justify-content: flex-end;
  }

  /* The chart sits between the label and the value (A62): it takes the free
     middle, and the value stops growing while it is there. */
  .row-chart {
    flex: 1;
    min-width: 0;
    height: 28px;
  }

  .row-chart + .row-control {
    flex: 0 1 auto;
  }

  .row-chart :global(.chart) {
    max-width: none;
    height: 28px;
  }
</style>
