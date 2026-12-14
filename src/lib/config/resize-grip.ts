/** Touch resize grips: a finger target around the selected tile's dotted
 *  right/bottom/corner grips. Nearest grip wins on small tiles. */
export interface ResizeRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type ResizeEdge = "w" | "h" | "wh";

/** Finger radius around each grip centre. */
export const RESIZE_GRIP_RADIUS = 24;

/** Which resize edge the touch point hits, or null. */
export function resizeGripAt(
  rect: ResizeRect,
  x: number,
  y: number,
): ResizeEdge | null {
  const grips: { edge: ResizeEdge; x: number; y: number }[] = [
    { edge: "wh", x: rect.right + 3, y: rect.bottom + 3 },
    { edge: "w", x: rect.right + 3, y: (rect.top + rect.bottom) / 2 },
    { edge: "h", x: (rect.left + rect.right) / 2, y: rect.bottom + 3 },
  ];
  let best: ResizeEdge | null = null;
  let bestDistance = Infinity;
  for (const grip of grips) {
    const distance = Math.hypot(x - grip.x, y - grip.y);
    if (distance <= RESIZE_GRIP_RADIUS && distance < bestDistance) {
      best = grip.edge;
      bestDistance = distance;
    }
  }
  return best;
}
