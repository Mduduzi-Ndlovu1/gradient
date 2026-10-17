/**
 * DOM-count acceptance for the history list (WO-P1-A2): "virtualizes (DOM
 * row count ≤ 20 regardless of total)". Rendered through
 * `react-dom/server` (no jsdom in this workspace — and none needed): the
 * window is what decides how many rows exist, so SSR markup is the DOM.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { DEFAULT_ROW_H, MAX_DOM_ROWS, virtualWindow } from "./virtual-window.js";
import { HistoryScreen, RideListWindow } from "./HistoryScreen.js";
import { generateSeededRides } from "./seed.js";
import type { Ride } from "./types.js";

/** Minimal valid ride for big-total checks where geometry is irrelevant. */
function syntheticRides(n: number): Ride[] {
  const rides: Ride[] = [];
  for (let i = 0; i < n; i++) {
    const started = new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString();
    rides.push({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      userId: "u",
      deviceId: "d",
      mode: "eskate",
      startedAt: started,
      finishedAt: started,
      durationS: 600,
      distanceM: 5000,
      elevGainM: 0,
      maxSpeedKmh: 30,
      avgSpeedKmh: 20,
      batteryWhUsed: 60,
      boardConfig: {},
      track: [
        [-33.92, 18.42],
        [-33.91, 18.42],
      ],
      rawTrack: null,
      visibility: "private",
      syncStatus: "uploaded",
      createdAt: started,
      updatedAt: started,
    });
  }
  return rides;
}

function countRows(markup: string): number {
  return (markup.match(/data-ride-row/g) ?? []).length;
}

const VIEWPORT = 560;

describe("history list DOM budget", () => {
  const seeded = generateSeededRides({ count: 150 });

  it("seeds more than 100 rides for the acceptance run", () => {
    expect(seeded.length).toBe(150);
    expect(seeded.length).toBeGreaterThan(100);
  });

  it("mounts ≤ 20 rows for 150 seeded rides at every scroll position", () => {
    const scrollTops = [0, 10, DEFAULT_ROW_H, 5000, 7600, 11_300, 1e9];
    for (const scrollTop of scrollTops) {
      const vw = virtualWindow({ total: seeded.length, rowH: DEFAULT_ROW_H, viewportH: VIEWPORT, scrollTop });
      const markup = renderToStaticMarkup(
        createElement(RideListWindow, { rides: seeded, window: vw }),
      );
      const rows = countRows(markup);
      expect(rows, `scrollTop=${scrollTop}`).toBeGreaterThan(0);
      expect(rows).toBeLessThanOrEqual(MAX_DOM_ROWS);
      expect(rows).toBe(vw.count);
      // spacer keeps the full scroll height so position stays truthful
      expect(markup).toContain(`height:${seeded.length * DEFAULT_ROW_H}px`);
      // the first mounted row is the window's start
      expect(markup).toContain(`data-ride-index="${vw.start}"`);
    }
  });

  it("mounts ≤ 20 rows for a 1000-ride list", () => {
    const rides = syntheticRides(1000);
    for (const scrollTop of [0, 20_000, 74_000]) {
      const vw = virtualWindow({ total: rides.length, rowH: DEFAULT_ROW_H, viewportH: VIEWPORT, scrollTop });
      const markup = renderToStaticMarkup(createElement(RideListWindow, { rides, window: vw }));
      expect(countRows(markup), `scrollTop=${scrollTop}`).toBeLessThanOrEqual(MAX_DOM_ROWS);
      expect(markup).toContain("data-ride-index=");
    }
  });

  it("HistoryScreen itself renders within the row budget and reports totals", () => {
    const markup = renderToStaticMarkup(
      createElement(HistoryScreen, { rides: seeded, title: "Ride history" }),
    );
    const rows = countRows(markup);
    expect(rows).toBeGreaterThan(0);
    expect(rows).toBeLessThanOrEqual(MAX_DOM_ROWS);
    expect(markup).toContain("150 rides");
    expect(markup).toContain("data-testid=\"history-scroll\"");
  });

  it("HistoryScreen renders rows with the five required facts (date, mode, distance, speeds, Wh)", () => {
    const markup = renderToStaticMarkup(createElement(HistoryScreen, { rides: seeded }));
    expect(markup).toContain("data-ride-date=");
    expect(markup).toContain("data-ride-mode=");
    expect(markup).toContain("data-ride-distance=");
    expect(markup).toContain("data-ride-speeds=");
    expect(markup).toContain("data-ride-wh=");
    // spot-check a real seeded row's date label
    const first = seeded[0]!;
    expect(markup).toContain(first.startedAt.slice(0, 10));
  });
});
