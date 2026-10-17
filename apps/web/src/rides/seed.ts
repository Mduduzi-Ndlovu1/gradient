/**
 * Deterministic seeded ride generator (WO-P1-A2).
 *
 * Powers the history screen's demo mode and the acceptance suite (>100
 * rides). Everything comes from a seeded PRNG — no `Math.random`, no clock —
 * so the same arguments always produce byte-identical rides (pinned by
 * `seed.test.ts`).
 *
 * What a seeded ride models, honestly:
 *  - 1 Hz raw samples on a wandering path near a Cape Town anchor, speeds
 *    inside every mode's realistic band (never above the record screen's
 *    60 km/h engineering filter);
 *  - coordinates quantised to 7 decimals (~1 cm) — the same precision the
 *    server's WKT round-trip stores (`toWktLineString`), so a seeded ride
 *    survives a real POST→GET round trip without a single metric moving;
 *  - the `track` polyline is produced by the record screen's own
 *    `downsampleTrack` (the real save path — resampled to the §8.2 step and
 *    7-dp quantised), not a parallel implementation;
 *  - ~60% of rides carry terrain as the optional 4th raw-sample slot
 *    ([lat, lon, t, elevM]) — the §12.4-ready shape the api schema already
 *    accepts and round-trips. The rest are plain 3-tuples, exactly what
 *    today's record screen produces (WO-P1-A1 sends no elevation);
 *  - stored metrics are computed on the FLAT profile, which is what the
 *    server computes for these payloads (it never receives `track_elev_m`);
 *    `parity.test.ts` pins that against the server module itself.
 */
import { cumulative } from "@gradient/engine";
import type { LatLon } from "@gradient/engine";
import { RIDE_MODES, downsampleTrack } from "../record/save.js";
import type { Fix } from "../record/tracker.js";
import { recomputeRide } from "./recompute.js";
import type { RawSample, Ride } from "./types.js";

export interface SeedOptions {
  /** How many rides to generate. Default `DEFAULT_SEED_COUNT`. */
  count?: number;
  /** PRNG seed. Same seed + count ⇒ identical rides. */
  seed?: number;
  /** Epoch ms the newest ride starts from. Fixed default keeps tests stable. */
  now?: number;
}

export const DEFAULT_SEED_COUNT = 120;
export const DEFAULT_SEED = 20261017;
/** 2026-10-17T09:00:00Z — a fixed clock so seeded data is reproducible. */
export const SEED_EPOCH_MS = Date.parse("2026-10-17T09:00:00Z");

/** Cape Town–area anchors (same city as the repo's synthetic fixtures). */
const ANCHORS: ReadonlyArray<{ lat: number; lon: number }> = [
  { lat: -33.9249, lon: 18.4241 }, // CBD
  { lat: -33.9206, lon: 18.3869 }, // Sea Point
  { lat: -33.9752, lon: 18.4497 }, // Newlands
  { lat: -33.8915, lon: 18.5582 }, // Bellville
  { lat: -34.1035, lon: 18.4865 }, // Muizenberg
  { lat: -33.8339, lon: 18.5531 }, // Durbanville
];

/** m per degree of latitude (spherical earth, engine's R = 6371 km). */
const M_PER_DEG_LAT = (Math.PI / 180) * 6371000;

