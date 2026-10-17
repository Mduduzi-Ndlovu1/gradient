/**
 * P2 plan-scoring tests (TDD slice 2, RED first). The planner reuses the
 * shared engine verbatim (scoreRoute + verdictFor); this module is the thin
 * composition the screen calls. The oracle is the SPEC.md anchor itself:
 * flat, 25 km/h, 1 km → 14.5 Wh.
 */
import { describe, expect, it } from "vitest";
import { scorePlan } from "./score.js";

describe("scorePlan", () => {
  it("matches the SPEC anchor on a flat 1 km line at 25 km/h", () => {
    const track: [number, number][] = [
      [-33.9, 18.4],
      [-33.9 + 1000 / 111320, 18.4],
    ];
    const out = scorePlan(track, [10, 10], "eskate", 25);
    expect(Math.abs(out.distanceM - 1000) / 1000).toBeLessThan(0.01);
    expect(out.climbM).toBe(0);
    expect(Math.abs(out.totalWh - 14.5) / 14.5).toBeLessThan(0.05);
    expect(out.verdict.level).toBe("ok");
  });

  it("flags an over-capacity plan as Stop", () => {
    const track: [number, number][] = [
      [-33.9, 18.4],
      [-33.9 + 100000 / 111320, 18.4],
    ];
    const out = scorePlan(track, [10, 10], "eskate", 25);
    expect(out.verdict.level).toBe("stop");
    expect(out.verdict.badge).toBe("Stop");
  });
});
