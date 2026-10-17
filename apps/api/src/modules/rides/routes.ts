/**
 * Rides HTTP layer (PLAN.md §9.3, §14.3). Every route runs the shared session
 * guard, validates at the Zod boundary, names its ownership check, and — on any
 * write that can move the path or its metrics — recomputes engine outputs
 * server-side (§11.4) before storing. Client-reported metrics are advisory:
 * they are checked against the engine and rejected on disagreement, never
 * stored unchecked.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { envelope, zodFields } from "../../http/errors.js";
import { SessionError, requireUserId } from "../../http/session.js";
import type { AuthStore } from "../auth/store.js";
import { recomputeRide } from "./recompute.js";
import type { RideMetrics } from "./recompute.js";
import {
  createRideSchema,
  listRidesQuerySchema,
  patchRideSchema,
  rideIdParamSchema,
} from "./schema.js";
import type { LatLon, RawSample } from "./schema.js";
import type { RideCursor, RidePatch, RideRow, RideStore } from "./store.js";

/** Default engine tolerance: the SPEC oracle's own 5% band (PLAN.md §11.3). */
export const DEFAULT_ENGINE_TOLERANCE = 0.05;

const METRIC_KEYS = [
  "distance_m",
  "elev_gain_m",
  "max_speed_kmh",
  "avg_speed_kmh",
  "battery_wh_used",
] as const;
type MetricKey = (typeof METRIC_KEYS)[number];

const METRIC_FIELD: Record<MetricKey, keyof RideMetrics> = {
  distance_m: "distanceM",
  elev_gain_m: "elevGainM",
  max_speed_kmh: "maxSpeedKmh",
  avg_speed_kmh: "avgSpeedKmh",
  battery_wh_used: "batteryWhUsed",
};

/** Absolute floors so a near-zero metric can never divide by ~0 and pass. */
const METRIC_FLOOR: Record<MetricKey, number> = {
  distance_m: 1,
  elev_gain_m: 1,
  max_speed_kmh: 1,
  avg_speed_kmh: 1,
  battery_wh_used: 0.01,
};

/** Who is looking: owners get everything; others get §14.3 scrubbing. */
interface ViewScope {
  hideEnds: boolean;
  hideRawTrack: boolean;
}

const OWNER_VIEW: ViewScope = { hideEnds: false, hideRawTrack: false };

export interface RideRouteOptions {
  store: RideStore;
  authStore: AuthStore;
  jwtSecret: string;
  /** Relative mismatch tolerance for client-reported metrics. */
  engineTolerance?: number;
}

interface RideView {
  id: string;
  user_id: string;
  device_id: string;
  mode: string;
  started_at: string;
  finished_at: string;
  duration_s: number;
  distance_m: number;
  elev_gain_m: number;
  max_speed_kmh: number;
  avg_speed_kmh: number;
  battery_wh_used: number;
  board_config: Record<string, unknown>;
  track: LatLon[];
  raw_track: RawSample[] | null;
  visibility: string;
  sync_status: string;
  created_at: string;
  updated_at: string;
}

/** Start/end stripping (§14.3): a 1–3 point track degrades to an empty polyline. */
function stripEnds(track: LatLon[]): LatLon[] {
  return track.length > 3 ? track.slice(1, -1) : [];
}

function serialiseRide(row: RideRow, scope: ViewScope): RideView {
  return {
    id: row.id,
    user_id: row.userId,
    device_id: row.deviceId,
    mode: row.mode,
    started_at: row.startedAt.toISOString(),
    finished_at: row.finishedAt.toISOString(),
    duration_s: row.durationS,
    distance_m: row.distanceM,
    elev_gain_m: row.elevGainM,
    max_speed_kmh: row.maxSpeedKmh,
    avg_speed_kmh: row.avgSpeedKmh,
    battery_wh_used: row.batteryWhUsed,
    board_config: row.boardConfig,
    track: scope.hideEnds ? stripEnds(row.track) : row.track,
    raw_track: scope.hideRawTrack ? null : row.rawTrack,
    visibility: row.visibility,
    sync_status: row.syncStatus,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function encodeCursor(row: RideRow): string {
  const payload = JSON.stringify({ s: row.startedAt.toISOString(), i: row.id });
  return Buffer.from(payload, "utf8").toString("base64url");
}

function decodeCursor(raw: string): RideCursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { s, i } = parsed as { s?: unknown; i?: unknown };
    if (typeof s !== "string" || typeof i !== "string" || !i) return null;
    const startedAt = new Date(s);
    if (Number.isNaN(startedAt.getTime())) return null;
    return { startedAt, id: i };
  } catch {
    return null;
  }
}