/** Mulberry32 — tiny, fast, fully deterministic. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** ~7-decimal quantisation, matching the server's stored precision. */
function q7(v: number): number {
  return Math.round(v * 1e7) / 1e7;
}
/** Terrain to 0.1 m — DEM-shaped precision, no fake accuracy claimed. */
function q1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** Deterministic uuid-shaped id from the PRNG stream. */
function seedId(rnd: () => number): string {
  const hex = "0123456789abcdef";
  let s = "";
  for (let i = 0; i < 32; i++) s += hex[Math.floor(rnd() * 16)]!;
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

interface Terrain {
  baseM: number;
  a1: number;
  tau1: number;
  phi1: number;
  a2: number;
  tau2: number;
  phi2: number;
}

function terrainAt(t: Terrain, seconds: number): number {
  return t.baseM + t.a1 * Math.sin(seconds / t.tau1 + t.phi1) + t.a2 * Math.sin(seconds / t.tau2 + t.phi2);
}

interface GeneratedRide {
  ride: Ride;
  fixes: Fix[];
}

/** One ride's geometry + raw samples + stored (flat-basis) metrics. */
function generateRide(rnd: () => number, startedAtMs: number): GeneratedRide {
  const mode = RIDE_MODES[Math.floor(rnd() * RIDE_MODES.length)]!;
  const anchor = ANCHORS[Math.floor(rnd() * ANCHORS.length)]!;

  // Sample count: 4–54 minutes at 1 Hz, biased short; ~8% long hauls
  // (70–117 min) so the demo history includes rides that blow the battery
  // budget — the verdict's "Stop" case has to appear in real data, not just
  // in a unit test.
  const longHaul = rnd() < 0.08;
  const sampleCount = longHaul
    ? 4200 + Math.floor(rnd() * 2800)
    : 240 + Math.floor(rnd() * rnd() * 3000);
  // Cruise-ish speed with per-second wander; never above the record screen's
  // engineering filter, always ≥ walking pace.
  const cruiseKmh: Record<string, number> = {
    eskate: 22, ebike: 25, escooter: 22, euc: 20, push: 12, pedal: 20, kick: 12,
  };
  const baseKmh = cruiseKmh[mode] ?? 20;

  // Terrain for ~60% of rides (the §12.4-ready shape).
  const hasTerrain = rnd() < 0.6;
  const terrain: Terrain = {
    baseM: 20 + rnd() * 180,
    a1: 4 + rnd() * 16,
    tau1: 180 + rnd() * 420,
    phi1: rnd() * Math.PI * 2,
    a2: 1 + rnd() * 5,
    tau2: 90 + rnd() * 200,
    phi2: rnd() * Math.PI * 2,
  };

  const fixes: Fix[] = [];
  const rawTrack: RawSample[] = [];
  let lat = anchor.lat;
  let lon = anchor.lon;
  let heading = rnd() * Math.PI * 2;

  for (let i = 0; i < sampleCount; i++) {
    // Heading random walk: gentle wander, occasional real turns.
    heading += (rnd() - 0.5) * (rnd() < 0.05 ? 1.4 : 0.25);
    const speedKmh = Math.min(55, Math.max(4, baseKmh * (0.55 + rnd() * 0.7)));
    const stepM = speedKmh / 3.6; // 1 Hz
    lat = q7(lat + (stepM * Math.cos(heading)) / M_PER_DEG_LAT);
    lon = q7(
      lon + (stepM * Math.sin(heading)) / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)),
    );

    const tMs = startedAtMs + i * 1000;
    fixes.push({ lat, lon, tMs });
    const tSec = i;
    if (hasTerrain) {
      rawTrack.push([lat, lon, tSec, q1(terrainAt(terrain, i))]);
    } else {
      rawTrack.push([lat, lon, tSec]);
    }
  }

  // The real save path builds `track` through the record screen's downsampler.
  const track = downsampleTrack(fixes);
  const durationS = sampleCount - 1;
  const finishedAtMs = startedAtMs + durationS * 1000;

  // Exactly what the server computes for this payload: flat profile, measured
  // raw speeds, engine energy. (Pinned against the server module in parity.)
  const metrics = recomputeRide({ mode, track, elevM: undefined, durationS, rawTrack });

  // Board: P1's record screen sends {}; ~1 in 5 seeds models a client that
  // knew its board (exercises the board_config verdict path).
  const boardConfig: Record<string, unknown> = {};
  const modeBoards = BOARD_HINTS[mode];
  if (modeBoards && rnd() < 0.25) {
    // Prefer the smallest pack (60/40) — budget-board rides are the honest
    // way a real history reaches "Stop" without absurd distances.
    let smallIdx = 0;
    let smallCap = Infinity;
    modeBoards.forEach((b, i) => {
      const cap = Number(b.value.split("|")[0]);
      if (cap < smallCap) {
        smallCap = cap;
        smallIdx = i;
      }
    });
    const idx = modeBoards.length > 1 && rnd() >= 0.6 ? (smallIdx === 0 ? 1 : 0) : smallIdx;
    const pick = modeBoards[idx]!;
    boardConfig.label = pick.label;
    boardConfig.value = pick.value;
  }

  const ride: Ride = {
    id: seedId(rnd),
    userId: "seed-user",
    deviceId: "seed-demo",
    mode,
    startedAt: new Date(startedAtMs).toISOString(),
    finishedAt: new Date(finishedAtMs).toISOString(),
    durationS,
    distanceM: metrics.distanceM,
    elevGainM: metrics.elevGainM,
    maxSpeedKmh: metrics.maxSpeedKmh,
    avgSpeedKmh: metrics.avgSpeedKmh,
    batteryWhUsed: metrics.batteryWhUsed,
    boardConfig,
    track,
    rawTrack,
    visibility: rnd() < 0.15 ? "public" : "private",
    syncStatus: "uploaded",
    createdAt: new Date(finishedAtMs).toISOString(),
    updatedAt: new Date(finishedAtMs).toISOString(),
  };
  return { ride, fixes };
}

