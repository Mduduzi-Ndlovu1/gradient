/**
 * Engine parity (WO-P1-A2 acceptance): "detail reproduces the engine verdict
 * shown at save, with identical engine outputs".
 *
 * The reference is not a transcription — it is the server's own module,
 * `apps/api/src/modules/rides/recompute.ts` (WO-P1-C2), imported here by
 * relative path. For every seeded ride the five metrics must be exactly
 * equal (`Object.is`), and the verdict the detail screen shows must deep-equal
 * a verdict built directly from the server's metrics.
 */
import { describe, expect, it } from "vitest";
import { recomputeRide as serverRecompute } from "../../../api/src/modules/rides/recompute.js";
import { MODES, RIDER_KIT_KG, cumulative, routeSegments, verdictFor } from "@gradient/engine";
import { generateSeededRides } from "./seed.js";
import { ENGINE_MODE_KEY, metricsMatchRide, recomputeFromRide } from "./recompute.js";
import { boardForRide, rideVerdict } from "./verdict.js";
import { elevFromRawTrack } from "./types.js";
import type { Ride } from "./types.js";

const rides = generateSeededRides();

describe("client recompute vs the server module", () => {
  it("reproduces all five engine outputs exactly for every seeded ride", () => {
    expect(rides.length).toBeGreaterThan(100);
    let rawMeasured = 0;
    for (const r of rides) {
      const server = serverRecompute({
        mode: r.mode,
        track: r.track,
        elevM: undefined,
        durationS: r.durationS,
        rawTrack: r.rawTrack,
      });
      const client = recomputeFromRide(r);
      expect(client.distanceM, `distance of ${r.id}`).toBe(server.distanceM);
      expect(client.elevGainM, `elev of ${r.id}`).toBe(server.elevGainM);
      expect(client.maxSpeedKmh, `max speed of ${r.id}`).toBe(server.maxSpeedKmh);
      expect(client.avgSpeedKmh, `avg speed of ${r.id}`).toBe(server.avgSpeedKmh);
      expect(client.batteryWhUsed, `Wh of ${r.id}`).toBe(server.batteryWhUsed);
      if (r.rawTrack && r.rawTrack.length >= 2) rawMeasured++;
    }
    expect(rawMeasured).toBe(rides.length); // every seeded ride exercises the 1 Hz speed path
  });

  it("reproduces the save-time verdict exactly (deep equal, all levels)", () => {
    const seen = new Set<string>();
    for (const r of rides) {
      // What the server would have judged at save: its own metrics, the flat
      // profile it scored on, the same board rule, the same engine function.
      const serverMetrics = serverRecompute({
        mode: r.mode,
        track: r.track,
        elevM: undefined,
        durationS: r.durationS,
        rawTrack: r.rawTrack,
      });
      const mode = MODES[ENGINE_MODE_KEY[r.mode]]!;
      const board = boardForRide(r, mode);
      const usableWh = board.capWh * mode.phys.usable;
      const elev = r.track.map(() => 0);
      const cum = cumulative(r.track);
      const segs = routeSegments(r.track, cum, r.track, elev, cum);
      const saveTimeVerdict = verdictFor(
        segs,
        serverMetrics.batteryWhUsed,
        usableWh,
        board.climbLimit,
        board.brakeLimit,
        mode,
      );

      const detail = rideVerdict(r);
      expect(detail.verdict, `verdict of ${r.id}`).toEqual(saveTimeVerdict);
      expect(detail.totalWh).toBe(serverMetrics.batteryWhUsed);
      expect(metricsMatchRide(r, recomputeFromRide(r))).toBe(true);
      seen.add(detail.verdict.level);
    }
    expect(seen.size).toBe(3); // ok, caution and stop all reproduced
  });

  it("agrees with the server on the track-only fallback path (no raw track)", () => {
    const base = rides[0]!;
    const trackOnly: Ride = { ...base, rawTrack: null };
    const input = {
      mode: trackOnly.mode,
      track: trackOnly.track,
      elevM: undefined as number[] | undefined,
      durationS: trackOnly.durationS,
      rawTrack: null,
    };
    expect(recomputeFromRide(trackOnly)).toEqual(serverRecompute(input));
  });

  it("agrees with the server on the stationary fallback (cruise speed)", () => {
    const base = rides[1]!;
    const still: Ride = {
      ...base,
      track: [base.track[0]!, base.track[0]!],
      rawTrack: [
        [base.track[0]![0], base.track[0]![1], 0],
        [base.track[0]![0], base.track[0]![1], 300],
      ],
      durationS: 300,
      distanceM: 0,
      avgSpeedKmh: 0,
      maxSpeedKmh: 0,
      batteryWhUsed: 0,
      elevGainM: 0,
    };
    const input = {
      mode: still.mode,
      track: still.track,
      elevM: undefined as number[] | undefined,
      durationS: still.durationS,
      rawTrack: still.rawTrack,
    };
    const server = serverRecompute(input);
    expect(recomputeFromRide(still)).toEqual(server);
    // the mode's cruise speed is the documented last-resort fallback
    expect(server.avgSpeedKmh).toBe(MODES[ENGINE_MODE_KEY[still.mode]]!.phys.speed);
  });

  it("flags a DEM-scored save as unreproducible instead of pretending", () => {
    // Models the §12.4 future: the server scored the ride with a real profile
    // (track_elev_m), which P1 storage drops. The detail screen must notice.
    const withTerrain = rides.find((r) => elevFromRawTrack(r) !== null)!;
    const elev = elevFromRawTrack(withTerrain)!;
    // Project raw-sample elevation onto track points (same points by seeding
    // construction) — good enough to move the Wh figure materially.
    const profile = withTerrain.track.map(([lat, lon]) => {
      const idx = withTerrain.rawTrack!.findIndex((s) => s[0] === lat && s[1] === lon);
      return idx >= 0 ? (withTerrain.rawTrack![idx]![3] ?? 0) : 0;
    });
    const serverAtSave = serverRecompute({
      mode: withTerrain.mode,
      track: withTerrain.track,
      elevM: profile,
      durationS: withTerrain.durationS,
      rawTrack: withTerrain.rawTrack,
    });
    const demSaved: Ride = { ...withTerrain, ...serverAtSave };
    expect(metricsMatchRide(demSaved, recomputeFromRide(demSaved))).toBe(false);
  });
});
