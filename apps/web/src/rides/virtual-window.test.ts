/**
 * Virtualization math (WO-P1-A2 acceptance: DOM row count ≤ 20 regardless of
 * total). The DOM-count proof itself lives in `list-dom.test.tsx`; this file
 * pins the window invariants the list is built on.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_ROW_H, MAX_DOM_ROWS, virtualWindow } from "./virtual-window.js";

const ROW_H = DEFAULT_ROW_H;
const VIEWPORT = 560;

describe("virtualWindow", () => {
  it("never windows more than MAX_DOM_ROWS rows, at any total and scroll position", () => {
    const totals = [0, 1, 2, 5, 17, 20, 21, 100, 137, 500, 5000];
    for (const total of totals) {
      const maxScroll = Math.max(0, total * ROW_H - VIEWPORT);
      const steps = 40;
      for (let s = 0; s <= steps; s++) {
        const scrollTop = (maxScroll * s) / steps;
        const vw = virtualWindow({ total, rowH: ROW_H, viewportH: VIEWPORT, scrollTop });
        expect(vw.count, `total=${total} scrollTop=${scrollTop}`).toBe(vw.end - vw.start);
        expect(vw.count).toBeLessThanOrEqual(MAX_DOM_ROWS);
        expect(vw.start).toBeGreaterThanOrEqual(0);
        expect(vw.end).toBeLessThanOrEqual(total);
      }
    }
  });

  it("covers the first visible row at every scroll position", () => {
    const total = 137;
    for (let scrollTop = 0; scrollTop < total * ROW_H; scrollTop += 137) {
      const vw = virtualWindow({ total, rowH: ROW_H, viewportH: VIEWPORT, scrollTop });
      const firstVisible = Math.floor(scrollTop / ROW_H);
      expect(vw.start).toBeLessThanOrEqual(firstVisible);
      expect(vw.end).toBeGreaterThan(firstVisible);
    }
  });

  it("keeps spacer geometry exact", () => {
    const vw = virtualWindow({ total: 150, rowH: ROW_H, viewportH: VIEWPORT, scrollTop: 0 });
    expect(vw.totalH).toBe(150 * ROW_H);
    expect(vw.offsetTop).toBe(vw.start * ROW_H);
    expect(vw.start).toBe(0);
    // viewport 560 / rowH 76 => ~8 visible + 1 + overscan 3, well under the cap
    expect(vw.end).toBeLessThanOrEqual(MAX_DOM_ROWS);
  });

  it("caps a viewport that would otherwise demand more rows than the DOM allows", () => {
    const vw = virtualWindow({ total: 500, rowH: ROW_H, viewportH: 10_000, scrollTop: 0 });
    expect(vw.count).toBe(MAX_DOM_ROWS);
  });

  it("clamps out-of-range scroll and empty lists", () => {
    expect(virtualWindow({ total: 0 })).toEqual({ start: 0, end: 0, count: 0, offsetTop: 0, totalH: 0 });
    const beyond = virtualWindow({ total: 100, rowH: ROW_H, viewportH: VIEWPORT, scrollTop: 1e9 });
    expect(beyond.end).toBe(100);
    expect(beyond.count).toBeLessThanOrEqual(MAX_DOM_ROWS);
    const negative = virtualWindow({ total: 100, rowH: ROW_H, viewportH: VIEWPORT, scrollTop: -50 });
    expect(negative.start).toBe(0);
  });

  it("windows a list that fits the viewport completely", () => {
    // 7 rows (7×76 = 532px) fit the 560px viewport: all of them mount.
    for (const total of [1, 5, 7]) {
      const vw = virtualWindow({ total, rowH: ROW_H, viewportH: VIEWPORT, scrollTop: 0 });
      expect(vw.count).toBe(total);
    }
    // 19 rows do not fit — only the viewport window mounts, still under cap.
    const tall = virtualWindow({ total: 19, rowH: ROW_H, viewportH: VIEWPORT, scrollTop: 0 });
    expect(tall.count).toBeLessThanOrEqual(MAX_DOM_ROWS);
    expect(tall.count).toBeGreaterThan(0);
  });
});
