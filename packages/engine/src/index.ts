/**
 * @gradient/engine — public surface. Pure functions only: no DOM, no network,
 * no storage, no framework imports (PLAN.md §7 invariant 1, §11).
 */
export { G, RHO, segWh } from "./physics.js";
export {
  MODES,
  RIDER_KIT_KG,
  parseBoardValue,
} from "./modes.js";
export type {
  PhysParams,
  TransportMode,
  BoardPreset,
  ModeId,
} from "./modes.js";
export { band } from "./bands.js";
export type { Band } from "./bands.js";
export {
  haversine,
  resample,
  cumulative,
  gradeAt,
  routeSegments,
} from "./geometry.js";
export type { LatLon, RouteSeg } from "./geometry.js";
export { smooth3 } from "./elevation.js";
export { scoreRoute } from "./scoring.js";
export type { ScoreResult } from "./scoring.js";
export { verdictFor } from "./verdict.js";
export type { Verdict, VerdictLevel } from "./verdict.js";
