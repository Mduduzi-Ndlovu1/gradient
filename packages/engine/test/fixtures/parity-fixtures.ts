/**
 * Engine-parity fixtures (WO-P1-D2 — the engine-parity gate).
 *
 * Canonical sources, linked not restated (PLAN.md §1.2):
 *  - SPEC.md "The physics model" → the three regression anchors (14.5 / 24.7 /
 *    51.4 Wh) and the ~5% rule ("If a change moves these by more than ~5%, the
 *    change is wrong").
 *  - PLAN.md §11.3 (the regression oracle) and §15.2 (a PR cannot merge unless
 *    the oracle passes).
 *  - WO-P1-C2 (`apps/api/src/modules/rides/recompute.ts`) — the authoritative
 *    server recomputation contract: stored metrics are the engine's own numbers.
 *
 * A "persisted ride" here is exactly what `PgRideStore.create` writes after the
 * API has recomputed it (§11.4): the geometry, an optional elevation profile,
 * the duration, an optional 1 Hz raw track, and the `battery_wh_used` column.
 * `persistedWh` is the value that was *stored* — pinned to what the real
 * `recomputeRide` path produced when this fixture was authored (captured from
 * `pnpm --filter api exec tsx`, matching WO-P1-C2 §3.1 bit-for-bit). Pinning is
 * the point: if the physics ever drifts, the fresh recompute moves and the gate
 * fails, which a self-derived expected value could never detect.
 *
 * This module is intentionally dependency-free (no `@gradient/engine`, no
 * vitest, no api imports) so the api test can import it across package
 * boundaries without pulling the engine's test surface into the api build.
 *
 * Physics is never re-derived here; the computation under test always runs
 * through the engine's own exported functions (`scoreRoute`/`cumulative`) on
 * the api side through the real `recomputeRide`.
 */

/** [lat, lon] — matching the engine's `LatLon`. */
export type ParityPoint = [number, number];

/** 1 Hz sample: [lat, lon, tSeconds] — matching the api's `RawSample`. */
export type ParityRawSample = [number, number, number];

/** The seven ride modes (identical members to the api's `RideMode`). */
export type ParityMode = "eskate" | "ebike" | "escooter" | "euc" | "push" | "pedal" | "kick";

/** SPEC.md oracle band: "~5%". */
export const REL_TOL = 0.05;

/** Metres per degree of latitude at the engine's spherical radius (R·π/180). */
export const METRES_PER_DEG_LAT = (Math.PI / 180) * 6_371_000;

/** One persisted ride, plus the SPEC anchor it must stay inside. */
export interface ParityFixture {
  id: string;
  label: string;
  mode: ParityMode;
  track: ParityPoint[];
  /** DEM elevation per track point, metres (§12.4). */
  elevM: number[];
  durationS: number;
  /** 1 Hz fidelity samples, or null when the ride has none. */
  rawTrack: ParityRawSample[] | null;
  /** The SPEC.md "Regression values" anchor this ride is judged against, Wh. */
  specWh: number;
  /** The `battery_wh_used` column as persisted by the API, Wh. */
  persistedWh: number;
  /** true = must recompute inside the band; false = explicit negative control. */
  expectParity: boolean;
}

/** A 2-point straight-north line whose haversine length is `metres`. */
export function trackFor(metres: number): ParityPoint[] {
  return [
    [-33.9, 18.4],
    [-33.9 + metres / METRES_PER_DEG_LAT, 18.4],
  ];
}

/** Duration (s, rounded) that makes the measured average speed `speedKmh`. */
export function durationFor(metres: number, speedKmh: number): number {
  return Math.max(1, Math.round(metres / (speedKmh / 3.6)));
}

/** Evenly spaced 1 Hz samples whose measured average speed ≈ distance/span. */
export function rawTrackFor(metres: number, durationS: number, steps = 4): ParityRawSample[] {
  const samples: ParityRawSample[] = [];
  const lat0 = -33.9;
  for (let i = 0; i < steps; i++) {
    const t = (durationS * i) / (steps - 1);
    samples.push([lat0 + (metres * i) / (steps - 1) / METRES_PER_DEG_LAT, 18.4, t]);
  }
  return samples;
}

/** The three SPEC.md regression anchors, verbatim from the table. */
export const SPEC_ANCHORS: readonly { id: string; label: string; metres: number; riseM: number; speedKmh: number; specWh: number }[] = [
  { id: "spec-flat-25", label: "flat, 25 km/h, 1 km → 14.5 Wh", metres: 1000, riseM: 0, speedKmh: 25, specWh: 14.5 },
  { id: "spec-flat-40", label: "flat, 40 km/h, 1 km → 24.7 Wh", metres: 1000, riseM: 0, speedKmh: 40, specWh: 24.7 },
  { id: "spec-climb", label: "1.9 km with 60 m ascent, 25 km/h → 51.4 Wh", metres: 1900, riseM: 60, speedKmh: 25, specWh: 51.4 },
] as const;

