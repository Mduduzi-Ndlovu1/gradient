/**
 * Rides surface (WO-P1-A2): apps/web/src/rides/ — history list, ride detail,
 * engine parity, exports, seeded demo data.
 */
export { parseRideWire, elevFromRawTrack, rawSpeedsKmh, terrainClimbM, RideParseError } from "./types.js";
export type { RawSample, Ride, RidesPageWire } from "./types.js";
export { ENGINE_MODE_KEY, recomputeRide, recomputeFromRide, metricsMatchRide } from "./recompute.js";
export type { RideEngineInput, RideMetrics } from "./recompute.js";
export { boardForRide, rideVerdict, observedGradePct } from "./verdict.js";
export type { RideBoard, RideVerdict } from "./verdict.js";
export {
  generateSeededRides,
  historyTotals,
  trackDists,
  trackLengthM,
  DEFAULT_SEED,
  DEFAULT_SEED_COUNT,
  SEED_EPOCH_MS,
} from "./seed.js";
export type { SeedOptions } from "./seed.js";
export {
  RIDE_EXPORT_SCHEMA,
  downloadTextFile,
  exportFilename,
  rideToExport,
  rideToGpx,
  rideToJson,
  rideToWire,
} from "./export.js";
export type { RideExportExtras, RideExportFile } from "./export.js";
export { virtualWindow, MAX_DOM_ROWS, DEFAULT_ROW_H, DEFAULT_OVERSCAN } from "./virtual-window.js";
export type { VirtualWindow, VirtualWindowInput } from "./virtual-window.js";
export { fetchRide, fetchRidesPage, RidesApiError } from "./api.js";
export type { RidesApi, RidesPage } from "./api.js";
export { useRideHistory } from "./use-rides.js";
export type { RideHistorySource, RideHistoryState } from "./use-rides.js";
export { HistoryScreen, RideListWindow, RideRow, rideDayLabel, HISTORY_VIEWPORT_H } from "./HistoryScreen.js";
export type { HistoryScreenProps, RideListWindowProps, RideRowProps } from "./HistoryScreen.js";
export { RideDetail, MapReplay, ElevationProfile } from "./RideDetail.js";
export type { RideDetailProps, MapReplayProps, ElevationProfileProps } from "./RideDetail.js";
