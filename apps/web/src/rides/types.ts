/**
 * Ride DTO for the web client (WO-P1-A2, history + detail screens).
 *
 * The wire shape is the api's serialised ride view (snake_case, PLAN.md §9.3,
 * apps/api/src/modules/rides/routes.ts `serialiseRide`). The client speaks
 * camelCase internally, so every ride crossing the network boundary goes
 * through `parseRideWire`, which validates shape and fails loudly rather than
 * rendering half-undefined stats.
 *
 * Elevation, honestly: the P1 store persists only the `elev_gain_m` scalar —
 * `track_elev_m` is accepted at POST time but not stored or returned. The only
 * elevation that round-trips today is the optional 4th slot of a `raw_track`
 * sample ([lat, lon, tSeconds, elevM], allowed by the api schema). `Ride` keeps
 * that slot; the detail screen charts it and says plainly when a ride has none.
 */
import { haversine } from "@gradient/engine";
import type { LatLon } from "@gradient/engine";
import { RIDE_MODES } from "../record/save.js";
import type { RideMode } from "../record/save.js";

/** 1 Hz fidelity sample: [lat, lon, tSeconds, ...optionalElevM]. */
export type RawSample = [number, number, number, ...number[]];

export interface Ride {
  id: string;
  userId: string;
  deviceId: string;
  mode: RideMode;
  /** ISO 8601, as the api sends it. */
  startedAt: string;
  finishedAt: string;
  durationS: number;
  distanceM: number;
  elevGainM: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  batteryWhUsed: number;
  boardConfig: Record<string, unknown>;
  track: LatLon[];
  rawTrack: RawSample[] | null;
  visibility: string;
  syncStatus: string;
  createdAt: string;
  updatedAt: string;
}

/** Wire-level `GET /v1/rides` page. */
export interface RidesPageWire {
  items: unknown[];
  next_cursor: string | null;
}

export class RideParseError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(`Ride parse failed at ${field}: ${message}`);
    this.name = "RideParseError";
    this.field = field;
  }
}

const RIDE_MODE_SET: ReadonlySet<string> = new Set<string>(RIDE_MODES);

function needString(v: unknown, field: string): string {
  if (typeof v !== "string" || v.length === 0) throw new RideParseError(field, "expected a string");
  return v;
}

function needFinite(v: unknown, field: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new RideParseError(field, "expected a finite number");
  }
  return v;
}

function needNonNegative(v: unknown, field: string): number {
  const n = needFinite(v, field);
  if (n < 0) throw new RideParseError(field, "expected a non-negative number");
  return n;
}

function needLatLon(v: unknown, field: string): LatLon {
  if (!Array.isArray(v) || v.length !== 2) throw new RideParseError(field, "expected [lat, lon]");
  const lat = needFinite(v[0], `${field}[0]`);
  const lon = needFinite(v[1], `${field}[1]`);
  if (lat < -90 || lat > 90) throw new RideParseError(`${field}[0]`, "latitude out of range");
  if (lon < -180 || lon > 180) throw new RideParseError(`${field}[1]`, "longitude out of range");
  return [lat, lon];
}

function needRawSample(v: unknown, field: string): RawSample {
  if (!Array.isArray(v) || v.length < 3) {
    throw new RideParseError(field, "expected [lat, lon, tSeconds, ...elev]");
  }
  const lat = needFinite(v[0], `${field}[0]`);
  const lon = needFinite(v[1], `${field}[1]`);
  const t = needFinite(v[2], `${field}[2]`);
  if (lat < -90 || lat > 90) throw new RideParseError(`${field}[0]`, "latitude out of range");
  if (lon < -180 || lon > 180) throw new RideParseError(`${field}[1]`, "longitude out of range");
  if (t < 0) throw new RideParseError(`${field}[2]`, "negative sample time");
  const extra: number[] = [];
  for (let i = 3; i < v.length; i++) extra.push(needFinite(v[i], `${field}[${i}]`));
  return [lat, lon, t, ...extra] as RawSample;
}

