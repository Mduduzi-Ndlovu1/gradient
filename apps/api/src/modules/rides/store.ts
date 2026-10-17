/**
 * Rides persistence boundary (PLAN.md §8.2, §8.1). The SQL lives here; the
 * routes own validation, ownership, and engine recomputation. `track` is a
 * PostGIS LineString: WKT in/out through ST_GeomFromText / ST_AsText, which is
 * how drizzle escalates to the SQL schema (see 0002_rides.sql).
 */
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import { db } from "../../db.js";
import { rides } from "../../db/schema.js";
import type { Visibility } from "../auth/store.js";
import type { LatLon, RawSample, RideMode } from "./schema.js";

export interface RideRow {
  id: string;
  userId: string;
  deviceId: string;
  mode: RideMode;
  startedAt: Date;
  finishedAt: Date;
  durationS: number;
  distanceM: number;
  elevGainM: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  batteryWhUsed: number;
  boardConfig: Record<string, unknown>;
  track: LatLon[];
  rawTrack: RawSample[] | null;
  visibility: Visibility;
  syncStatus: "local" | "uploaded" | "failed";
  createdAt: Date;
  updatedAt: Date;
}

export interface NewRideRow {
  userId: string;
  deviceId: string;
  mode: RideMode;
  startedAt: Date;
  finishedAt: Date;
  durationS: number;
  distanceM: number;
  elevGainM: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  batteryWhUsed: number;
  boardConfig: Record<string, unknown>;
  track: LatLon[];
  rawTrack: RawSample[] | null;
  visibility: Visibility;
}

/** Keyset cursor: (started_at, id) strictly older than this pair. */
export interface RideCursor {
  startedAt: Date;
  id: string;
}

export interface RidePatch {
  deviceId?: string;
  mode?: RideMode;
  startedAt?: Date;
  finishedAt?: Date;
  durationS?: number;
  distanceM?: number;
  elevGainM?: number;
  maxSpeedKmh?: number;
  avgSpeedKmh?: number;
  batteryWhUsed?: number;
  boardConfig?: Record<string, unknown>;
  track?: LatLon[];
  rawTrack?: RawSample[] | null;
  visibility?: Visibility;
}

export interface RideStore {
  create(input: NewRideRow): Promise<RideRow>;
  findById(id: string): Promise<RideRow | null>;
  listByUser(userId: string, opts: { limit: number; before?: RideCursor }): Promise<RideRow[]>;
  update(id: string, patch: RidePatch): Promise<RideRow | null>;
  delete(id: string): Promise<boolean>;
}

/** `[lat, lon]` → WKT LineString. 7 decimals is ~1 cm at the equator. */
export function toWktLineString(points: LatLon[]): string {
  const coords = points.map(([lat, lon]) => `${lon.toFixed(7)} ${lat.toFixed(7)}`);
  return `LINESTRING(${coords.join(",")})`;
}

