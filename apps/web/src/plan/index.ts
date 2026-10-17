/**
 * P2 route-planning surface: apps/web/src/plan/ — geo-proxy client,
 * draw-a-route waypoints, engine scoring, and the Plan screen.
 */
export { GeoApiError, fetchElevation, fetchRoute, geocodePlace } from "./client.js";
export type { ElevationResult, GeocodeHit, GeoApi, RouteResult } from "./client.js";
export { MAX_WAYPOINTS, addWaypoint, clearWaypoints, removeWaypoint } from "./draw.js";
export { scorePlan } from "./score.js";
export type { PlanScore } from "./score.js";
export { PlanScreen } from "./PlanScreen.jsx";
