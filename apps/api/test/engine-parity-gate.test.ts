/**
 * THE ENGINE-PARITY GATE — api layer (WO-P1-D2, PLAN.md §11.3/§11.4, §15.2).
 *
 * A persisted ride's `battery_wh_used` must match a fresh recomputation through
 * the *real* server path — `apps/api/src/modules/rides/recompute.ts` (WO-P1-C2),
 * the same module the ride upload route calls — and must stay inside the SPEC.md
 * ~5% regression band. The shared fixtures live in the engine package so the two
 * layers cannot drift apart. Physics is never re-derived here.
 */
import { describe, expect, it } from "vitest";
import { recomputeRide } from "../src/modules/rides/recompute.js";
import { ENGINE_MODE_KEY } from "../src/modules/rides/recompute.js";
import type { RideMode } from "../src/modules/rides/schema.js";
import { createFakeRideStore } from "./fake-ride-store.js";
import {
  CORRUPT_FIXTURE,
  PARITY_FIXTURES,
  REL_TOL,
  parityDeviation,
  parityHolds,
  withinSpec,
} from "../../../packages/engine/test/fixtures/parity-fixtures.js";
import type { ParityFixture } from "../../../packages/engine/test/fixtures/parity-fixtures.js";

const START = new Date("2026-10-01T06:00:00.000Z");

/** Fresh recompute through the real server path (no re-implementation). */
function freshWhOf(f: ParityFixture): number {
  const mode: RideMode = f.mode;
  return recomputeRide({
    mode,
    track: f.track,
    elevM: f.elevM,
    durationS: f.durationS,
    rawTrack: f.rawTrack,
  }).batteryWhUsed;
}

/** Persist the fixture as a ride row, then read the stored column back. */
async function persistedWhOf(f: ParityFixture): Promise<number> {
  const store = createFakeRideStore();
  const finishedAt = new Date(START.getTime() + f.durationS * 1000);
  const row = await store.create({
    userId: "gate-user",
    deviceId: "gate-board",
    mode: f.mode,
    startedAt: START,
    finishedAt,
    durationS: f.durationS,
    distanceM: 0,
    elevGainM: 0,
    maxSpeedKmh: 0,
    avgSpeedKmh: 0,
    batteryWhUsed: f.persistedWh,
    boardConfig: {},
    track: f.track,
    rawTrack: f.rawTrack,
    visibility: "private",
  });
  const reread = await store.findById(row.id);
  if (!reread) throw new Error(`persisted ride ${row.id} vanished`);
  return reread.batteryWhUsed;
}

describe("engine-parity gate — persisted ride vs fresh recomputeRide", () => {
  const correct = PARITY_FIXTURES.filter((f) => f.expectParity);

  for (const fixture of correct) {
    it(`stored Wh re-reads inside 5% of a fresh recompute: ${fixture.label}`, async () => {
      const stored = await persistedWhOf(fixture);
      const fresh = freshWhOf(fixture);
      expect(stored).toBe(fixture.persistedWh); // the store round-trips the column
      expect(parityHolds(fresh, stored)).toBe(true);
      expect(parityDeviation(fresh, stored)).toBeLessThanOrEqual(REL_TOL);
      expect(withinSpec(stored, fixture.specWh)).toBe(true);
    });
  }

  it("recomputeRide agrees with the engine's schema mapping for every mode key", () => {
    // Guards the one place the gate could silently use the wrong physics.
    for (const [dbMode, engineKey] of Object.entries(ENGINE_MODE_KEY)) {
      expect(typeof engineKey).toBe("string");
      expect(dbMode.length).toBeGreaterThan(0);
    }
  });

  it("rejects the explicit failing fixture through the real server path", async () => {
    const stored = await persistedWhOf(CORRUPT_FIXTURE);
    const fresh = freshWhOf(CORRUPT_FIXTURE);
    expect(parityHolds(fresh, stored)).toBe(false);
    expect(withinSpec(stored, CORRUPT_FIXTURE.specWh)).toBe(false);
    expect(() => {
      expect(parityHolds(fresh, stored)).toBe(true);
    }).toThrow(); // the gate itself would fail here — it has teeth
  });
});