/** Validate one wire ride into the client DTO. Throws `RideParseError`. */
export function parseRideWire(json: unknown): Ride {
  if (typeof json !== "object" || json === null) {
    throw new RideParseError("ride", "expected an object");
  }
  const w = json as Record<string, unknown>;
  const mode = needString(w.mode, "mode");
  if (!RIDE_MODE_SET.has(mode)) throw new RideParseError("mode", `unknown ride mode ${mode}`);

  if (!Array.isArray(w.track) || w.track.length < 2) {
    throw new RideParseError("track", "expected at least two points");
  }
  const track = w.track.map((p, i) => needLatLon(p, `track[${i}]`));

  let rawTrack: RawSample[] | null = null;
  if (w.raw_track !== null && w.raw_track !== undefined) {
    if (!Array.isArray(w.raw_track)) throw new RideParseError("raw_track", "expected an array");
    rawTrack = w.raw_track.map((s, i) => needRawSample(s, `raw_track[${i}]`));
  }

  const boardConfig =
    typeof w.board_config === "object" && w.board_config !== null
      ? (w.board_config as Record<string, unknown>)
      : {};

  return {
    id: needString(w.id, "id"),
    userId: needString(w.user_id, "user_id"),
    deviceId: needString(w.device_id, "device_id"),
    mode: mode as RideMode,
    startedAt: needString(w.started_at, "started_at"),
    finishedAt: needString(w.finished_at, "finished_at"),
    durationS: needNonNegative(w.duration_s, "duration_s"),
    distanceM: needNonNegative(w.distance_m, "distance_m"),
    elevGainM: needNonNegative(w.elev_gain_m, "elev_gain_m"),
    maxSpeedKmh: needNonNegative(w.max_speed_kmh, "max_speed_kmh"),
    avgSpeedKmh: needNonNegative(w.avg_speed_kmh, "avg_speed_kmh"),
    batteryWhUsed: needNonNegative(w.battery_wh_used, "battery_wh_used"),
    boardConfig,
    track,
    rawTrack,
    visibility: needString(w.visibility, "visibility"),
    syncStatus: needString(w.sync_status, "sync_status"),
    createdAt: needString(w.created_at, "created_at"),
    updatedAt: needString(w.updated_at, "updated_at"),
  };
}

/**
 * Terrain carried by a ride, if any: per-raw-sample elevation in metres.
 * P1 rides recorded by the current record screen have none (3-tuple samples);
 * the slot exists so a §12.4 DEM-aware recorder round-trips through today's
 * api untouched (the schema allows it, the store keeps raw JSON verbatim).
 */
export function elevFromRawTrack(ride: Ride): number[] | null {
  const raw = ride.rawTrack;
  if (!raw || raw.length === 0) return null;
  const out: number[] = [];
  for (const s of raw) {
    const e = s[3];
    if (typeof e !== "number" || !Number.isFinite(e)) return null;
    out.push(e);
  }
  return out.length === raw.length ? out : null;
}

/** Observed ascent in a recorded terrain series (sum of positive rises). */
export function terrainClimbM(elev: number[]): number {
  let gain = 0;
  for (let i = 1; i < elev.length; i++) {
    const rise = elev[i]! - elev[i - 1]!;
    if (rise > 0) gain += rise;
  }
  return gain;
}

/** Per-sample measured speed in km/h (1 Hz samples; 0 on a zero-time leg). */
export function rawSpeedsKmh(raw: RawSample[]): number[] {
  const out: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1]!;
    const b = raw[i]!;
    const dt = b[2] - a[2];
    if (dt <= 0) {
      out.push(0);
      continue;
    }
    out.push((haversine([a[0], a[1]], [b[0], b[1]]) / dt) * 3.6);
  }
  return out;
}