/** WKT LineString (PostGIS output order is `lon lat`) → `[lat, lon]`. */
export function parseWktLineString(wkt: string): LatLon[] {
  const open = wkt.indexOf("(");
  const close = wkt.lastIndexOf(")");
  if (open < 0 || close <= open) throw new Error(`Unparseable LINESTRING: ${wkt.slice(0, 60)}`);
  return wkt
    .slice(open + 1, close)
    .split(",")
    .map((pair) => {
      const parts = pair.trim().split(/\s+/);
      const lon = Number(parts[0]);
      const lat = Number(parts[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        throw new Error(`Unparseable LINESTRING coordinate: ${pair}`);
      }
      return [lat, lon] as LatLon;
    });
}

const rideColumns = {
  id: rides.id,
  userId: rides.userId,
  deviceId: rides.deviceId,
  mode: rides.mode,
  startedAt: rides.startedAt,
  finishedAt: rides.finishedAt,
  durationS: rides.durationS,
  distanceM: rides.distanceM,
  elevGainM: rides.elevGainM,
  maxSpeedKmh: rides.maxSpeedKmh,
  avgSpeedKmh: rides.avgSpeedKmh,
  batteryWhUsed: rides.batteryWhUsed,
  boardConfig: rides.boardConfig,
  rawTrack: rides.rawTrack,
  visibility: rides.visibility,
  syncStatus: rides.syncStatus,
  createdAt: rides.createdAt,
  updatedAt: rides.updatedAt,
  trackWkt: sql<string>`ST_AsText(${rides.track})`,
} as const;

/** Selected shape: every column, with `track` projected through ST_AsText. */
type RideSelectRow = Omit<typeof rides.$inferSelect, "track"> & { trackWkt: string };

function toRideRow(r: RideSelectRow): RideRow {
  return {
    id: r.id,
    userId: r.userId,
    deviceId: r.deviceId,
    mode: r.mode,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    durationS: r.durationS,
    distanceM: r.distanceM,
    elevGainM: r.elevGainM,
    maxSpeedKmh: r.maxSpeedKmh,
    avgSpeedKmh: r.avgSpeedKmh,
    batteryWhUsed: r.batteryWhUsed,
    boardConfig: (r.boardConfig ?? {}) as Record<string, unknown>,
    track: parseWktLineString(r.trackWkt),
    rawTrack: (r.rawTrack ?? null) as RawSample[] | null,
    visibility: r.visibility,
    syncStatus: r.syncStatus,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class PgRideStore implements RideStore {
  async create(input: NewRideRow): Promise<RideRow> {
    const [inserted] = await db
      .insert(rides)
      .values({
        userId: input.userId,
        deviceId: input.deviceId,
        mode: input.mode,
        startedAt: input.startedAt,
        finishedAt: input.finishedAt,
        durationS: input.durationS,
        distanceM: input.distanceM,
        elevGainM: input.elevGainM,
        maxSpeedKmh: input.maxSpeedKmh,
        avgSpeedKmh: input.avgSpeedKmh,
        batteryWhUsed: input.batteryWhUsed,
        boardConfig: input.boardConfig,
        track: sql`ST_GeomFromText(${toWktLineString(input.track)}, 4326)`,
        rawTrack: input.rawTrack,
        visibility: input.visibility,
        syncStatus: "uploaded",
      })
      .returning({ id: rides.id });
    if (!inserted) throw new Error("insert rides returned nothing");
    const row = await this.findById(inserted.id);
    if (!row) throw new Error("insert rides row vanished");
    return row;
  }

  async findById(id: string): Promise<RideRow | null> {
    const [row] = await db.select(rideColumns).from(rides).where(eq(rides.id, id)).limit(1);
    return row ? toRideRow(row) : null;
  }

  async listByUser(userId: string, opts: { limit: number; before?: RideCursor }): Promise<RideRow[]> {
    const before = opts.before;
    const where = before
      ? and(
          eq(rides.userId, userId),
          or(
            lt(rides.startedAt, before.startedAt),
            and(eq(rides.startedAt, before.startedAt), lt(rides.id, before.id)),
          ),
        )
      : eq(rides.userId, userId);
    const rows = await db
      .select(rideColumns)
      .from(rides)
      .where(where)
      .orderBy(desc(rides.startedAt), desc(rides.id))
      .limit(opts.limit);
    return rows.map((r) => toRideRow(r));
  }

  async update(id: string, patch: RidePatch): Promise<RideRow | null> {
    // Explicit spreads keep drizzle's set-source types honest (a Record<string,
    // unknown> would erase them, and `track` must go through PostGIS).
    const set = {
      updatedAt: new Date(),
      ...(patch.deviceId !== undefined && { deviceId: patch.deviceId }),
      ...(patch.mode !== undefined && { mode: patch.mode }),
      ...(patch.startedAt !== undefined && { startedAt: patch.startedAt }),
      ...(patch.finishedAt !== undefined && { finishedAt: patch.finishedAt }),
      ...(patch.durationS !== undefined && { durationS: patch.durationS }),
      ...(patch.distanceM !== undefined && { distanceM: patch.distanceM }),
      ...(patch.elevGainM !== undefined && { elevGainM: patch.elevGainM }),
      ...(patch.maxSpeedKmh !== undefined && { maxSpeedKmh: patch.maxSpeedKmh }),
      ...(patch.avgSpeedKmh !== undefined && { avgSpeedKmh: patch.avgSpeedKmh }),
      ...(patch.batteryWhUsed !== undefined && { batteryWhUsed: patch.batteryWhUsed }),
      ...(patch.boardConfig !== undefined && { boardConfig: patch.boardConfig }),
      ...(patch.rawTrack !== undefined && { rawTrack: patch.rawTrack }),
      ...(patch.visibility !== undefined && { visibility: patch.visibility }),
      ...(patch.track !== undefined && {
        track: sql`ST_GeomFromText(${toWktLineString(patch.track)}, 4326)`,
      }),
    };
    await db.update(rides).set(set).where(eq(rides.id, id));
    return this.findById(id);
  }

  async delete(id: string): Promise<boolean> {
    const removed = await db.delete(rides).where(eq(rides.id, id)).returning({ id: rides.id });
    return removed.length > 0;
  }
}
