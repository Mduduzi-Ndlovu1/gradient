/**
 * Client-side engine recomputation for the ride detail screen (WO-P1-A2).
 *
 * This is a deliberate port of the server's authoritative pass,
 * `apps/api/src/modules/rides/recompute.ts` (WO-P1-C2, PLAN.md §11.4). Same
 * engine (`@gradient/engine`), same arithmetic, same order of operations, so
 * the detail screen can re-derive what the server computed when the ride was
 * saved and prove they are identical — see `parity.test.ts`, which imports the
 * *server* module and compares metric-by-metric with `Object.is`.
 *
 * Elevation basis — the one place the two sides can legitimately diverge:
 * the server recomputes from `track_elev_m` at write time, but the P1 store
 * keeps only the `elev_gain_m` scalar, so a ride as *read* carries no stored
 * profile. The client therefore recomputes on the flat profile (all zeros) —
 * which is exactly the basis on which every ride saved by the P1 record
 * screen was scored (it never sends elevation; see WO-P1-A1 report §5.1). If
 * a future client does send `track_elev_m`, the stored Wh will reflect a
 * profile this screen cannot re-derive, and `metricsMatchRide` will say so
 * out loud instead of pretending. §12.4 (DEM) is the fix, and it is P3.
 */
import { MODES, RIDER_KIT_KG, cumulative, haversine, scoreRoute } from "@gradient/engine";
import type { LatLon } from "@gradient/engine";
import type { RideMode } from "../record/save.js";
import type { RawSample, Ride } from "./types.js";

/**
 * DB `ride_mode` values → engine `MODES` keys. Identical to the server map
 * (recompute.ts): `escooter` → "scooter", `pedal` → "bike".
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
  /** Track-aligned elevation, or undefined for the flat profile. */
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

/**
 * Re-run the engine pass. Mirrors the server's `recomputeRide` line for line
 * (the parity test pins the two together); do not "simplify" one side without
 * the other.
 */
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

/** Recompute a stored ride on the read-time basis (flat profile, see header). */
export function recomputeFromRide(ride: Ride): RideMetrics {
  return recomputeRide({
    mode: ride.mode,
    track: ride.track,
    elevM: undefined,
    durationS: ride.durationS,
    rawTrack: ride.rawTrack,
  });
}

/**
 * Relative slack for the detail screen's "matches save" chip. 1e-9 sits far
 * below the 7-decimal (~1 cm) WKT quantisation the server itself applies to
 * stored coordinates, so any real disagreement — a DEM-scored save, a
 * different elevation basis, a drifted port — shows up as a mismatch, while
 * pure floating-point noise cannot. `parity.test.ts` asserts the stricter
 * exact (`Object.is`) equality on seeded data.
 */
const MATCH_SLACK_REL = 1e-9;

function sameNumber(a: number, b: number): boolean {
  return Object.is(a, b) || Math.abs(a - b) <= MATCH_SLACK_REL * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Do the ride's stored (save-time) engine outputs equal a recomputation? */
export function metricsMatchRide(ride: Ride, m: RideMetrics): boolean {
  return (
    sameNumber(ride.distanceM, m.distanceM) &&
    sameNumber(ride.elevGainM, m.elevGainM) &&
    sameNumber(ride.maxSpeedKmh, m.maxSpeedKmh) &&
    sameNumber(ride.avgSpeedKmh, m.avgSpeedKmh) &&
    sameNumber(ride.batteryWhUsed, m.batteryWhUsed)
  );
}
