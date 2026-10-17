/**
 * JSON + GPX exports (WO-P1-A2).
 */
import { describe, expect, it } from "vitest";
import { generateSeededRides } from "./seed.js";
import { elevFromRawTrack } from "./types.js";
import {
  RIDE_EXPORT_SCHEMA,
  exportFilename,
  rideToExport,
  rideToGpx,
  rideToJson,
  rideToWire,
} from "./export.js";
import { recomputeFromRide } from "./recompute.js";
import { rideVerdict } from "./verdict.js";
import type { Ride } from "./types.js";

const seeds = generateSeededRides({ count: 8, seed: 1234 });
const withTerrain = seeds.find((r) => elevFromRawTrack(r) !== null)!;
/** A track-only ride: the P1 recorder's shape (no raw track at all). */
const trackOnly: Ride = { ...seeds.find((r) => elevFromRawTrack(r) === null)!, rawTrack: null };

function extrasFor(r: Ride) {
  const metrics = recomputeFromRide(r);
  return { metrics, verdict: rideVerdict(r, metrics) };
}

describe("rideToWire", () => {
  it("emits the api's snake_case shape with [lat, lon] pairs", () => {
    const wire = rideToWire(withTerrain);
    expect(wire.mode).toBe(withTerrain.mode);
    expect(wire.started_at).toBe(withTerrain.startedAt);
    expect(wire.battery_wh_used).toBe(withTerrain.batteryWhUsed);
    expect(Array.isArray(wire.track)).toBe(true);
    for (const pair of wire.track as number[][]) expect(pair.length).toBe(2);
    expect(Array.isArray(wire.raw_track)).toBe(true);
  });

  it("keeps raw_track null as null (track-only rides)", () => {
    expect(rideToWire(trackOnly).raw_track).toBeNull();
  });
});

describe("rideToJson", () => {
  it("round-trips through JSON.parse with the engine block attached", () => {
    const exportedAt = "2026-10-17T12:00:00.000Z";
    const parsed = JSON.parse(rideToJson(withTerrain, extrasFor(withTerrain), exportedAt)) as {
      schema: string;
      exported_at: string;
      ride: Record<string, unknown>;
      engine: { verdict_badge: string; verdict_level: string; recomputed: { batteryWhUsed: number } };
    };
    expect(parsed.schema).toBe(RIDE_EXPORT_SCHEMA);
    expect(parsed.exported_at).toBe(exportedAt);
    expect(parsed.ride.mode).toBe(withTerrain.mode);
    expect(parsed.ride.id).toBe(withTerrain.id);
    expect((parsed.ride.raw_track as unknown[]).length).toBe(withTerrain.rawTrack!.length);
    expect(parsed.engine.verdict_badge.length).toBeGreaterThan(0);
    expect(["ok", "caution", "stop"]).toContain(parsed.engine.verdict_level);
    expect(parsed.engine.recomputed.batteryWhUsed).toBe(withTerrain.batteryWhUsed);
  });
});

describe("rideToGpx", () => {
  it("emits valid GPX 1.1 with one trkpt per 1 Hz sample, ele and time", () => {
    const gpx = rideToGpx(withTerrain);
    expect(gpx.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain("<trkseg>");
    const trkpts = gpx.match(/<trkpt /g) ?? [];
    expect(trkpts.length).toBe(withTerrain.rawTrack!.length);
    const first = withTerrain.rawTrack![0]!;
    expect(gpx).toContain(`<trkpt lat="${first[0]}" lon="${first[1]}"`);
    expect(gpx).toContain("<ele>");
    // first sample's time is the ride start itself
    expect(gpx).toContain(`<time>${withTerrain.startedAt}</time>`);
  });

  it("degrades honestly for track-only rides: no per-point ele or time", () => {
    const gpx = rideToGpx(trackOnly);
    const trkpts = gpx.match(/<trkpt [^>]*>/g) ?? [];
    expect(trkpts.length).toBe(trackOnly.track.length);
    // no ele/time inside any trkpt; the metadata <time> (ride start) stays
    expect(trkpts.some((p) => p.includes("<ele>") || p.includes("<time>"))).toBe(false);
    expect(gpx).not.toContain("<ele>");
    expect((gpx.match(/<time>/g) ?? []).length).toBe(1);
  });

  it("escapes XML metacharacters in user-controlled fields", () => {
    const odd: Ride = {
      ...withTerrain,
      boardConfig: { label: 'Journ-E "Phantom" & Sons <test>' },
      visibility: "private & public",
    };
    const gpx = rideToGpx(odd);
    expect(gpx).toContain("&quot;Phantom&quot;");
    expect(gpx).toContain("&amp; Sons");
    expect(gpx).toContain("&lt;test&gt;");
    expect(gpx).not.toContain("<test>");
    expect(gpx).toContain("private &amp; public");
  });
});

describe("exportFilename", () => {
  it("is filesystem-safe and traceable to the ride", () => {
    const name = exportFilename(withTerrain);
    expect(name).toBe(
      `gradient-${withTerrain.mode}-${withTerrain.startedAt.slice(0, 10)}-${withTerrain.id.slice(0, 8)}`,
    );
    expect(name).toMatch(/^[\w.-]+$/);
  });
});

describe("rideToExport", () => {
  it("labels the flat-profile basis instead of implying a terrain-scored verdict", () => {
    const file = rideToExport(trackOnly, extrasFor(trackOnly), "2026-10-17T12:00:00.000Z");
    expect(file.engine.basis).toContain("flat_profile");
    expect(file.engine.basis).toContain("§12.4");
  });
});
