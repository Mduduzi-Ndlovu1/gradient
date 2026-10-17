/**
 * WO-P1-C2 names this path for the rides API. The implementation lives in
 * `src/modules/rides/` to mirror the existing `src/modules/auth/` module
 * layout (server.ts imports it from here, so this file is the wiring point).
 */
export { ridesRoutes, DEFAULT_ENGINE_TOLERANCE } from "../modules/rides/routes.js";
export type { RideRouteOptions } from "../modules/rides/routes.js";
