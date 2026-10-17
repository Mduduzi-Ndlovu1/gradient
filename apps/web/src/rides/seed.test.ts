/**
 * Seeded ride generator (WO-P1-A2): determinism, shape, and physical sanity
 * of the >100 demo/acceptance rides.
 */
import { describe, expect, it } from "vitest";
import { haversine } from "@gradient/engine";
import {
  DEFAULT_SEED,
  DEFAULT_SEED_COUNT,
  SEED_EPOCH_MS,
  generateSeededRides,
  historyTotals,
} from "./seed.js";
import { elevFromRawTrack, terrainClimbM } from "./types.js";
import { rideVerdict } from "./verdict.js";
import { RIDE_MODE_LABELS } from "../record/save.js";
import { TRACK_DOWNSAMPLE_M } from "../record/tracker.js";
import type { Ride } from "./types.js";

describe("generateSeededRides", () => {
  const rides = generateSeededRides();

  it("seeds more than 100 rides by default", () => {
    expect(DEFAULT_SEED_COUNT).toBeGreaterThan(100);
    expect(rides.length).toBe(DEFAULT_SEED_COUNT);
  });

  it("is deterministic: same seed ⇒ byte-identical rides", () => {
    const a = generateSeededRides({ count: 5, seed: 99, now: SEED_EPOCH_MS });
    const b = generateSeededRides({ count: 5, seed: 99, now: SEED_EPOCH_MS });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = generateSeededRides({ count: 5, seed: 100, now: SEED_EPOCH_MS });
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
  });

  it("returns newest-first rides with distinct ids and a sane time order", () => {
    const ids = new Set(rides.map((r) => r.id));
    expect(ids.size).toBe(rides.length);
    for (let i = 1; i < rides.length; i++) {
      expect(Date.parse(rides[i - 1]!.startedAt)).toBeGreaterThan(Date.parse(rides[i]!.startedAt));
    }
    for (const r of rides) {
      expect(Date.parse(r.finishedAt)).toBeGreaterThan(Date.parse(r.startedAt));
      expect(r.durationS).toBeGreaterThan(0);
      expect(RIDE_MODE_LABELS[r.mode]).toBeTruthy();
    }
  });

  it("produces physically sane geometry and metrics on every ride", () => {
    for (const r of rides) {
      expect(r.track.length).toBeGreaterThanOrEqual(2);
      expect(r.distanceM).toBeGreaterThan(100);
      expect(r.distanceM).toBeLessThan(60_000);
      expect(r.avgSpeedKmh).toBeGreaterThan(2);
      expect(r.maxSpeedKmh).toBeLessThanOrEqual(60); // record screen's engineering filter
      expect(r.maxSpeedKmh).toBeGreaterThanOrEqual(r.avgSpeedKmh * 0.999);
      expect(r.batteryWhUsed).toBeGreaterThan(0);
      expect(Number.isFinite(r.batteryWhUsed)).toBe(true);
      expect(Number.isFinite(r.elevGainM)).toBe(true);
    }
  });

  it("matches the track geometry to an independent haversine sum", () => {
    for (const r of rides.slice(0, 10)) {
      let sum = 0;
      for (let i = 1; i < r.track.length; i++) {
        sum += haversine(r.track[i - 1]!, r.track[i]!);
      }
      expect(Math.abs(sum - r.distanceM) / r.distanceM).toBeLessThan(1e-9);
    }
  });

  it("keeps the raw track at 1 Hz, quantised, with the track bounded to the save step", () => {
    for (const r of rides.slice(0, 25)) {
      const raw = r.rawTrack!;
      expect(raw.length).toBe(r.durationS + 1);
      for (let i = 1; i < raw.length; i++) {
        expect(raw[i]![2] - raw[i - 1]![2]).toBe(1); // exactly 1 Hz
      }
      // track keeps the exact endpoints of the raw line (§14.3 depends on them)
      expect(r.track[0]![0]).toBe(raw[0]![0]);
      expect(r.track[0]![1]).toBe(raw[0]![1]);
      const lastTrack = r.track[r.track.length - 1]!;
      const lastRaw = raw[raw.length - 1]!;
      expect(lastTrack[0]).toBe(lastRaw[0]);
      expect(lastTrack[1]).toBe(lastRaw[1]);
      // 7-decimal quantisation (the server's WKT precision)
      for (const [lat, lon] of r.track.slice(0, 5)) {
        expect(Math.round(lat * 1e7) / 1e7).toBe(lat);
        expect(Math.round(lon * 1e7) / 1e7).toBe(lon);
      }
      // The save path resamples every point to the §8.2 target step, so NO leg
      // may exceed it — this is the invariant the P1 sign-off found missing.
      let maxLeg = 0;
      let totalLeg = 0;
      for (let i = 1; i < r.track.length; i++) {
        const d = haversine(r.track[i - 1]!, r.track[i]!);
        if (d > maxLeg) maxLeg = d;
        totalLeg += d;
      }
      expect(maxLeg).toBeLessThanOrEqual(TRACK_DOWNSAMPLE_M + 0.5);
      expect(totalLeg / (r.track.length - 1)).toBeLessThanOrEqual(25);
    }
  });

  it("mixes terrain-carrying and plain rides, and stores metrics on the flat basis", () => {
    const withTerrain = rides.filter((r) => elevFromRawTrack(r) !== null);
    const without = rides.filter((r) => elevFromRawTrack(r) === null);
    expect(withTerrain.length).toBeGreaterThan(10);
    expect(without.length).toBeGreaterThan(10);
    // Terrain lives in the raw track only; the stored gain is the flat-basis
    // value the server computes for these payloads (no track_elev_m at save).
    let reliefSeen = 0;
    let totalObservedClimb = 0;
    for (const r of withTerrain) {
      expect(r.elevGainM).toBe(0);
      const e = elevFromRawTrack(r)!;
      const relief = Math.max(...e) - Math.min(...e);
      if (relief > 0) reliefSeen++;
      totalObservedClimb += terrainClimbM(e);
    }
    expect(reliefSeen).toBe(withTerrain.length); // every seeded terrain varies
    expect(totalObservedClimb).toBeGreaterThan(0);
  });

  it("produces verdicts across all three levels (and kcal text for human modes)", () => {
    const levels = new Set<string>();
    let kcalSeen = false;
    let boardSeen = false;
    for (const r of rides) {
      const v = rideVerdict(r);
      levels.add(v.verdict.level);
      if (v.verdict.text.includes("kcal")) kcalSeen = true;
      if (v.board.source === "mode_default") boardSeen = true;
    }
    expect([...levels].sort()).toEqual(["caution", "ok", "stop"]);
    expect(kcalSeen).toBe(true);
    expect(boardSeen).toBe(true);
  });

  it("summarises history totals", () => {
    const totals = historyTotals(rides);
    expect(totals.count).toBe(rides.length);
    const manual = rides.reduce(
      (acc, r) => ({ d: acc.d + r.distanceM, w: acc.w + r.batteryWhUsed, t: acc.t + r.durationS }),
      { d: 0, w: 0, t: 0 },
    );
    expect(totals.distanceM).toBeCloseTo(manual.d, 6);
    expect(totals.wh).toBeCloseTo(manual.w, 6);
    expect(totals.movingS).toBe(manual.t);
  });
});

describe("seeded ride shape vs the wire", () => {
  it("rides survive parseRideWire after rideToWire (round-trip through the api shape)", async () => {
    const { rideToWire } = await import("./export.js");
    const { parseRideWire } = await import("./types.js");
    const rides: Ride[] = generateSeededRides({ count: 3, seed: DEFAULT_SEED });
    for (const r of rides) {
      const parsed = parseRideWire(rideToWire(r));
      expect(parsed).toEqual(r);
    }
  });
});
