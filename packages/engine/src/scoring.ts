/**
 * Route energy integration. The per-segment loop from the prototype's
 * buildPlan() / scoreAndSaveCustomRoute(), factored into a pure function so
 * web and api share it verbatim (PLAN.md §11.4).
 */
import { cumulative } from "./geometry.js";
import type { LatLon } from "./geometry.js";
import { segWh } from "./physics.js";
import type { PhysParams } from "./modes.js";

export interface ScoreResult {
  /** cumulative distance along pts, metres */
  cum: number[];
  /** total energy, Wh (metabolic Wh for human modes) */
  totalWh: number;
  /** total ascent, metres */
  totalClimb: number;
}

export function scoreRoute(
  pts: LatLon[],
  elev: number[],
  massKg: number,
  vKmh?: number,
  phys?: PhysParams,
): ScoreResult {
  const cum = cumulative(pts);
  let totalWh = 0;
  let totalClimb = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = cum[i]! - cum[i - 1]!;
    const rise = elev[i]! - elev[i - 1]!;
    const grade = rise / Math.max(1, d);
    totalWh += segWh(d, grade, massKg, vKmh, phys);
    if (rise > 0) totalClimb += rise;
  }
  return { cum, totalWh, totalClimb };
}
