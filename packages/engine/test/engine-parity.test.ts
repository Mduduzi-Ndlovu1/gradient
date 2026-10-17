/**
 * THE ENGINE-PARITY GATE — engine layer (WO-P1-D2, PLAN.md §11.3/§11.4, §15.2).
 *
 * Asserts that every persisted-ride fixture still recomputes, fresh, inside the
 * SPEC.md ~5% oracle band, and that the explicit failing fixture is rejected.
 * The api layer runs the same fixtures through the real `recomputeRide` path
 * (`apps/api/test/engine-parity-gate.test.ts`); this layer pins it to the
 * engine's own public surface so a break in either is caught.
 */
import { describe, expect, it } from "vitest";
import { MODES, RIDER_KIT_KG, cumulative, scoreRoute } from "../src/index.js";
import type { LatLon } from "../src/index.js";
import {
  CORRUPT_FIXTURE,
  PARITY_FIXTURES,
  SPEC_ANCHORS,
  parityHolds,
  withinSpec,
} from "./fixtures/parity-fixtures.js";
import type { ParityFixture } from "./fixtures/parity-fixtures.js";

/**
 * Fresh recompute of one persisted ride via the engine's exported functions.
 * Speed follows the api's geometry branch (distance ÷ duration) — the raw-track
 * fixtures measure the same average, so one path covers both.
 */
function recomputeFixture(f: ParityFixture): number {
  const phys = MODES[f.mode]?.phys;
  if (!phys) throw new Error(`no engine physics for mode ${f.mode}`);
  const cum = cumulative(f.track as LatLon[]);
  const distanceM = cum[cum.length - 1] ?? 0;
  const speedKmh = f.durationS > 0 ? (distanceM / f.durationS) * 3.6 : phys.speed;
  return scoreRoute(f.track as LatLon[], f.elevM, RIDER_KIT_KG + phys.vehicleKg, speedKmh, phys).totalWh;
}

/** The gate assertion, extracted so it can be run strictly against a bad row. */
function assertParity(f: ParityFixture): void {
  const fresh = recomputeFixture(f);
  expect(parityHolds(fresh, f.persistedWh), `${f.id}: persisted ${f.persistedWh} vs fresh ${fresh}`).toBe(true);
  expect(withinSpec(f.persistedWh, f.specWh), `${f.id}: ${f.persistedWh} outside SPEC ${f.specWh}`).toBe(true);
}

describe("engine-parity gate — persisted ride vs fresh engine recompute", () => {
  it("covers every SPEC.md regression anchor", () => {
    for (const anchor of SPEC_ANCHORS) {
      const fixture = PARITY_FIXTURES.find((f) => f.id === anchor.id);
      expect(fixture, `missing fixture for anchor ${anchor.id}`).toBeDefined();
      expect(fixture?.specWh).toBe(anchor.specWh);
    }
  });

  for (const fixture of PARITY_FIXTURES) {
    if (fixture.expectParity) {
      it(`passes: ${fixture.label}`, () => {
        assertParity(fixture);
      });
    } else {
      it(`rejects: ${fixture.label}`, () => {
        const fresh = recomputeFixture(fixture);
        expect(parityHolds(fresh, fixture.persistedWh)).toBe(false);
        expect(withinSpec(fixture.persistedWh, fixture.specWh)).toBe(false);
      });
    }
  }
});

describe("engine-parity gate has teeth (the explicit failing fixture)", () => {
  it("fails a strict run against the corrupt fixture — the gate is not vacuous", () => {
    expect(() => assertParity(CORRUPT_FIXTURE)).toThrow();
  });

  it("a 6% drift on a correct fixture is rejected", () => {
    const fixture = PARITY_FIXTURES[0];
    if (!fixture) throw new Error("no first fixture");
    const fresh = recomputeFixture(fixture);
    const drifted = fresh + fresh * 0.06; // just outside the ~5% band
    expect(parityHolds(fresh, drifted)).toBe(false);
  });
});