/**
 * Pinned engine outputs — what the api actually stored for each anchor, read
 * back off the real `recomputeRide` path (WO-P1-C2 §3.1 evidence). Depended on
 * only as "the persisted value", never as a source of physics.
 */
const PERSISTED_FLAT_25 = 14.48751054527136;
const PERSISTED_FLAT_40 = 24.675106995892936;
const PERSISTED_CLIMB = 51.349175286844485;

/** All fixtures the gate runs against. */
export const PARITY_FIXTURES: readonly ParityFixture[] = [
  {
    id: "spec-flat-25",
    label: "flat, 25 km/h, 1 km — persisted at 14.4875 Wh (SPEC 14.5)",
    mode: "eskate",
    track: trackFor(1000),
    elevM: [0, 0],
    durationS: durationFor(1000, 25),
    rawTrack: null,
    specWh: 14.5,
    persistedWh: PERSISTED_FLAT_25,
    expectParity: true,
  },
  {
    id: "spec-flat-40",
    label: "flat, 40 km/h, 1 km — persisted at 24.6751 Wh (SPEC 24.7)",
    mode: "eskate",
    track: trackFor(1000),
    elevM: [0, 0],
    durationS: durationFor(1000, 40),
    rawTrack: null,
    specWh: 24.7,
    persistedWh: PERSISTED_FLAT_40,
    expectParity: true,
  },
  {
    id: "spec-climb",
    label: "1.9 km, 60 m ascent, 25 km/h — persisted at 51.3492 Wh (SPEC 51.4)",
    mode: "eskate",
    track: trackFor(1900),
    elevM: [0, 60],
    durationS: durationFor(1900, 25),
    rawTrack: null,
    specWh: 51.4,
    persistedWh: PERSISTED_CLIMB,
    expectParity: true,
  },
  {
    // Same SPEC climb anchor, but the ride carries a 1 Hz raw track instead of
    // letting the duration imply the speed — the other measured-speed branch of
    // the real recomputation path (§11.4).
    id: "spec-climb-raw",
    label: "1.9 km, 60 m ascent, 25 km/h — same ride via raw_track samples",
    mode: "eskate",
    track: trackFor(1900),
    elevM: [0, 60],
    durationS: durationFor(1900, 25),
    rawTrack: rawTrackFor(1900, durationFor(1900, 25)),
    specWh: 51.4,
    persistedWh: PERSISTED_CLIMB,
    expectParity: true,
  },
  {
    // THE EXPLICIT FAILING FIXTURE. Identical geometry to the first anchor, but
    // `battery_wh_used` was persisted as 57% of the correct value — exactly the
    // kind of silent drift a regression introduces. `expectParity: false` keeps
    // it in the suite as a live negative control: the gate must reject it.
    id: "spec-flat-25-corrupt",
    label: "CORRUPT persisted Wh (5.8 vs ~14.5) — the gate must reject this",
    mode: "eskate",
    track: trackFor(1000),
    elevM: [0, 0],
    durationS: durationFor(1000, 25),
    rawTrack: null,
    specWh: 14.5,
    persistedWh: 5.8,
    expectParity: false,
  },
] as const;

/** The explicit failing fixture, for tests that assert the gate has teeth. */
export const CORRUPT_FIXTURE: ParityFixture = (() => {
  const found = PARITY_FIXTURES.find((f) => !f.expectParity);
  if (!found) throw new Error("parity fixtures must include an explicit failing fixture");
  return found;
})();

/** Relative deviation of `persisted` from a fresh recompute, floored at 0.01 Wh. */
export function parityDeviation(freshWh: number, persistedWh: number): number {
  return Math.abs(persistedWh - freshWh) / Math.max(Math.abs(freshWh), 0.01);
}

/** The gate predicate: is the persisted value within `tol` of the fresh recompute? */
export function parityHolds(freshWh: number, persistedWh: number, tol = REL_TOL): boolean {
  return parityDeviation(freshWh, persistedWh) <= tol;
}

/** Is a value inside the SPEC oracle's ~5% band for a regression anchor? */
export function withinSpec(valueWh: number, specWh: number, tol = REL_TOL): boolean {
  return Math.abs(valueWh - specWh) / specWh <= tol;
}
