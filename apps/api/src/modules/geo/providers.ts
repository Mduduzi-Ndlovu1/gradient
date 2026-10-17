/**
 * P2 geo providers. The routes only speak this interface; keys, base URLs,
 * and per-provider rate etiquette stay server-side (never in the client
 * bundle). Default is the deterministic stub (`GEO_PROVIDER` unset or
 * anything but `"http"`), which keeps dev/E2E hermetic. P3 swaps the provider
 * for the self-hosted stack (tileserver-gl / Photon / elevation service)
 * without touching the route shapes.
 */
import { haversine } from "@gradient/engine";
import type { LatLonPair } from "./schema.js";

export interface GeocodeHit {
  displayName: string;
  lat: number;
  lon: number;
}

export interface RouteResult {
  track: LatLonPair[];
  distanceM: number;
}

export interface ElevationResult {
  elevM: number[];
  source: string;
}

export interface GeoProvider {
  readonly name: string;
  geocode(query: string, limit: number): Promise<GeocodeHit[]>;
  route(waypoints: LatLonPair[]): Promise<RouteResult>;
  elevation(track: LatLonPair[]): Promise<ElevationResult>;
}

/** Smallest gap (m) the stub densifies route legs to. */
export const STUB_ROUTE_STEP_M = 100;

/** Deterministic Cape Town fixtures so dev/E2E never needs the network. */
const STUB_PLACES: GeocodeHit[] = [
  { displayName: "Sea Point Promenade, Cape Town", lat: -33.9148, lon: 18.3897 },
  { displayName: "Table Mountain Lower Cable Station, Cape Town", lat: -33.9483, lon: 18.4039 },
  { displayName: "Camps Bay Beach, Cape Town", lat: -33.8467, lon: 18.3753 },
  { displayName: "Muizenberg Beach, Cape Town", lat: -34.1076, lon: 18.4743 },
  { displayName: "Company's Garden, Cape Town", lat: -33.9285, lon: 18.4173 },
  { displayName: "Signal Hill Lookout, Cape Town", lat: -33.9281, lon: 18.4022 },
];

function normalise(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function stubElevationAt(lat: number, lon: number, index: number): number {
  const e = 25 + 12 * Math.sin(lat * 37.7 + lon * 11.3 + index * 0.35) + 6 * Math.cos(lat * 91.2 - index * 0.11);
  return Math.round(e * 10) / 10;
}

/** Subdivide every leg so no gap exceeds `stepM`; endpoints stay exact. */
export function densify(line: LatLonPair[], stepM: number): LatLonPair[] {
  const out: LatLonPair[] = [line[0]!];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const legLen = haversine(a, b);
    const steps = Math.max(1, Math.ceil(legLen / stepM));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function stubProvider(): GeoProvider {
  return {
    name: "stub",
    async geocode(query: string, limit: number): Promise<GeocodeHit[]> {
      const tokens = normalise(query).split(" ").filter(Boolean);
      if (tokens.length === 0) return [];
      const hits = STUB_PLACES.filter((p) => {
        const hay = normalise(p.displayName);
        return tokens.every((t) => hay.includes(t));
      });
      return hits.slice(0, limit);
    },
    async route(waypoints: LatLonPair[]): Promise<RouteResult> {
      const track = densify(waypoints, STUB_ROUTE_STEP_M);
      let distanceM = 0;
      for (let i = 1; i < track.length; i++) distanceM += haversine(track[i - 1]!, track[i]!);
      return { track, distanceM };
    },
    async elevation(track: LatLonPair[]): Promise<ElevationResult> {
      return {
        elevM: track.map(([lat, lon], i) => stubElevationAt(lat, lon, i)),
        source: "stub",
      };
    },
  };
}

export interface HttpProviderOptions {
  fetchImpl?: typeof fetch;
  geocodeBase?: string;
  routeBase?: string;
  apiKey?: string;
  userAgent?: string;
}

/**
 * Thin Nominatim (geocode) / OSRM (route) pass-through. Keys and the
 * identifying User-Agent the usage policies require live here, server-side.
 * Elevation has no third-party call yet: it answers the stub curve and labels
 * it honestly until P3 wires the self-hosted DEM.
 */
export function httpProvider(opts: HttpProviderOptions = {}): GeoProvider {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const geocodeBase = opts.geocodeBase ?? process.env["GRAD_GEOCODE_BASE"] ?? "https://nominatim.openstreetmap.org";
  const routeBase = opts.routeBase ?? process.env["GRAD_ROUTE_BASE"] ?? "https://router.project-osrm.org";
  const apiKey = opts.apiKey ?? process.env["GRAD_GEO_API_KEY"] ?? "";
  const userAgent = opts.userAgent ?? "gradient-p2-planner (contact: gradient local dev)";

  async function getJson(url: string): Promise<unknown> {
    const headers: Record<string, string> = { "User-Agent": userAgent, Accept: "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
    const res = await fetchImpl(url, { headers });
    if (!res.ok) throw new Error(`provider HTTP ${res.status}`);
    return (await res.json()) as unknown;
  }

  return {
    name: "http",
    async geocode(query: string, limit: number): Promise<GeocodeHit[]> {
      const url =
        `${geocodeBase}/search?${new URLSearchParams({ format: "jsonv2", q: query, limit: String(limit) })}`;
      const body = (await getJson(url)) as { display_name?: unknown; lat?: unknown; lon?: unknown }[];
      if (!Array.isArray(body)) return [];
      const out: GeocodeHit[] = [];
      for (const row of body) {
        const lat = typeof row.lat === "string" ? Number(row.lat) : row.lat;
        const lon = typeof row.lon === "string" ? Number(row.lon) : row.lon;
        if (typeof row.display_name !== "string" || typeof lat !== "number" || typeof lon !== "number") continue;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        out.push({ displayName: row.display_name, lat, lon });
      }
      return out.slice(0, limit);
    },
    async route(waypoints: LatLonPair[]): Promise<RouteResult> {
      const coords = waypoints.map(([lat, lon]) => `${lon},${lat}`).join(";");
      const url = `${routeBase}/route/v1/driving/${coords}?overview=full&geometries=geojson`;
      const body = (await getJson(url)) as {
        routes?: { geometry?: { coordinates?: [number, number][] }; distance?: unknown }[];
      };
      const first = body.routes?.[0];
      const coordsOut = first?.geometry?.coordinates;
      if (!first || !Array.isArray(coordsOut) || coordsOut.length < 2) throw new Error("provider returned no route");
      const track: LatLonPair[] = coordsOut.map(([lon, lat]) => [lat, lon]);
      let distanceM = 0;
      for (let i = 1; i < track.length; i++) distanceM += haversine(track[i - 1]!, track[i]!);
      return { track, distanceM };
    },
    async elevation(track: LatLonPair[]): Promise<ElevationResult> {
      return {
        elevM: track.map(([lat, lon], i) => stubElevationAt(lat, lon, i)),
        source: "stub-pending-p3",
      };
    },
  };
}

/** `GEO_PROVIDER=http` selects the live pass-through; anything else is the stub. */
export function providerFromEnv(): GeoProvider {
  return process.env["GEO_PROVIDER"] === "http" ? httpProvider() : stubProvider();
}
