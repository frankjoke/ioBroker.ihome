/**
 * Fit a label into a measured width without reordering its characters. A label
 * that fits is returned exactly as written; otherwise keep the longest ending
 * that fits after a leading ellipsis (`…ZimmerT.`).
 */
export function fitTail(text: string, fits: (candidate: string) => boolean): string {
  if (!text || fits(text)) return text;
  const chars = [...text];
  let low = 1;
  let high = chars.length;
  let best = "…";
  while (low <= high) {
    const mid = (low + high) >> 1;
    const candidate = "…" + chars.slice(chars.length - mid).join("");
    if (fits(candidate)) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}
