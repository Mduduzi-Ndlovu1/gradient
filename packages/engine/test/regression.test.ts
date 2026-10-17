/**
 * THE regression oracle (PLAN.md §11.3).
 * Expected values are canonical in SPEC.md "The physics model".
 * If any case moves more than ~5%, the change is wrong — not the values.
 */
import { describe, expect, it } from "vitest";
import { segWh } from "../src/physics.js";
import { MODES, RIDER_KIT_KG } from "../src/modes.js";
import { band } from "../src/bands.js";
import { haversine, resample, cumulative, routeSegments } from "../src/geometry.js";
import { smooth3 } from "../src/elevation.js";
import { scoreRoute } from "../src/scoring.js";
import { verdictFor } from "../src/verdict.js";
import type { LatLon } from "../src/geometry.js";

const REL_TOL = 0.05; // 5% — per SPEC.md

function expectClose(actual: number, expected: number): void {
  expect(Math.abs(actual - expected) / expected).toBeLessThan(REL_TOL);
}

describe("SPEC regression values (e-skate defaults: mass 116.8 kg, eff 80%)", () => {
  it("flat, 25 km/h, 1 km → 14.5 Wh", () => {
    expectClose(segWh(1000, 0, 116.8, 25), 14.5);
  });

  it("flat, 40 km/h, 1 km → 24.7 Wh", () => {
    expectClose(segWh(1000, 0, 116.8, 40), 24.7);
  });

  it("1.9 km with 60 m ascent, 25 km/h → 51.4 Wh", () => {
    expectClose(segWh(1900, 60 / 1900, 116.8, 25), 51.4);
  });

  it("scoreRoute agrees with segWh on the same single segment", () => {
    const pts: LatLon[] = [
      [0, 0],
      [0, 0.0171], // ~1.9 km at the equator
    ];
    const dist = haversine(pts[0]!, pts[1]!);
    const elev = [0, 60];
    const { totalWh, totalClimb } = scoreRoute(pts, elev, 116.8, 25);
    expectClose(totalWh, segWh(dist, 60 / dist, 116.8, 25));
    expect(totalClimb).toBeCloseTo(60, 6);
  });
});

describe("human-powered spot values (kcal/km)", () => {
  const kcalPerKm = (modeId: string, vKmh: number): number => {
    const phys = MODES[modeId]!.phys;
    const mass = RIDER_KIT_KG + phys.vehicleKg;
    return segWh(1000, 0, mass, vKmh, phys) * 0.86;
  };

  it("pushing at 12 km/h → ~27 kcal/km", () => {
    expectClose(kcalPerKm("push", 12), 27);
  });

  it("pedalling at 20 km/h → ~25 kcal/km", () => {
    expectClose(kcalPerKm("bike", 20), 25);
  });

  it("kicking at 12 km/h → ~17 kcal/km", () => {
    expectClose(kcalPerKm("kick", 12), 17);
  });
});

describe("zero clamp (no regen credited)", () => {
  it("steep descent draws nothing, not negative energy", () => {
    expect(segWh(1000, -0.2, 116.8, 25)).toBe(0);
  });
});

describe("gradient bands stay asymmetric", () => {
  it("+9% is a working climb; −10% is a steep descent", () => {
    expect(band(9).k).toBe("working climb");
    expect(band(-10).k).toBe("steep descent");
  });

  it("band boundaries", () => {
    expect(band(-12).k).toBe("past braking");
    expect(band(-8).k).toBe("steep descent");
    expect(band(-4).k).toBe("watch your speed");
    expect(band(0).k).toBe("easy going");
    expect(band(3.9).k).toBe("easy going");
    expect(band(9.9).k).toBe("working climb");
    expect(band(14.9).k).toBe("hard climb");
    expect(band(15).k).toBe("at the motor limit");
  });
});

