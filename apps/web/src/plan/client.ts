/**
 * P2 geo-proxy client: `GET /v1/geo/geocode`, `POST /v1/geo/route`,
 * `POST /v1/geo/elevation` (apps/api/src/modules/geo/). Same conventions as
 * the rides client: same-origin by default, `credentials: "include"`, and the
 * CSRF guard header on writes. Fetch is injectable so tests pin the wire
 * contract without a network.
 */
import type { LatLon } from "@gradient/engine";

export interface GeoApi {
  /** Origin prefix; "" for same-origin production. */
  base: string;
  fetchImpl?: typeof fetch;
}

export class GeoApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(`HTTP ${status} — ${code}: ${message}`);
    this.name = "GeoApiError";
    this.status = status;
    this.code = code;
  }
}

export interface GeocodeHit {
  displayName: string;
  lat: number;
  lon: number;
}

export interface RouteResult {
  track: LatLon[];
  distanceM: number;
}

export interface ElevationResult {
  elevM: number[];
  source: string;
}

function readHeaders(post: boolean): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/json" };
  if (post) {
    h["Content-Type"] = "application/json";
    h["X-Requested-With"] = "gradient";
  }
  return h;
}

async function readEnvelope(res: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await res.json();
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}

async function apiError(res: Response): Promise<GeoApiError> {
  const body = await readEnvelope(res);
  const err = body.error as { code?: unknown; message?: unknown } | undefined;
  const code = typeof err?.code === "string" ? err.code : "UNKNOWN";
  const message = typeof err?.message === "string" ? err.message : res.statusText || "request failed";
  return new GeoApiError(res.status, code, message);
}

/** Search places; empty query short-circuits to [] without a request. */
export async function geocodePlace(api: GeoApi, query: string, limit = 5): Promise<GeocodeHit[]> {
  if (query.trim().length === 0) return [];
  const fetchImpl = api.fetchImpl ?? fetch;
  const params = new URLSearchParams({ q: query.trim(), limit: String(limit) });
  const res = await fetchImpl(`${api.base}/v1/geo/geocode?${params.toString()}`, {
    method: "GET",
    credentials: "include",
    headers: readHeaders(false),
  });
  if (!res.ok) throw await apiError(res);
  const body = await readEnvelope(res);
  const items = Array.isArray(body.items) ? body.items : [];
  return items.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      displayName: String(r.displayName ?? r.display_name ?? ""),
      lat: Number(r.lat),
      lon: Number(r.lon),
    };
  });
}

/** Route through waypoints; the server densifies the returned track. */
export async function fetchRoute(api: GeoApi, waypoints: LatLon[]): Promise<RouteResult> {
  const fetchImpl = api.fetchImpl ?? fetch;
  const res = await fetchImpl(`${api.base}/v1/geo/route`, {
    method: "POST",
    credentials: "include",
    headers: readHeaders(true),
    body: JSON.stringify({ waypoints }),
  });
  if (!res.ok) throw await apiError(res);
  const body = await readEnvelope(res);
  const track = (Array.isArray(body.track) ? body.track : []) as LatLon[];
  return { track, distanceM: Number(body.distance_m) };
}

/** Elevations for a track, one per point. */
export async function fetchElevation(api: GeoApi, track: LatLon[]): Promise<ElevationResult> {
  const fetchImpl = api.fetchImpl ?? fetch;
  const res = await fetchImpl(`${api.base}/v1/geo/elevation`, {
    method: "POST",
    credentials: "include",
    headers: readHeaders(true),
    body: JSON.stringify({ track }),
  });
  if (!res.ok) throw await apiError(res);
  const body = await readEnvelope(res);
  const elevM = (Array.isArray(body.elev_m) ? body.elev_m : []).map(Number);
  return { elevM, source: typeof body.source === "string" ? body.source : "unknown" };
}