/** Engine presets per mode, for the minority of rides that carry a board. */
const BOARD_HINTS: Record<string, ReadonlyArray<{ label: string; value: string }>> = {
  eskate: [{ label: "Journ-E Phantom · 336 Wh", value: "336|30|12" },
           { label: "Budget single-motor · 200 Wh", value: "200|20|10" }],
  ebike: [{ label: "City commuter · 500 Wh", value: "500|25|22" }],
  escooter: [{ label: "Commuter · 350 Wh", value: "350|18|12" }],
  euc: [{ label: "Onewheel-class · 500 Wh", value: "500|25|10" }],
  push: [{ label: 'Longboard 38" · push', value: "1200|8|12" }],
  pedal: [{ label: "Road bike · 2×12", value: "1500|25|25" }],
  kick: [{ label: "Standard · 145 mm", value: "900|5|8" }],
};

/**
 * Generate `count` rides, newest first (the order `GET /v1/rides` returns).
 * Deterministic in (`count`, `seed`, `now`).
 */
export function generateSeededRides(opts: SeedOptions = {}): Ride[] {
  const count = opts.count ?? DEFAULT_SEED_COUNT;
  const seed = opts.seed ?? DEFAULT_SEED;
  const now = opts.now ?? SEED_EPOCH_MS;
  const rnd = mulberry32(seed);

  const rides: Ride[] = [];
  let cursor = now;
  for (let i = 0; i < count; i++) {
    const { ride } = generateRide(rnd, cursor);
    rides.push(ride);
    // Space rides 3–14 hours apart, newest first.
    cursor -= (3 + rnd() * 11) * 3_600_000;
  }
  return rides;
}

/** Summary numbers for the history header. */
export function historyTotals(rides: Ride[]): { count: number; distanceM: number; wh: number; movingS: number } {
  let distanceM = 0;
  let wh = 0;
  let movingS = 0;
  for (const r of rides) {
    distanceM += r.distanceM;
    wh += r.batteryWhUsed;
    movingS += r.durationS;
  }
  return { count: rides.length, distanceM, wh, movingS };
}

/** Cumulative distance (m) along a track, for charts. */
export function trackDists(track: LatLon[]): number[] {
  return cumulative(track);
}

/** Total polyline length in metres (used by tests as an independent oracle). */
export function trackLengthM(track: LatLon[]): number {
  const cum = cumulative(track);
  return cum[cum.length - 1] ?? 0;
}