describe("resample gaps are exactly step except the final remainder", () => {
  it("straight 250 m line at 50 m step", () => {
    const line: LatLon[] = [
      [0, 0],
      [0, 0.00225], // ~250 m
    ];
    const pts = resample(line, 50);
    for (let i = 1; i < pts.length - 1; i++) {
      expect(haversine(pts[i - 1]!, pts[i]!)).toBeCloseTo(50, 0);
    }
    const lastGap = haversine(pts[pts.length - 2]!, pts[pts.length - 1]!);
    expect(lastGap).toBeLessThanOrEqual(50);
  });

  // Regression: the original carry logic seeded the per-segment position with
  // the leftover distance and then compared it against the segment length
  // alone, so a run of segments shorter than `step` consumed the remainder
  // without ever emitting. 190 m of 10 m fixes at a 20 m step collapsed to two
  // points 190 m apart. Inputs here are deliberately many SHORT segments, which
  // is the shape real 1 Hz GPS produces and the shape the old test never used.
  const M_PER_DEG = (2 * Math.PI * 6_371_000) / 360;
  const eastLine = (n: number, everyM: number): LatLon[] =>
    Array.from({ length: n }, (_, i) => [0, (i * everyM) / M_PER_DEG] as LatLon);

  it("accumulates many short segments into full steps (20 m step, 10 m fixes)", () => {
    const pts = resample(eastLine(20, 10), 20);
    // 190 m of input → a point at 20, 40, … 180, plus the final end point.
    expect(pts.length).toBe(11);
    for (let i = 1; i < pts.length - 1; i++) {
      expect(haversine(pts[i - 1]!, pts[i]!)).toBeCloseTo(20, 0);
    }
    expect(haversine(pts[pts.length - 2]!, pts[pts.length - 1]!)).toBeCloseTo(10, 0);
  });

  it("densifies a long leg so no gap exceeds the step", () => {
    const line: LatLon[] = [
      [0, 0],
      [0, 80 / M_PER_DEG], // a single 80 m leg
    ];
    const pts = resample(line, 20);
    expect(pts.length).toBe(5); // 20/40/60/80 …
    for (let i = 1; i < pts.length; i++) {
      expect(haversine(pts[i - 1]!, pts[i]!)).toBeLessThanOrEqual(20.1);
    }
  });

  it("mixes short and long segments without leaving a hole", () => {
    const line: LatLon[] = [...eastLine(10, 10), [0, (10 * 10 + 80) / M_PER_DEG] as LatLon];
    const pts = resample(line, 20);
    for (let i = 1; i < pts.length; i++) {
      expect(haversine(pts[i - 1]!, pts[i]!)).toBeLessThanOrEqual(20.1);
    }
  });
});

describe("smooth3 suppresses single-sample noise", () => {
  it("averages the middle of three", () => {
    expect(smooth3([10, 100, 10])).toEqual([10, 40, 10]);
  });

  it("short arrays pass through", () => {
    expect(smooth3([5])).toEqual([5]);
  });
});

describe("verdict ordering (braking > battery > climb)", () => {
  const flatSegs = (gradePct: number, n = 3): ReturnType<typeof routeSegments> => {
    const line: LatLon[] = Array.from({ length: n + 1 }, (_, i) => [0, i * 0.001]);
    const stepLen = haversine(line[0]!, line[1]!);
    const elev = line.map((_, i) => i * (gradePct / 100) * stepLen);
    const lineCum = cumulative(line);
    const cum = cumulative(line);
    return routeSegments(line, lineCum, line, elev, cum);
  };

  it("past the braking limit → stop, even with battery to spare", () => {
    const v = verdictFor(flatSegs(-13), 10, 300, 30, 12);
    expect(v.level).toBe("stop");
  });

  it("over usable battery → stop", () => {
    const v = verdictFor(flatSegs(0), 400, 300, 30, 12);
    expect(v.level).toBe("stop");
  });

  it("past climb limit → caution", () => {
    const v = verdictFor(flatSegs(30), 10, 300, 30, 12);
    expect(v.level).toBe("caution");
  });

  it("comfortable route → ok", () => {
    const v = verdictFor(flatSegs(2), 10, 300, 30, 12);
    expect(v.level).toBe("ok");
  });
});
