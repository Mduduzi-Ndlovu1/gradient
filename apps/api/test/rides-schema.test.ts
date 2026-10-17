/**
 * Unit tests for the rides Zod boundary (WO-P1-D1). Every refinement and
 * default the routes rely on is pinned here so a schema edit fails fast.
 */
import { describe, expect, it } from "vitest";
import {
  createRideSchema,
  latLonSchema,
  listRidesQuerySchema,
  patchRideSchema,
  rawSampleSchema,
  rideIdParamSchema,
} from "../src/modules/rides/schema.js";

const base = {
  device_id: "board-1",
  mode: "eskate",
  started_at: "2026-10-01T06:00:00.000Z",
  finished_at: "2026-10-01T06:10:00.000Z",
  track: [
    [-33.9, 18.4],
    [-33.89, 18.41],
  ],
};

describe("createRideSchema", () => {
  it("accepts a minimal ride and defaults board_config to an empty object", () => {
    const parsed = createRideSchema.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.board_config).toEqual({});
  });

  it("rejects a timestamp without a timezone offset", () => {
    const parsed = createRideSchema.safeParse({ ...base, started_at: "2026-10-01T06:00:00" });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown mode and a single-point track", () => {
    expect(createRideSchema.safeParse({ ...base, mode: "hoverboard" }).success).toBe(false);
    expect(createRideSchema.safeParse({ ...base, track: [[-33.9, 18.4]] }).success).toBe(false);
  });

  it("rejects an elevation profile that is not aligned to the track", () => {
    const parsed = createRideSchema.safeParse({ ...base, track_elev_m: [0] });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((i) => i.path.join("."))).toContain("track_elev_m");
    }
  });

  it("accepts an aligned elevation profile and an explicit visibility", () => {
    const parsed = createRideSchema.safeParse({ ...base, track_elev_m: [0, 12], visibility: "public" });
    expect(parsed.success).toBe(true);
  });

  it("rejects reported metrics that are negative", () => {
    expect(createRideSchema.safeParse({ ...base, battery_wh_used: -1 }).success).toBe(false);
  });
});

describe("patchRideSchema", () => {
  it("rejects an empty patch", () => {
    const parsed = patchRideSchema.safeParse({});
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.message).toBe("nothing to update");
  });

  it("accepts a null raw_track as a clear", () => {
    expect(patchRideSchema.safeParse({ raw_track: null }).success).toBe(true);
  });

  it("rejects a track and elevation profile that disagree in length", () => {
    const parsed = patchRideSchema.safeParse({ track: base.track, track_elev_m: [0, 1, 2] });
    expect(parsed.success).toBe(false);
  });

  it("accepts an elevation profile on its own (checked against the stored track later)", () => {
    expect(patchRideSchema.safeParse({ track_elev_m: [0, 1, 2] }).success).toBe(true);
  });
});

describe("list and id params", () => {
  it("defaults the page size to 20 and coerces string limits", () => {
    expect(listRidesQuerySchema.parse({}).limit).toBe(20);
    expect(listRidesQuerySchema.parse({ limit: "5" }).limit).toBe(5);
  });

  it("caps the page size at 100", () => {
    expect(listRidesQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });

  it("requires a UUID ride id", () => {
    expect(rideIdParamSchema.safeParse({ id: "nope" }).success).toBe(false);
    expect(rideIdParamSchema.safeParse({ id: "4f0e9c4a-0000-4000-8000-000000000000" }).success).toBe(true);
  });
});

describe("coordinate and sample bounds", () => {
  it("rejects out-of-range latitude and non-finite longitude", () => {
    expect(latLonSchema.safeParse([91, 0]).success).toBe(false);
    expect(latLonSchema.safeParse([0, Number.NaN]).success).toBe(false);
  });

  it("accepts a 1 Hz sample with optional elevation and rejects a negative timestamp", () => {
    expect(rawSampleSchema.safeParse([-33.9, 18.4, 0, 12]).success).toBe(true);
    expect(rawSampleSchema.safeParse([-33.9, 18.4, -1]).success).toBe(false);
    expect(rawSampleSchema.safeParse([-33.9, 18.4, 0, 9001]).success).toBe(false);
  });
});
