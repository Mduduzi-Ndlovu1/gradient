/**
 * Geometry helpers. Ported verbatim from the prototype (`index.html`).
 * All coordinates are [lat, lon] pairs.
 */
import { band } from "./bands.js";

/** [latitude, longitude] */
export type LatLon = [number, number];

export function haversine(a: LatLon, b: LatLon): number {
  const R = 6371000;
  const [lat1, lon1] = a;
  const [lat2, lon2] = b;
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * Walk the polyline emitting a point every `step` metres, carrying the
 * remainder across vertices. Gaps are exactly `step` except the final
 * remainder point at the end of the line.
 */
export function resample(coords: LatLon[], step: number): LatLon[] {
  if (coords.length < 2) return coords.slice();
  const out: LatLon[] = [coords[0]!];
  // Distance travelled since the last emitted point, carried across vertices.
  let sinceLast = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]!;
    const b = coords[i]!;
    const segLen = haversine(a, b);
    let along = 0; // metres of this segment already consumed
    // Emit while a full step still fits between the last emitted point and the
    // end of this segment. This is what lets a run of short segments accumulate
    // to a step instead of silently swallowing the remainder.
    while (sinceLast + (segLen - along) >= step) {
      along += step - sinceLast;
      const t = along / segLen;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      sinceLast = 0;
    }
    sinceLast += segLen - along;
  }
  const last = coords[coords.length - 1]!;
  const lastOut = out[out.length - 1]!;
  // Always keep the exact end of the line: downstream consumers depend on the
  // endpoints (§14.3), and the final remainder is < step regardless.
  if (haversine(lastOut, last) > 1e-6) out.push(last);
  return out;
}

/** Cumulative distance-along-line in metres, cum[0] === 0. */
export function cumulative(line: LatLon[]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < line.length; i++) {
    cum.push(cum[i - 1]! + haversine(line[i - 1]!, line[i]!));
  }
  return cum;
}

/** Grade in percent at distance `dist` along the resampled profile. */
export function gradeAt(dist: number, cum: number[], elev: number[]): number {
  // binary search for the bracket [cum[i-1], cum[i]] containing `dist`
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! < dist) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.min(lo, cum.length - 1);
  const d = Math.max(1, cum[i]! - cum[i - 1]!);
  return ((elev[i]! - elev[i - 1]!) / d) * 100;
}

export interface RouteSeg {
  a: LatLon;
  b: LatLon;
  c: string;
  k: string;
  grade: number;
}

/**
 * Colour every sub-segment of the full-resolution route line, looking up its
 * grade by binary-searching the distance-along-route into the resampled
 * elevation profile.
 */
export function routeSegments(
  line: LatLon[],
  lineCum: number[],
  pts: LatLon[],
  elev: number[],
  cum: number[],
): RouteSeg[] {
  // `pts` is intentionally unused at runtime beyond the profile lookup —
  // the lookup goes through (cum, elev). Kept in the signature for parity
  // with the prototype pipeline.
  void pts;
  const segs: RouteSeg[] = [];
  for (let i = 1; i < line.length; i++) {
    const mid = (lineCum[i - 1]! + lineCum[i]!) / 2;
    const grade = gradeAt(mid, cum, elev);
    segs.push({ a: line[i - 1]!, b: line[i]!, ...band(grade), grade });
  }
  return segs;
}
