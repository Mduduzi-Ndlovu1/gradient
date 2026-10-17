/**
 * Geolocation binding for the record screen (WO-P1-A1).
 *
 * `navigator.geolocation.watchPosition` fires at whatever cadence the device
 * delivers; this wrapper throttles the stream to the 1 Hz target
 * (WATCH_INTERVAL_MS) before it reaches the tracker, so the recorded window
 * and derived speeds are all built on one-half-second-gridded samples.
 */
import { WATCH_INTERVAL_MS } from "./tracker.js";
import type { Fix } from "./tracker.js";

export type GpsErrorCode =
  | "GEO_UNSUPPORTED"
  | "GEO_PERMISSION_DENIED"
  | "GEO_POSITION_UNAVAILABLE"
  | "GEO_TIMEOUT";

export const GPS_ERROR_TEXT: Record<GpsErrorCode, string> = {
  GEO_UNSUPPORTED: "This browser has no geolocation support.",
  GEO_PERMISSION_DENIED: "Location permission was denied — recording needs it.",
  GEO_POSITION_UNAVAILABLE: "No location fix available right now.",
  GEO_TIMEOUT: "No location fix within the timeout window.",
};

/** Start the watch; returns a stop that is safe to call more than once. */
export function watchLocation1Hz(
  onFix: (fix: Fix) => void,
  onError: (code: GpsErrorCode, message: string) => void,
): () => void {
  if (!("geolocation" in navigator)) {
    onError("GEO_UNSUPPORTED", GPS_ERROR_TEXT.GEO_UNSUPPORTED);
    return () => {};
  }
  let lastAcceptedMs = Number.NEGATIVE_INFINITY;
  let stopped = false;
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      if (stopped) return;
      const tMs = pos.timestamp;
      if (tMs - lastAcceptedMs < WATCH_INTERVAL_MS - 50) return; // throttle to 1 Hz
      lastAcceptedMs = tMs;
      const accuracyM = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : undefined;
      const fix: Fix = accuracyM === undefined
        ? { lat: pos.coords.latitude, lon: pos.coords.longitude, tMs }
        : { lat: pos.coords.latitude, lon: pos.coords.longitude, tMs, accuracyM };
      onFix(fix);
    },
    (err) => {
      const code: GpsErrorCode =
        err.code === err.PERMISSION_DENIED
          ? "GEO_PERMISSION_DENIED"
          : err.code === err.POSITION_UNAVAILABLE
            ? "GEO_POSITION_UNAVAILABLE"
            : err.code === err.TIMEOUT
              ? "GEO_TIMEOUT"
              : "GEO_POSITION_UNAVAILABLE";
      onError(code, `${GPS_ERROR_TEXT[code]} (${err.message})`);
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
  );
  return () => {
    if (stopped) return;
    stopped = true;
    navigator.geolocation.clearWatch(id!);
  };
}
