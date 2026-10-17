/**
 * Unit tests for the pure engine recomputation (WO-P1-D1). No HTTP, no store:
 * these pin the speed rule, the elevation fallback, and the mode mapping that
 * the route layer depends on.
 */
import { describe, expect, it } from "vitest";
import { MODES, RIDER_KIT_KG, haversine, scoreRoute } from "@gradient/engine";
import { ENGINE_MODE_KEY, recomputeRide } from "../src/modules/rides/recompute.js";
import type { LatLon, RawSample, RideMode } from "../src/modules/rides/schema.js";

const METRES_PER_DEG_LAT = (Math.PI / 180) * 6_371_000;
const ORIGIN: LatLon = [-33.9, 18.4];
const NORTH_1KM: LatLon = [-33.9 + 1000 / METRES_PER_DEG_LAT, 18.4];

describe("ENGINE_MODE_KEY", () => {
  it("maps the two DB modes whose engine keys differ, and passes the rest through", () => {
    expect(ENGINE_MODE_KEY).toEqual({
      eskate: "eskate",
      ebike: "ebike",
      escooter: "scooter",
      euc: "euc",
      push: "push",
      pedal: "bike",
      kick: "kick",
    });
  });
});

describe("recomputeRide", () => {
  it("throws on a mode the engine does not know", () => {
    expect(() =>
      recomputeRide({
        mode: "hoverboard" as RideMode,
        track: [ORIGIN, NORTH_1KM],
        elevM: undefined,
        durationS: 144,
        rawTrack: null,
      }),
    ).toThrow("Unknown ride mode: hoverboard");
  });

  it("uses the geometry and duration when no raw track is supplied", () => {
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, NORTH_1KM],
      elevM: undefined,
      durationS: 144,
      rawTrack: null,
    });
    const distance = haversine(ORIGIN, NORTH_1KM);
    expect(m.distanceM).toBeCloseTo(distance, 6);
    expect(m.avgSpeedKmh).toBeCloseTo((distance / 144) * 3.6, 6);
    expect(m.maxSpeedKmh).toBeCloseTo(m.avgSpeedKmh, 9);
    expect(m.elevGainM).toBe(0);
  });

  it("measures average and max speed from raw samples when they span time", () => {
    const first: RawSample = [ORIGIN[0], ORIGIN[1], 0];
    const mid: RawSample = [NORTH_1KM[0], NORTH_1KM[1], 10];
    const last: RawSample = [-33.9 + 1500 / METRES_PER_DEG_LAT, 18.4, 20];
    const d1 = haversine([first[0], first[1]], [mid[0], mid[1]]);
    const d2 = haversine([mid[0], mid[1]], [last[0], last[1]]);
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, [last[0], last[1]]],
      elevM: undefined,
      durationS: 20,
      rawTrack: [first, mid, last],
    });
    expect(m.avgSpeedKmh).toBeCloseTo(((d1 + d2) / 20) * 3.6, 6);
    expect(m.maxSpeedKmh).toBeCloseTo(Math.max((d1 / 10) * 3.6, (d2 / 10) * 3.6), 6);
  });

  it("falls back to geometry when the raw track has a single sample", () => {
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, NORTH_1KM],
      elevM: undefined,
      durationS: 144,
      rawTrack: [[ORIGIN[0], ORIGIN[1], 0]],
    });
    expect(m.avgSpeedKmh).toBeCloseTo((haversine(ORIGIN, NORTH_1KM) / 144) * 3.6, 6);
  });

  it("falls back to geometry when the raw samples share a zero time span", () => {
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, NORTH_1KM],
      elevM: undefined,
      durationS: 144,
      rawTrack: [
        [ORIGIN[0], ORIGIN[1], 5],
        [NORTH_1KM[0], NORTH_1KM[1], 5],
      ],
    });
    expect(m.avgSpeedKmh).toBeCloseTo((haversine(ORIGIN, NORTH_1KM) / 144) * 3.6, 6);
  });

  it("uses the mode cruise speed when a ride has no measurable motion", () => {
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, ORIGIN],
      elevM: undefined,
      durationS: 60,
      rawTrack: null,
    });
    expect(m.distanceM).toBe(0);
    expect(m.avgSpeedKmh).toBe(MODES["eskate"]?.phys.speed);
    expect(m.maxSpeedKmh).toBe(MODES["eskate"]?.phys.speed);
  });

  it("uses the mode cruise speed when the duration is zero", () => {
    const m = recomputeRide({
      mode: "kick",
      track: [ORIGIN, NORTH_1KM],
      elevM: undefined,
      durationS: 0,
      rawTrack: null,
    });
    expect(m.avgSpeedKmh).toBe(MODES["kick"]?.phys.speed);
  });

  it("treats a misaligned elevation profile as flat ground", () => {
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, NORTH_1KM],
      elevM: [0, 50, 100],
      durationS: 144,
      rawTrack: null,
    });
    expect(m.elevGainM).toBe(0);
  });

  it("reports climb from an aligned elevation profile", () => {
    const m = recomputeRide({
      mode: "eskate",
      track: [ORIGIN, NORTH_1KM],
      elevM: [0, 60],
      durationS: 144,
      rawTrack: null,
    });
    expect(m.elevGainM).toBeCloseTo(60, 6);
  });

  it("maps escooter onto the engine's scooter physics", () => {
    const m = recomputeRide({
      mode: "escooter",
      track: [ORIGIN, NORTH_1KM],
      elevM: undefined,
      durationS: 144,
      rawTrack: null,
    });
    const phys = MODES["scooter"]?.phys;
    if (!phys) throw new Error("scooter params missing");
    const flat = scoreRoute(
      [ORIGIN, NORTH_1KM],
      [0, 0],
      RIDER_KIT_KG + phys.vehicleKg,
      m.avgSpeedKmh,
      phys,
    );
    expect(m.batteryWhUsed).toBeCloseTo(flat.totalWh, 9);
  });
});
