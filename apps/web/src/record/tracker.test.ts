/**
 * WO-P1-A1 acceptance tests against a synthetic 1 Hz GPS fixture.
 *
 * Program row (docs/PROGRAM.md §5):
 *   1. derived path length within 2% of the fixture ground truth;
 *   2. no derived speed exceeds MAX_RIDE_SPEED_KMH (60 — an engineering
 *      filter, NOT a sourced spec value);
 *   3. a single >100 m fix jump is rejected rather than converted to a
 *      speed spike.
 */
import { describe, expect, it } from "vitest";
import { haversine } from "@gradient/engine";
import type { LatLon } from "@gradient/engine";
import {
  MAX_RIDE_SPEED_KMH,
  TRACK_DOWNSAMPLE_M,
  acceptFix,
  avgSpeedKmh,
  elapsedS,
  initialTrackerState,
} from "./tracker.js";
import type { Fix, TrackerState } from "./tracker.js";
import { buildSavePayload, isSavable, rideSummary } from "./save.js";

// Metre → degree conversions consistent with the engine's haversine
// (R = 6371 km), so the fixture's ground truth is exact by construction.
const R = 6_371_000;
const DEG_PER_M_LAT = 360 / (2 * Math.PI * R);
function degLonPerM(m: number, latDeg: number): number {
  return (DEG_PER_M_LAT * m) / Math.cos((latDeg * Math.PI) / 180);
}

const START: LatLon = [-33.9249, 18.4241]; // Cape Town CBD, engine-check anchor
const SPEED_MPS = 10; // 10 m/s = 36 km/h — normal riding, under the ceiling
const T0 = 1_760_000_000_000; // fixed epoch ms, deterministic

/** Straight northbound 1 Hz ride: n seconds at SPEED_MPS. */
function ride(t: number, n: number): Fix[] {
  const step = DEG_PER_M_LAT * SPEED_MPS; // degrees per 1 s tick
  const out: Fix[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ lat: START[0] + step * i, lon: START[1], tMs: T0 + t + i * 1000 });
  }
  return out;
}

function fold(fixes: Fix[], base: TrackerState = initialTrackerState()): TrackerState {
  return fixes.reduce(acceptFix, base);
}

describe("synthetic 1 Hz fixture — path length within 2% of ground truth", () => {
  it("derives 1190.0 m on a 120-sample straight ride at 10 m/s (= 36 km/h)", () => {
    const fixes = ride(0, 120);
    const st = fold(fixes);
    // Ground truth: 119 accepted segments of exactly 10 m each.
    const groundTruthM = 119 * SPEED_MPS;
    expect(st.acceptedCount).toBe(120);
    expect(Math.abs(st.pathM - groundTruthM) / groundTruthM).toBeLessThan(0.02);
    // and it is in fact tight to the metre, not just within 2%.
    expect(st.pathM).toBeCloseTo(groundTruthM, 3);
    expect(avgSpeedKmh(st)).toBeCloseTo(SPEED_MPS * 3.6, 3); // 36 km/h
  });

  it("tolerates realistic per-second jitter without breaking the 2% band", () => {
    // Same ride with ±0.3 m of cross-track noise; the fix-to-fix path can
    // differ from ground truth by at most the noise, far inside 2%.
    const jitter = (i: number) => degLonPerM(0.3, START[0]) * Math.sin(i / 3);
    const fixes = ride(0, 120).map((f, i) => ({ ...f, lon: f.lon + jitter(i) }));
    const st = fold(fixes);
    const groundTruthM = 119 * SPEED_MPS;
    expect(st.pathM / groundTruthM).toBeGreaterThan(0.98);
    expect(st.pathM / groundTruthM).toBeLessThan(1.02);
  });
});

describe("speed ceiling — MAX_RIDE_SPEED_KMH is an engineering filter", () => {
  it("derived speeds never exceed the ceiling on the clean fixture", () => {
    const st = fold(ride(0, 120));
    expect(st.maxSpeedKmh).toBeGreaterThan(0);
    expect(st.maxSpeedKmh).toBeLessThanOrEqual(MAX_RIDE_SPEED_KMH);
    expect(avgSpeedKmh(st)).toBeLessThanOrEqual(MAX_RIDE_SPEED_KMH);
  });

  it("a 40 m tick (144 km/h) is rejected as fast, not accepted as speed", () => {
    // Under the 100 m jump ceiling but impossibly quick at 1 Hz.
    const base = fold(ride(0, 5));
    const spike = { lat: START[0], lon: START[1] + degLonPerM(40, START[0]), tMs: T0 + 5_000 };
    const st = fold([spike], base);
    expect(st.rejectedFast).toBe(1);
    expect(st.acceptedCount).toBe(5);
    expect(st.pathM).toBeCloseTo(base.pathM, 9);
    expect(st.maxSpeedKmh).toBeLessThanOrEqual(MAX_RIDE_SPEED_KMH);
  });
});

