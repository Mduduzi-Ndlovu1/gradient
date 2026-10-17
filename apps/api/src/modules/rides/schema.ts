/**
 * Zod boundary for the rides API (PLAN.md §9.3). Field names are snake_case at
 * the wire; the store speaks camelCase. Anything the client can assert about
 * engine outputs is optional — the server always recomputes and fills it in
 * (§11.4), and rejects only when a *reported* value disagrees beyond tolerance.
 */
import { z } from "zod";
import type { Visibility } from "../auth/store.js";

export const RIDE_MODES = ["eskate", "ebike", "escooter", "euc", "push", "pedal", "kick"] as const;
export type RideMode = (typeof RIDE_MODES)[number];

export const VISIBILITIES = ["public", "followers", "private"] as const;
export type RideVisibility = Visibility;

/** [lat, lon] — [latitude, longitude] like the engine (SPEC.md). */
export const latLonSchema = z.tuple([
  z.number().finite().min(-90).max(90),
  z.number().finite().min(-180).max(180),
]);
export type LatLon = [number, number];

/** 1 Hz fidelity sample: [lat, lon, tSeconds, ...optionalElevM]. */
export const rawSampleSchema = z
  .tuple([
    z.number().finite().min(-90).max(90),
    z.number().finite().min(-180).max(180),
    z.number().finite().min(0),
  ])
  .rest(z.number().finite().min(-500).max(9000));
export type RawSample = [number, number, number, ...number[]];

const isoTimestamp = z.string().datetime({ offset: true });
const nonNegative = z.number().finite().nonnegative();
const elevationProfile = z.array(z.number().finite().min(-500).max(9000)).max(200_000);

/** Optional client-reported engine outputs (validated, never trusted). */
const reportedMetrics = {
  distance_m: nonNegative.optional(),
  elev_gain_m: nonNegative.optional(),
  max_speed_kmh: nonNegative.optional(),
  avg_speed_kmh: nonNegative.optional(),
  battery_wh_used: nonNegative.optional(),
};

function requireOrderedWindow(
  v: { started_at: string; finished_at: string },
  ctx: z.RefinementCtx,
): void {
  const start = Date.parse(v.started_at);
  const finish = Date.parse(v.finished_at);
  if (!(finish > start)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["finished_at"], message: "must be after started_at" });
  }
}

export const createRideSchema = z
  .object({
    device_id: z.string().min(1).max(128),
    mode: z.enum(RIDE_MODES),
    started_at: isoTimestamp,
    finished_at: isoTimestamp,
    board_config: z.record(z.unknown()).default({}),
    track: z.array(latLonSchema).min(2).max(200_000),
    raw_track: z.array(rawSampleSchema).max(200_000).optional(),
    /** DEM elevation per track point (§12.4), aligned to `track`. */
    track_elev_m: elevationProfile.optional(),
    ...reportedMetrics,
    visibility: z.enum(VISIBILITIES).optional(),
  })
  .superRefine((v, ctx) => {
    requireOrderedWindow(v, ctx);
    if (v.track_elev_m && v.track_elev_m.length !== v.track.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["track_elev_m"],
        message: `must have ${v.track.length} entries, one per track point`,
      });
    }
  });
export type CreateRideBody = z.infer<typeof createRideSchema>;

export const patchRideSchema = z
  .object({
    device_id: z.string().min(1).max(128).optional(),
    mode: z.enum(RIDE_MODES).optional(),
    started_at: isoTimestamp.optional(),
    finished_at: isoTimestamp.optional(),
    board_config: z.record(z.unknown()).optional(),
    track: z.array(latLonSchema).min(2).max(200_000).optional(),
    raw_track: z.array(rawSampleSchema).max(200_000).nullish(),
    track_elev_m: elevationProfile.optional(),
    ...reportedMetrics,
    visibility: z.enum(VISIBILITIES).optional(),
  })
  .superRefine((v, ctx) => {
    if (Object.keys(v).length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: "nothing to update" });
    }
    if (v.track && v.track_elev_m && v.track_elev_m.length !== v.track.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["track_elev_m"],
        message: `must have ${v.track.length} entries, one per track point`,
      });
    }
  });
export type PatchRideBody = z.infer<typeof patchRideSchema>;

export const listRidesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(400).optional(),
});

export const rideIdParamSchema = z.object({ id: z.string().uuid() });
