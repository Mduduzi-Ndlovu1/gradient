/**
 * Save-to-API layer for the record screen (WO-P1-A1).
 *
 * Shapes a finished TrackerState into the POST /v1/rides body the rides API
 * boundary expects (apps/api/src/modules/rides/schema.ts, PLAN.md §9.1/§9.3).
 * Rules inherited from the WO-P1-C2 hand-off:
 *   - `started_at`/`finished_at` are real timestamps taken from the first and
 *     last accepted fix (the server derives speed from them).
 *   - `track` is downsampled into the §8.2 10–25 m band (TRACK_DOWNSAMPLE_M).
 *   - `raw_track` keeps the full 1 Hz fidelity as [lat, lon, tSeconds] tuples.
 *   - No client-supplied metric fields: the server recomputes everything
 *     (§11.4), and omitting them is the simplest correct usage.
 */
import { haversine } from "@gradient/engine";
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

/**
 * Thin the 1 Hz polyline into the §8.2 10–25 m band: pick an integer stride
 * `n` from the mean sample spacing, shrinking it whenever one stride would
 * overshoot 25 m. First and last points are always kept (§14.3 depends on
 * the ends). engine `resample` is densify-only — it cannot coalesce segments
 * shorter than the step (true for 1 Hz samples at ≤16.67 m/s), so the record
 * screen carries its own stride-based thinning.
 */
export function downsampleTrack(fixes: Fix[]): [number, number][] {
  const toTrack = (fs: Fix[]): [number, number][] => fs.map((f) => [f.lat, f.lon] as [number, number]);
  if (fixes.length <= 2) return toTrack(fixes);
  let totalM = 0;
  for (let i = 1; i < fixes.length; i++) {
    totalM += haversine(asLatLon(fixes[i - 1]!), asLatLon(fixes[i]!));
  }
  const meanSpacingM = totalM / (fixes.length - 1);
  let every = Math.max(1, Math.round(TRACK_DOWNSAMPLE_M / meanSpacingM));
  while (every > 1 && every * meanSpacingM > 25) every--;
  const out = toTrack(fixes.filter((_, i) => i % every === 0));
  const last = asLatLon(fixes[fixes.length - 1]!);
  const tail = out[out.length - 1]!;
  if (haversine(tail, last) > 1) out.push(last);
  return out;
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
