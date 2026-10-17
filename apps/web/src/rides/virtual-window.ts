/**
 * List virtualization math (WO-P1-A2).
 *
 * The history list can hold hundreds of rides; the DOM must not. `virtualWindow`
 * returns the slice of rows to mount for a given scroll position, plus the
 * spacer geometry that keeps every mounted row at its true offset inside a
 * full-height container — the standard windowing pattern, no dependencies.
 *
 * The hard invariant (acceptance: "DOM row count ≤ 20 regardless of total") is
 * structural: `MAX_DOM_ROWS` caps the window whatever the viewport or
 * overscan asks for. Scroll simply continues to work — the next scroll event
 * re-windows further down the list.
 */

/** Structural cap: the DOM never holds more rows than this, at any total. */
export const MAX_DOM_ROWS = 20;
/** Default row height in px (HistoryScreen rows are fixed-height). */
export const DEFAULT_ROW_H = 76;
/** Rows rendered above/below the viewport to hide scroll tearing. */
export const DEFAULT_OVERSCAN = 3;

export interface VirtualWindowInput {
  total: number;
  rowH?: number;
  viewportH?: number;
  scrollTop?: number;
  overscan?: number;
}

export interface VirtualWindow {
  /** First mounted row (inclusive). */
  start: number;
  /** End of the mounted range (exclusive). */
  end: number;
  /** `end - start`, always ≤ `MAX_DOM_ROWS`. */
  count: number;
  /** translateY offset for the first mounted row, px. */
  offsetTop: number;
  /** Full scrollable height, px. */
  totalH: number;
}

export function virtualWindow(input: VirtualWindowInput): VirtualWindow {
  const rowH = Math.max(1, input.rowH ?? DEFAULT_ROW_H);
  const overscan = Math.max(0, input.overscan ?? DEFAULT_OVERSCAN);
  const total = Math.max(0, Math.floor(input.total));
  const totalH = total * rowH;
  if (total === 0) return { start: 0, end: 0, count: 0, offsetTop: 0, totalH: 0 };

  const viewportH = Math.max(rowH, input.viewportH ?? totalH);
  const scrollTop = Math.min(Math.max(0, input.scrollTop ?? 0), Math.max(0, totalH - viewportH));

  const firstVisible = Math.min(total - 1, Math.floor(scrollTop / rowH));
  const visibleCount = Math.ceil(viewportH / rowH) + 1;

  let start = Math.max(0, firstVisible - overscan);
  let end = Math.min(total, firstVisible + visibleCount + overscan);
  if (end - start > MAX_DOM_ROWS) end = start + MAX_DOM_ROWS;

  return { start, end, count: end - start, offsetTop: start * rowH, totalH };
}
