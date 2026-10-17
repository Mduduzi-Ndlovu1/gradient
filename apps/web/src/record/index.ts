/**
 * Record screen surface (WO-P1-A1): apps/web/src/record/.
 */
export {
  MAX_RIDE_SPEED_KMH,
  MAX_FIX_JUMP_M,
  WATCH_INTERVAL_MS,
  TRACK_DOWNSAMPLE_M,
  acceptFix,
  classifyFix,
  avgSpeedKmh,
  elapsedS,
  initialTrackerState,
  legSpeedKmh,
} from "./tracker.js";
export type { Fix, FixVerdict, TrackerState } from "./tracker.js";
export {
  buildSavePayload,
  isSavable,
  rideSummary,
  saveRide,
  rideWindow,
  RIDE_MODES,
  RIDE_MODE_LABELS,
} from "./save.js";
export type { RideMode, SavePayload } from "./save.js";
export { RecordScreen } from "./RecordScreen.jsx";
export { useRecord, gpsErrorLabel } from "./use-record.js";
export type { RecordHook, RecordPhase } from "./use-record.js";
export { GPS_ERROR_TEXT, watchLocation1Hz } from "./watch.js";
export type { GpsErrorCode } from "./watch.js";
