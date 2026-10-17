/**
 * Server-side engine recomputation (PLAN.md §9.3, §11.4). This is the
 * authoritative energy pass: the same `@gradient/engine` module the web client
 * bundles, so the two can never disagree. Pure — no HTTP, no SQL.
 *
 * Inputs and the speed rule (documented in the WO-P1-C2 report):
 *  - mass = RIDER_KIT_KG + mode vehicle mass (§11.2 invariant 3);
 *  - speed = measured average (haversine length ÷ elapsed time × 3.6) from the
 *    1 Hz `raw_track` when it has ≥2 samples with a positive time span,
 *    otherwise from the `track` geometry and the ride duration; falls back to
 *    the mode cruise speed when a ride has no measurable motion;
 *  - elevation = `track_elev_m` when supplied (client DEM lookups, §12.4),
 *    else a flat profile (grade 0) — the engine's degenerate case.
 */
import { MODES, RIDER_KIT_KG, cumulative, haversine, scoreRoute } from "@gradient/engine";
import type { LatLon, RawSample, RideMode } from "./schema.js";

/**
 * DB `ride_mode` values → engine `MODES` keys. They differ for two modes:
 * `escooter` (engine: "scooter") and `pedal` (engine: "bike"). Exported so
 * tests assert against the same mapping the server uses.
 */
export const ENGINE_MODE_KEY: Record<RideMode, keyof typeof MODES> = {
  eskate: "eskate",
  ebike: "ebike",
  escooter: "scooter",
  euc: "euc",
  push: "push",
  pedal: "bike",
  kick: "kick",
};

export interface RideEngineInput {
  mode: RideMode;
  track: LatLon[];
  elevM: number[] | undefined;
  durationS: number;
  rawTrack: RawSample[] | null;
}

export interface RideMetrics {
  distanceM: number;
  elevGainM: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  batteryWhUsed: number;
}

interface MeasuredSpeed {
  avgKmh: number;
  maxKmh: number;
}

function spanSeconds(samples: RawSample[]): number {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return 0;
  return Math.max(0, last[2] - first[2]);
}

/** Per-sample speeds + average over the whole span; 0 when it cannot be measured. */
function measureFromRaw(samples: RawSample[]): MeasuredSpeed {
  let total = 0;
  let max = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (!a || !b) continue;
    const dt = b[2] - a[2];
    if (dt <= 0) continue;
    total += haversine([a[0], a[1]], [b[0], b[1]]);
    max = Math.max(max, (haversine([a[0], a[1]], [b[0], b[1]]) / dt) * 3.6);
  }
  const span = spanSeconds(samples);
  return { avgKmh: span > 0 ? (total / span) * 3.6 : 0, maxKmh: max };
}

function measureSpeed(input: RideEngineInput, trackDistanceM: number, cruiseKmh: number): MeasuredSpeed {
  const raw = input.rawTrack;
  if (raw && raw.length >= 2) {
    const measured = measureFromRaw(raw);
    if (measured.avgKmh > 0) return measured;
  }
  const avg = input.durationS > 0 ? (trackDistanceM / input.durationS) * 3.6 : 0;
  if (avg <= 0) return { avgKmh: cruiseKmh, maxKmh: cruiseKmh };
  return { avgKmh: avg, maxKmh: avg };
}

export function recomputeRide(input: RideEngineInput): RideMetrics {
  const mode = MODES[ENGINE_MODE_KEY[input.mode]];
  if (!mode) throw new Error(`Unknown ride mode: ${input.mode}`);

  const cum = cumulative(input.track);
  const distanceM = cum[cum.length - 1] ?? 0;
  const elev =
    input.elevM && input.elevM.length === input.track.length
      ? input.elevM
      : input.track.map(() => 0);

  const speed = measureSpeed(input, distanceM, mode.phys.speed);
  const { totalWh, totalClimb } = scoreRoute(
    input.track,
    elev,
    RIDER_KIT_KG + mode.phys.vehicleKg,
    speed.avgKmh,
    mode.phys,
  );

  return {
    distanceM,
    elevGainM: totalClimb,
    maxSpeedKmh: speed.maxKmh,
    avgSpeedKmh: speed.avgKmh,
    batteryWhUsed: totalWh,
  };
}
