/**
 * Pure GPS ingestion for the record screen (WO-P1-A1).
 *
 * A 1 Hz fix stream is folded into a TrackerState. Every fix passes three
 * gates, in order, before it becomes part of the ride:
 *
 *   1. `stale`  — the fix clock did not move forward (duplicate / reordered).
 *   2. `jump`   — the fix sits more than MAX_FIX_JUMP_M from the last accepted
 *                 fix. It is rejected outright so a single bad fix can never
 *                 launch a fake polyline leg or a speed spike.
 *   3. `fast`   — the fix is reachable from the last accepted fix, but only at
 *                 a speed above the ceiling. Same rejection: the leg (and its
 *                 implied speed) never enters the ride.
 *
 * MAX_RIDE_SPEED_KMH is an ENGINEERING filter chosen by this work order
 * (60 km/h sits above every mode cruise in SPEC.md). It is NOT a value
 * sourced from the SPEC — do not quote it as one.
 */
import { haversine } from "@gradient/engine";
import type { LatLon } from "@gradient/engine";

/** Engineering filter, NOT a sourced spec value (see file header). */
export const MAX_RIDE_SPEED_KMH = 60;
/** Single-fix displacement ceiling in metres. */
export const MAX_FIX_JUMP_M = 100;
/** Sampling target: 1 Hz (watch.ts throttles the raw callbacks to this). */
export const WATCH_INTERVAL_MS = 1000;
/** Stored `track` spacing target, inside §8.2's 10–25 m band. */
export const TRACK_DOWNSAMPLE_M = 20;

export interface Fix {
  lat: number;
  lon: number;
  /** Device timestamp, epoch ms (geolocation `position.timestamp`). */
  tMs: number;
  /** Geolocation accuracy in metres, when the device reports one. */
  accuracyM?: number;
}

/** Why a fix did (not) enter the ride. */
export type FixVerdict = "seed" | "accept" | "stale" | "jump" | "fast";

export interface TrackerState {
  startedAtMs: number | null; // first accepted fix
  lastAccepted: Fix | null;
  pathM: number; // sum of accepted segment lengths
  movingMs: number; // sum of accepted segment durations
  maxSpeedKmh: number; // derived from accepted segments only
  acceptedCount: number;
  rejectedStale: number;
  rejectedJump: number;
  rejectedFast: number;
  samples: Fix[]; // accepted 1 Hz fixes in order (raw_track source)
  lastVerdict: FixVerdict | null;
}

export function initialTrackerState(): TrackerState {
  return {
    startedAtMs: null,
    lastAccepted: null,
    pathM: 0,
    movingMs: 0,
    maxSpeedKmh: 0,
    acceptedCount: 0,
    rejectedStale: 0,
    rejectedJump: 0,
    rejectedFast: 0,
    samples: [],
    lastVerdict: null,
  };
}

/** Speed a leg from `a` to `b` would imply, in km/h. */
export function legSpeedKmh(a: Fix, b: Fix): number {
  const dM = haversine([a.lat, a.lon] as LatLon, [b.lat, b.lon] as LatLon);
  const dS = (b.tMs - a.tMs) / 1000;
  if (dS <= 0) return Infinity; // classifyFix treats the fix as stale first
  return (dM / dS) * 3.6;
}

/** Which gate a fix hits, without mutating anything. */
export function classifyFix(s: TrackerState, fix: Fix): FixVerdict {
  const prev = s.lastAccepted;
  if (!prev) return "seed";
  const dS = (fix.tMs - prev.tMs) / 1000;
  if (dS <= 0) return "stale";
  const dM = haversine([prev.lat, prev.lon] as LatLon, [fix.lat, fix.lon] as LatLon);
  if (dM > MAX_FIX_JUMP_M) return "jump";
  if ((dM / dS) * 3.6 > MAX_RIDE_SPEED_KMH) return "fast";
  return "accept";
}

export function acceptFix(s: TrackerState, fix: Fix): TrackerState {
  const v = classifyFix(s, fix);
  const base: TrackerState = { ...s, samples: s.samples, lastVerdict: v };

  if (v === "stale") {
    return { ...base, rejectedStale: s.rejectedStale + 1 };
  }
  if (v === "jump") {
    return { ...base, rejectedJump: s.rejectedJump + 1 };
  }
  if (v === "fast") {
    return { ...base, rejectedFast: s.rejectedFast + 1 };
  }
  if (v === "seed") {
    return {
      ...base,
      startedAtMs: fix.tMs,
      lastAccepted: fix,
      acceptedCount: 1,
      samples: [...s.samples, fix],
    };
  }
  // accept
  const dM = haversine(
    [s.lastAccepted!.lat, s.lastAccepted!.lon] as LatLon,
    [fix.lat, fix.lon] as LatLon,
  );
  const dMs = fix.tMs - s.lastAccepted!.tMs;
  return {
    ...base,
    lastAccepted: fix,
    pathM: s.pathM + dM,
    movingMs: s.movingMs + dMs,
    maxSpeedKmh: Math.max(s.maxSpeedKmh, (dM / (dMs / 1000)) * 3.6),
    acceptedCount: s.acceptedCount + 1,
    samples: [...s.samples, fix],
  };
}

/** Derived average over the measured window (first → last accepted fix). */
export function avgSpeedKmh(s: TrackerState): number {
  const dS = s.movingMs / 1000;
  return dS > 0 ? (s.pathM / dS) * 3.6 : 0;
}

/** Elapsed wall-clock of the measured window, seconds. */
export function elapsedS(s: TrackerState): number {
  if (s.startedAtMs === null || !s.lastAccepted) return 0;
  return Math.max(0, (s.lastAccepted.tMs - s.startedAtMs) / 1000);
}
