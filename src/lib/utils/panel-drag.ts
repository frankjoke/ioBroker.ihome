/** Keep a centred panel's drag offset inside the viewport, with a small
 *  margin so its edge never disappears. A panel larger than the viewport is
 *  kept centred on that axis. */
export interface PanelBounds {
  panelWidth: number;
  panelHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}

function clampAxis(value: number, min: number, max: number): number {
  return max < min ? (min + max) / 2 : Math.min(max, Math.max(min, value));
}

export function clampPanelOffset(
  x: number,
  y: number,
  bounds: PanelBounds,
): { x: number; y: number } {
  const margin = bounds.margin ?? 8;
  const baseX = (bounds.viewportWidth - bounds.panelWidth) / 2;
  const baseY = (bounds.viewportHeight - bounds.panelHeight) / 2;
  return {
    x: clampAxis(
      x,
      margin - baseX,
      bounds.viewportWidth - margin - bounds.panelWidth - baseX,
    ),
    y: clampAxis(
      y,
      margin - baseY,
      bounds.viewportHeight - margin - bounds.panelHeight - baseY,
    ),
  };
}
