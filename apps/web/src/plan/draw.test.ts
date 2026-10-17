/**
 * P2 draw-a-route waypoint reducer tests (TDD slice 2, RED first). Pure list
 * ops: the SVG canvas in PlanScreen owns pixels, this module owns the point
 * list and its bounds (server cap: 25 waypoints).
 */
import { describe, expect, it } from "vitest";
import { MAX_WAYPOINTS, addWaypoint, clearWaypoints, removeWaypoint } from "./draw.js";

describe("draw-a-route waypoints", () => {
  it("appends points in click order", () => {
    let pts: [number, number][] = [];
    pts = addWaypoint(pts, [-33.9, 18.4]).points;
    pts = addWaypoint(pts, [-33.89, 18.4]).points;
    expect(pts).toEqual([
      [-33.9, 18.4],
      [-33.89, 18.4],
    ]);
  });

  it("refuses a 26th waypoint instead of breaching the server cap", () => {
    let pts: [number, number][] = [];
    for (let i = 0; i < MAX_WAYPOINTS; i++) {
      const r = addWaypoint(pts, [-33.9 + i * 0.001, 18.4]);
      expect(r.rejected).toBeNull();
      pts = r.points;
    }
    const over = addWaypoint(pts, [-33.8, 18.4]);
    expect(over.rejected).toBe("max");
    expect(over.points).toHaveLength(MAX_WAYPOINTS);
  });

  it("removes by index and clears", () => {
    const pts: [number, number][] = [
      [-33.9, 18.4],
      [-33.89, 18.4],
      [-33.88, 18.4],
    ];
    expect(removeWaypoint(pts, 1)).toEqual([
      [-33.9, 18.4],
      [-33.88, 18.4],
    ]);
    expect(clearWaypoints()).toEqual([]);
  });
});
