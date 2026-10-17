/**
 * P2 geo-proxy Zod boundary (PLAN.md §9.1). Waypoints/track are [lat, lon]
 * pairs; limits keep a single request bounded for the stub and for the
 * third-party providers behind it (P3 replaces the provider, not the shape).
 */
import { z } from "zod";

const latLon = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180),
]);

export const geocodeQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(10).default(5),
});

export const routeBodySchema = z.object({
  waypoints: z.array(latLon).min(2).max(25),
});

export const elevationBodySchema = z.object({
  track: z.array(latLon).min(2).max(2000),
});

export type LatLonPair = [number, number];
