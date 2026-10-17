/**
 * Draw-a-route waypoint list (P2). The SVG canvas in PlanScreen owns pixels;
 * this module owns the point list and its bound — the server caps a route
 * request at 25 waypoints, so the 26th click is refused, never truncated.
 */
import type { LatLon } from "@gradient/engine";

/** Mirrors the server `routeBodySchema` waypoint cap. */
export const MAX_WAYPOINTS = 25;

export interface AddResult {
  points: LatLon[];
  rejected: "max" | null;
}

export function addWaypoint(points: LatLon[], pt: LatLon): AddResult {
  if (points.length >= MAX_WAYPOINTS) return { points, rejected: "max" };
  return { points: [...points, pt], rejected: null };
}

export function removeWaypoint(points: LatLon[], index: number): LatLon[] {
  return points.filter((_, i) => i !== index);
}

export function clearWaypoints(): LatLon[] {
  return [];
}