/** Reported-vs-engine comparison; returns §9.1 fields, or null when within tolerance. */
function engineMismatch(
  reported: Partial<Record<MetricKey, number | undefined>>,
  metrics: RideMetrics,
  tolerance: number,
): Record<string, string[]> | null {
  const fields: Record<string, string[]> = {};
  for (const key of METRIC_KEYS) {
    const value = reported[key];
    if (value === undefined) continue;
    const computed = metrics[METRIC_FIELD[key]];
    const scale = Math.max(Math.abs(computed), METRIC_FLOOR[key]);
    if (Math.abs(value - computed) / scale > tolerance) {
      fields[key] = [`engine computed ${computed.toFixed(3)}, client reported ${value.toFixed(3)}`];
    }
  }
  return Object.keys(fields).length > 0 ? fields : null;
}

function reportedMetrics(body: Partial<Record<MetricKey, number | undefined>>): Partial<
  Record<MetricKey, number | undefined>
> {
  const out: Partial<Record<MetricKey, number | undefined>> = {};
  for (const key of METRIC_KEYS) {
    const value = body[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Guard + 401 reply. Returns null when the response has already been sent. */
async function sessionUserId(
  req: FastifyRequest,
  reply: FastifyReply,
  jwtSecret: string,
): Promise<string | null> {
  try {
    return await requireUserId(req, jwtSecret);
  } catch (err) {
    if (err instanceof SessionError) {
      await reply.code(err.status).send(envelope(err.code, err.message));
      return null;
    }
    throw err;
  }
}

interface RideFailure {
  status: number;
  code: string;
  message: string;
}

/**
 * Ownership/visibility gate (§14.3). Reads of a non-public ride answer 404 so
 * existence never leaks; writes by a non-owner answer 403.
 */
async function loadRide(
  store: RideStore,
  id: string,
  userId: string,
  action: "read" | "write",
): Promise<{ ride: RideRow } | { fail: RideFailure }> {
  const notFound: RideFailure = { status: 404, code: "RIDE_NOT_FOUND", message: "No such ride." };
  const ride = await store.findById(id);
  if (!ride) return { fail: notFound };
  if (ride.userId === userId) return { ride };
  if (action === "write") {
    return { fail: { status: 403, code: "FORBIDDEN", message: "That ride belongs to someone else." } };
  }
  if (ride.visibility === "public") return { ride };
  return { fail: notFound };
}

export async function ridesRoutes(app: FastifyInstance, opts: RideRouteOptions): Promise<void> {
  const tolerance = opts.engineTolerance ?? DEFAULT_ENGINE_TOLERANCE;
  const uploadLimit = { max: 60, timeWindow: "1 minute" };

  app.post("/v1/rides", { config: { rateLimit: uploadLimit } }, async (req, reply) => {
    const userId = await sessionUserId(req, reply, opts.jwtSecret);
    if (!userId) return reply;

    const parsed = createRideSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
    }
    const body = parsed.data;
    const startedAt = new Date(body.started_at);
    const finishedAt = new Date(body.finished_at);
    const durationS = Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000);
    const metrics = recomputeRide({
      mode: body.mode,
      track: body.track,
      elevM: body.track_elev_m,
      durationS,
      rawTrack: body.raw_track ?? null,
    });

    const mismatch = engineMismatch(reportedMetrics(body), metrics, tolerance);
    if (mismatch) {
      return reply
        .code(422)
        .send(
          envelope(
            "ENGINE_MISMATCH",
            "Server-side engine recomputation disagreed with the uploaded summary.",
            mismatch,
          ),
        );
    }

    const user = await opts.authStore.findUserById(userId);
    const ride = await opts.store.create({
      userId,
      deviceId: body.device_id,
      mode: body.mode,
      startedAt,
      finishedAt,
      durationS,
      distanceM: metrics.distanceM,
      elevGainM: metrics.elevGainM,
      maxSpeedKmh: metrics.maxSpeedKmh,
      avgSpeedKmh: metrics.avgSpeedKmh,
      batteryWhUsed: metrics.batteryWhUsed,
      boardConfig: body.board_config,
      track: body.track,
      rawTrack: body.raw_track ?? null,
      visibility: body.visibility ?? user?.privacyDefault ?? "private",
    });
    return reply.code(201).send({ ride: serialiseRide(ride, OWNER_VIEW) });
  });

  app.get("/v1/rides", async (req, reply) => {
    const userId = await sessionUserId(req, reply, opts.jwtSecret);
    if (!userId) return reply;

    const parsed = listRidesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
    }
    const { limit, cursor } = parsed.data;
    let before: RideCursor | undefined;
    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (!decoded) {
        return reply.code(400).send(envelope("INVALID_CURSOR", "That page cursor is not valid."));
      }
      before = decoded;
    }

    // One extra row distinguishes "last page" from "exactly `limit` items".
    const rows = await opts.store.listByUser(
      userId,
      before ? { limit: limit + 1, before } : { limit: limit + 1 },
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return reply.send({
      items: page.map((row) => serialiseRide(row, OWNER_VIEW)),
      next_cursor: rows.length > limit && last ? encodeCursor(last) : null,
    });
  });

  app.get("/v1/rides/:id", async (req, reply) => {
    const userId = await sessionUserId(req, reply, opts.jwtSecret);
    if (!userId) return reply;

    const params = rideIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return reply.code(404).send(envelope("RIDE_NOT_FOUND", "No such ride."));
    }
    const found = await loadRide(opts.store, params.data.id, userId, "read");
    if ("fail" in found) {
      return reply.code(found.fail.status).send(envelope(found.fail.code, found.fail.message));
    }
    if (found.ride.userId === userId) {
      return reply.send({ ride: serialiseRide(found.ride, OWNER_VIEW) });
    }
    const owner = await opts.authStore.findUserById(found.ride.userId);
    const hideEnds = owner?.hideStartEnd ?? true;
    return reply.send({ ride: serialiseRide(found.ride, { hideEnds, hideRawTrack: true }) });
  });

  app.patch("/v1/rides/:id", async (req, reply) => {
    const userId = await sessionUserId(req, reply, opts.jwtSecret);
    if (!userId) return reply;

    const params = rideIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return reply.code(404).send(envelope("RIDE_NOT_FOUND", "No such ride."));
    }
    const parsed = patchRideSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
    }
    const found = await loadRide(opts.store, params.data.id, userId, "write");
    if ("fail" in found) {
      return reply.code(found.fail.status).send(envelope(found.fail.code, found.fail.message));
    }
    const ride = found.ride;
    const body = parsed.data;

    const patch: RidePatch = {};
    if (body.device_id !== undefined) patch.deviceId = body.device_id;
    if (body.visibility !== undefined) patch.visibility = body.visibility;
    if (body.board_config !== undefined) patch.boardConfig = body.board_config;

    // A write only re-runs the engine when it can move the path or its metrics.
    const pathTouched =
      body.track !== undefined ||
      body.raw_track !== undefined ||
      body.track_elev_m !== undefined ||
      body.mode !== undefined ||
      body.started_at !== undefined ||
      body.finished_at !== undefined;

    if (pathTouched) {
      const startedAt = body.started_at !== undefined ? new Date(body.started_at) : ride.startedAt;
      const finishedAt =
        body.finished_at !== undefined ? new Date(body.finished_at) : ride.finishedAt;
      if (!(finishedAt.getTime() > startedAt.getTime())) {
        return reply.code(400).send(
          envelope("INVALID_BODY", "Check the fields and try again.", {
            finished_at: ["must be after started_at"],
          }),
        );
      }
      const nextMode = body.mode ?? ride.mode;
      const nextTrack = body.track ?? ride.track;
      const nextRawTrack = body.raw_track !== undefined ? (body.raw_track ?? null) : ride.rawTrack;
      const durationS = Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000);
      const metrics = recomputeRide({
        mode: nextMode,
        track: nextTrack,
        elevM: body.track_elev_m,
        durationS,
        rawTrack: nextRawTrack,
      });
      const mismatch = engineMismatch(reportedMetrics(body), metrics, tolerance);
      if (mismatch) {
        return reply
          .code(422)
          .send(
            envelope(
              "ENGINE_MISMATCH",
              "Server-side engine recomputation disagreed with the uploaded summary.",
              mismatch,
            ),
          );
      }
      patch.mode = nextMode;
      patch.startedAt = startedAt;
      patch.finishedAt = finishedAt;
      patch.durationS = durationS;
      patch.track = nextTrack;
      patch.rawTrack = nextRawTrack;
      patch.distanceM = metrics.distanceM;
      patch.elevGainM = metrics.elevGainM;
      patch.maxSpeedKmh = metrics.maxSpeedKmh;
      patch.avgSpeedKmh = metrics.avgSpeedKmh;
      patch.batteryWhUsed = metrics.batteryWhUsed;
    }

    const updated = await opts.store.update(params.data.id, patch);
    if (!updated) return reply.code(404).send(envelope("RIDE_NOT_FOUND", "No such ride."));
    return reply.send({ ride: serialiseRide(updated, OWNER_VIEW) });
  });

  app.delete("/v1/rides/:id", async (req, reply) => {
    const userId = await sessionUserId(req, reply, opts.jwtSecret);
    if (!userId) return reply;

    const params = rideIdParamSchema.safeParse(req.params);
    if (!params.success) {
      return reply.code(404).send(envelope("RIDE_NOT_FOUND", "No such ride."));
    }
    const found = await loadRide(opts.store, params.data.id, userId, "write");
    if ("fail" in found) {
      return reply.code(found.fail.status).send(envelope(found.fail.code, found.fail.message));
    }
    const removed = await opts.store.delete(params.data.id);
    if (!removed) return reply.code(404).send(envelope("RIDE_NOT_FOUND", "No such ride."));
    return reply.code(204).send();
  });
}
