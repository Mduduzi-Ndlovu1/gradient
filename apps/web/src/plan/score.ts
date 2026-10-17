/**
 * P2 plan scoring: the thin composition the Plan screen calls. All physics
 * stays in `@gradient/engine` (scoreRoute + verdictFor, shared verbatim with
 * the api); this picks the board preset and speed the same way the Phase 0
 * shell does so the verdict matches what a saved ride would cost.
 */
import {
  MODES,
  RIDER_KIT_KG,
  cumulative,
  parseBoardValue,
  routeSegments,
  scoreRoute,
  verdictFor,
} from "@gradient/engine";
import type { LatLon, Verdict } from "@gradient/engine";
import type { RideMode } from "../record/save.js";

export interface PlanScore {
  distanceM: number;
  climbM: number;
  totalWh: number;
  usableWh: number;
  verdict: Verdict;
}

export function scorePlan(
  track: LatLon[],
  elevM: number[],
  mode: RideMode = "eskate",
  speedKmh?: number,
): PlanScore {
  const m = MODES[mode]!;
  const board = m.boards[0]!;
  const { capWh, climbLimit, brakeLimit } = parseBoardValue(board.value);
  const usableWh = capWh * m.phys.usable;
  const mass = RIDER_KIT_KG + m.phys.vehicleKg;
  const { cum, totalWh, totalClimb } = scoreRoute(track, elevM, mass, speedKmh);
  const segs = routeSegments(track, cumulative(track), track, elevM, cum);
  const verdict = verdictFor(segs, totalWh, usableWh, climbLimit, brakeLimit, m);
  return {
    distanceM: cum[cum.length - 1] ?? 0,
    climbM: totalClimb,
    totalWh,
    usableWh,
    verdict,
  };
}
