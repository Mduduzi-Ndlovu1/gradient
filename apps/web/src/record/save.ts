/**
 * Save-to-API layer for the record screen (WO-P1-A1).
 *
 * Shapes a finished TrackerState into the POST /v1/rides body the rides API
 * boundary expects (apps/api/src/modules/rides/schema.ts, PLAN.md §9.1/§9.3).
 * Rules inherited from the WO-P1-C2 hand-off:
 *   - `started_at`/`finished_at` are real timestamps taken from the first and
 *     last accepted fix (the server derives speed from them).
 *   - `track` is resampled to the stored-spacing target (TRACK_DOWNSAMPLE_M,
 *     inside the ~10–25 m target) via the engine `resample`: every adjacent
 *     gap is the 20 m step to within the 7-dp quantisation (~5 mm), even when
 *     the fix stream is irregular. (Bounded, not "≤ 20 m" exactly — see
 *     docs/P1-SIGNOFF.md, wave-3c re-verification.)
 *   - `raw_track` keeps the full 1 Hz fidelity as [lat, lon, tSeconds] tuples.
 *   - No client-supplied metric fields: the server recomputes everything
 *     (§11.4), and omitting them is the simplest correct usage.
 */
import { resample } from "@gradient/engine";
import type { LatLon } from "@gradient/engine";
import {
  TRACK_DOWNSAMPLE_M,
  elapsedS,
  avgSpeedKmh,
} from "./tracker.js";
import type { Fix, TrackerState } from "./tracker.js";

/** The seven ride modes; must mirror RIDE_MODES in the api rides schema. */
export const RIDE_MODES = [
  "eskate",
  "ebike",
  "escooter",
  "euc",
  "push",
  "pedal",
  "kick",
] as const;
export type RideMode = (typeof RIDE_MODES)[number];

export const RIDE_MODE_LABELS: Record<RideMode, string> = {
  eskate: "E-skate",
  ebike: "E-bike",
  escooter: "E-scooter",
  euc: "EUC",
  push: "Push",
  pedal: "Pedal",
  kick: "Kick",
};

export interface SavePayload {
  device_id: string;
  mode: RideMode;
  started_at: string;
  finished_at: string;
  board_config: Record<string, unknown>;
  track: [number, number][];
  raw_track: [number, number, number][];
}

export function rideWindow(s: TrackerState): { startedAtMs: number; finishedAtMs: number } | null {
  if (s.startedAtMs === null || !s.lastAccepted) return null;
  return { startedAtMs: s.startedAtMs, finishedAtMs: s.lastAccepted.tMs };
}

/** True when the recorded window is pasteable into POST /v1/rides. */
export function isSavable(s: TrackerState): boolean {
  const w = rideWindow(s);
  if (!w || s.samples.length < 2) return false;
  return w.finishedAtMs > w.startedAtMs;
}

function asLatLon(f: Fix): LatLon {
  return [f.lat, f.lon];
}

/** 7-decimal quantisation, matching the server's stored WKT precision. */
function q7(v: number): number {
  return Math.round(v * 1e7) / 1e7;
}

/**
 * Build the stored `track` from the 1 Hz fixes via the engine `resample`
 * (SPEC §8.2): it walks the line emitting a point every TRACK_DOWNSAMPLE_M
 * metres and carries the remainder across vertices, so it coalesces dense
 * samples AND densifies long legs in one pass.
 *
 * The invariant is mechanical and is asserted in the tests: every adjacent gap
 * in `track` is <= TRACK_DOWNSAMPLE_M (20 m, inside the ~10–25 m target), with
 * all gaps exactly 20 m except a shorter final remainder. A mean-derived integer
 * stride cannot offer this — a single long leg (a 6 s GPS dropout at speed)
 * survives untouched as an 80 m hole in the permanently-kept geometry.
 *
 * Output is quantised to 7 decimals, the precision the server's WKT round-trip
 * stores, so a POST→GET moves no coordinate. Endpoints stay exact.
 */
export function downsampleTrack(fixes: Fix[]): [number, number][] {
  if (fixes.length === 0) return [];
  if (fixes.length <= 2) {
    return fixes.map((f) => [q7(f.lat), q7(f.lon)] as [number, number]);
  }
  return resample(fixes.map(asLatLon), TRACK_DOWNSAMPLE_M).map(
    (p) => [q7(p[0]), q7(p[1])] as [number, number],
  );
}

export function buildSavePayload(s: TrackerState, deviceId: string, mode: RideMode): SavePayload {
  const w = rideWindow(s)!;
  const track = downsampleTrack(s.samples);
  return {
    device_id: deviceId,
    mode,
    started_at: new Date(w.startedAtMs).toISOString(),
    finished_at: new Date(w.finishedAtMs).toISOString(),
    board_config: {},
    track: track.map((p) => [p[0], p[1]] as [number, number]),
    raw_track: s.samples.map(
      (f) => [f.lat, f.lon, (f.tMs - w.startedAtMs) / 1000] as [number, number, number],
    ),
  };
}

/** Summary numbers shown on the screen and echoed in the save receipt. */
export function rideSummary(s: TrackerState) {
  return {
    distanceM: s.pathM,
    elapsedS: elapsedS(s),
    avgSpeedKmh: avgSpeedKmh(s),
    maxSpeedKmh: s.maxSpeedKmh,
    points: s.acceptedCount,
    rejected: {
      jump: s.rejectedJump,
      fast: s.rejectedFast,
      stale: s.rejectedStale,
    },
  };
}

/**
 * POST the payload. Writes carry the CSRF header the session guard requires
 * (`X-Requested-With: gradient`, PLAN.md §9.1 / WO-P1-C2 hand-off).
 */
export async function saveRide(
  payload: SavePayload,
  api: { base: string; post: string },
): Promise<{ ok: true; rideId: string } | { ok: false; message: string }> {
  let res: Response;
  try {
    res = await fetch(`${api.base}${api.post}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-Requested-With": "gradient" },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    return { ok: false, message: `Network error: ${String(err)}` };
  }
  if (res.status === 201) {
    const body = (await res.json()) as { ride?: { id?: string } };
    return { ok: true, rideId: body.ride?.id ?? "unknown" };
  }
  let detail = "";
  try {
    const err = (await res.json()) as { error?: { code?: string; message?: string } };
    detail = err?.error?.code ? `${err.error.code}: ${err.error.message ?? ""}` : JSON.stringify(err);
  } catch {
    detail = res.statusText;
  }
  return { ok: false, message: `HTTP ${res.status} — ${detail}` };
}