describe("single >100 m fix jump is rejected, not a speed spike", () => {
  it("rejects a 150 m displaced fix and keeps the ride identical to a clean fold", () => {
    const clean = fold(ride(0, 120));
    const fixes = ride(0, 120);
    const jump = { lat: fixes[60]!.lat, lon: fixes[60]!.lon + degLonPerM(150, fixes[60]!.lat), tMs: T0 + 61_000 };
    // Sanity: the jump really is beyond the ceiling (>100 m ⇒ ≥540 km/h at 1 Hz).
    expect(haversine([fixes[59]!.lat, fixes[59]!.lon], [jump.lat, jump.lon])).toBeGreaterThan(100);
    // Normal flow, the outlier injected after the 60th fix, then normal fixes resume.
    const withJump = fold([fixes[60]!, jump, ...fixes.slice(61)], fold(fixes.slice(0, 60)));

    expect(withJump.rejectedJump).toBe(1);
    expect(withJump.acceptedCount).toBe(clean.acceptedCount);
    // The ride polyline is byte-identical to the clean fold: the jump fix
    // contributed neither a leg (path) nor a derived speed.
    expect(withJump.pathM).toBeCloseTo(clean.pathM, 9);
    expect(withJump.maxSpeedKmh).toBeCloseTo(clean.maxSpeedKmh, 9);
    expect(Math.max(...withJump.samples.map((f) => f.tMs))).toBe(clean.samples.at(-1)!.tMs);
    expect(withJump.samples.some((f) => f.lon === jump.lon && f.lat === jump.lat)).toBe(false);
    // Ground truth unchanged: derived length still within 2%.
    expect(Math.abs(withJump.pathM - 1190) / 1190).toBeLessThan(0.02);
  });
});

describe("window hygiene", () => {
  it("dup/reordered fixes are stale-rejected", () => {
    const fixes = ride(0, 4);
    // fixes[3] duplicated verbatim (Δt = 0), then fixes[2] re-arrived 2.5 s in.
    const fed = fold([...fixes, fixes[3]!, { ...fixes[2]!, tMs: T0 + 2_500 }]);
    expect(fed.rejectedStale).toBe(2);
    expect(fed.acceptedCount).toBe(4);
  });

  it("save payload carries the measured window and aligned arrays", () => {
    const st = fold(ride(0, 120));
    expect(isSavable(st)).toBe(true);
    const payload = buildSavePayload(st, "device-1", "eskate");
    expect(payload.started_at).toEqual(new Date(T0).toISOString());
    expect(payload.finished_at).toEqual(new Date(T0 + 119_000).toISOString());
    expect(Date.parse(payload.finished_at)).toBeGreaterThan(Date.parse(payload.started_at));
    // 1 Hz at 10 m/s → the save path resamples to a 20 m step, all in the §8.2 band.
    for (let i = 1; i < payload.track.length; i++) {
      const gap = haversine(payload.track[i - 1] as LatLon, payload.track[i] as LatLon);
      expect(gap).toBeGreaterThanOrEqual(9.9); // 10 m minus haversine eps
      expect(gap).toBeLessThanOrEqual(25);
    }
    expect(payload.raw_track).toHaveLength(st.samples.length); // full fidelity kept
    expect(payload.raw_track[0]).toEqual([st.samples[0]!.lat, st.samples[0]!.lon, 0]);
    const s = rideSummary(st);
    expect(s.maxSpeedKmh).toBeLessThanOrEqual(MAX_RIDE_SPEED_KMH);
    expect(elapsedS(st)).toBe(119);
  });

  it("a 1-sample ride is not savable", () => {
    const st = fold(ride(0, 1));
    expect(st.acceptedCount).toBe(1);
    expect(isSavable(st)).toBe(false);
  });

  it("bounds every saved track gap when the fix stream has a long irregular leg", () => {
    // Regression for the P1 sign-off failure (docs/P1-SIGNOFF.md): an 80 m leg
    // over 6 s is ~48 km/h, so it is INSIDE the tracker's limits (100 m jump
    // gate, 60 km/h ceiling) and must be accepted — the tracker is right to keep
    // it. It is therefore the save path's job not to leave an 80 m hole in the
    // permanently-kept geometry. A mean-derived integer stride cannot do that;
    // the engine `resample` can, because it densifies long legs.
    const fixes: Fix[] = ride(0, 10);
    const prev = fixes[fixes.length - 1]!;
    fixes.push({ lat: prev.lat + DEG_PER_M_LAT * 80, lon: prev.lon, tMs: prev.tMs + 6_000 });
    const after = fixes[fixes.length - 1]!;
    for (let i = 1; i <= 10; i++) {
      fixes.push({
        lat: after.lat + DEG_PER_M_LAT * SPEED_MPS * i,
        lon: after.lon,
        tMs: after.tMs + i * 1000,
      });
    }

    const st = fold(fixes);
    expect(st.acceptedCount).toBe(fixes.length); // nothing rejected
    expect(st.rejectedJump).toBe(0);
    expect(st.rejectedFast).toBe(0);

    const payload = buildSavePayload(st, "device-1", "eskate");
    let maxGap = 0;
    for (let i = 1; i < payload.track.length; i++) {
      maxGap = Math.max(
        maxGap,
        haversine(payload.track[i - 1] as LatLon, payload.track[i] as LatLon),
      );
    }
    // No adjacent stored point may be further than the target step apart.
    expect(maxGap).toBeLessThanOrEqual(TRACK_DOWNSAMPLE_M + 0.5);
  });
});
