/**
 * Ride detail (WO-P1-A2): map replay, elevation profile, engine verdict,
 * JSON/GPX export.
 *
 * Parity contract (acceptance): every number on this screen is re-derived
 * client-side by `recomputeFromRide` — the same engine, the same arithmetic
 * the server ran when the ride was saved — and `metricsMatchRide` compares it
 * against the stored save-time outputs. The verdict is judged on exactly
 * those engine outputs (`rideVerdict`), so the badge shown here is the badge
 * the save-time engine produces, not a re-estimate.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import type { LatLon } from "@gradient/engine";
import { cumulative } from "@gradient/engine";
import { RIDE_MODE_LABELS } from "../record/save.js";
import { elevFromRawTrack, rawSpeedsKmh, terrainClimbM } from "./types.js";
import type { RawSample, Ride } from "./types.js";
import { metricsMatchRide, recomputeFromRide } from "./recompute.js";
import { observedGradePct, rideVerdict } from "./verdict.js";
import { downloadTextFile, exportFilename, rideToJson, rideToGpx } from "./export.js";
import { LegalFooter } from "../legal/index.js";

const MAP_W = 640;
const MAP_H = 360;
const MAX_MAP_POINTS = 1500;

function speedColor(kmh: number): string {
  if (kmh < 10) return "var(--grade-flat)";
  if (kmh < 20) return "var(--grade-flat)";
  if (kmh < 30) return "var(--grade-moderate)";
  if (kmh < 45) return "var(--grade-steep)";
  return "var(--grade-extreme)";
}

const LEVEL_COLOR: Record<string, string> = {
  stop: "var(--stop)",
  caution: "var(--warn)",
  ok: "var(--ok)",
};

interface Projection {
  project: (p: LatLon) => { x: number; y: number };
  bounds: { minLat: number; maxLat: number; minLon: number; maxLon: number };
}

function makeProjection(line: LatLon[]): Projection {
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const [lat, lon] of line) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  if (!Number.isFinite(minLat)) { minLat = 0; maxLat = 0; minLon = 0; maxLon = 0; }
  const padX = MAP_W * 0.06;
  const padY = MAP_H * 0.06;
  const spanLat = Math.max(1e-9, maxLat - minLat);
  const spanLon = Math.max(1e-9, maxLon - minLon);
  return {
    bounds: { minLat, maxLat, minLon, maxLon },
    project: (p: LatLon) => ({
      x: padX + ((p[1] - minLon) / spanLon) * (MAP_W - 2 * padX),
      y: MAP_H - padY - ((p[0] - minLat) / spanLat) * (MAP_H - 2 * padY),
    }),
  };
}

export interface MapReplayProps { ride: Ride; }

export function MapReplay({ ride }: MapReplayProps): JSX.Element {
  const raw = ride.rawTrack;
  const terrain = useMemo(() => elevFromRawTrack(ride), [ride]);

  const { points, speeds, timesS } = useMemo(() => {
    if (raw && raw.length >= 2) {
      const stride = Math.max(1, Math.ceil(raw.length / MAX_MAP_POINTS));
      const pts: LatLon[] = [];
      const full = rawSpeedsKmh(raw);
      const spd: number[] = [];
      const t: number[] = [];
      for (let i = 0; i < raw.length; i += stride) {
        const s = raw[i]!;
        pts.push([s[0], s[1]]);
        spd.push(full[i] ?? 0);
        t.push(s[2]);
      }
      const last = raw[raw.length - 1]!;
      if (pts[pts.length - 1]![0] !== last[0] || pts[pts.length - 1]![1] !== last[1]) {
        pts.push([last[0], last[1]]);
        spd.push(full[full.length - 1] ?? 0);
        t.push(last[2]);
      }
      return { points: pts, speeds: spd, timesS: t };
    }
    const pts = ride.track;
    return { points: pts, speeds: pts.map(() => 0), timesS: pts.map((_, i) => i) };
  }, [ride, raw]);

  const proj = useMemo(() => makeProjection(points), [points]);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!playing) return;
    timer.current = setInterval(() => {
      setIdx((i) => {
        if (i + 1 >= points.length) { setPlaying(false); return i; }
        return i + 1;
      });
    }, 120);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [playing, points.length]);

  const togglePlay = useCallback(() => {
    setIdx((i) => (i + 1 >= points.length ? 0 : i));
    setPlaying((p) => !p);
  }, [points.length]);

  const start = proj.project(points[0]!);
  const here = proj.project(points[Math.min(idx, points.length - 1)]!);
  const thinned = raw !== null && raw.length > MAX_MAP_POINTS;

  const segments: JSX.Element[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = proj.project(points[i - 1]!);
    const b = proj.project(points[i]!);
    segments.push(
      <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
        stroke={speedColor(speeds[i] ?? 0)} strokeWidth={2.5} strokeLinecap="round" />,
    );
  }

  return (
    <section data-testid="map-replay" className="card bg-base-200 shadow-sm mb-4">
      <div className="card-body">
        <h2 className="card-title text-base">Map replay</h2>
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} width="100%" role="img"
          aria-label="Ride map replay, coloured by measured speed"
          className="bg-base-300 border border-base-300 rounded-lg block">
          {segments}
          <circle cx={start.x} cy={start.y} r={5} fill="var(--accent)" />
          <circle data-testid="map-playhead" cx={here.x} cy={here.y} r={6} fill="var(--text)" stroke="var(--bg)" strokeWidth={2} />
        </svg>
        <div className="flex gap-4 items-center mt-2 text-sm">
          <button type="button" className="btn btn-sm btn-ghost" data-testid="map-play" onClick={togglePlay}>
            {playing ? "Pause" : "Play"}
          </button>
          <span data-testid="map-playhead-time">{timesS[Math.min(idx, timesS.length - 1)] ?? 0} s</span>
          <span data-testid="map-playhead-speed">{(speeds[Math.min(idx, speeds.length - 1)] ?? 0).toFixed(1)} km/h</span>
          <span className="text-base-content/60 text-xs">{thinned ? `thinned (${points.length} pts)` : `${points.length} pts`}</span>
        </div>
      </div>
    </section>
  );
}

export interface ElevationProfileProps { ride: Ride; }

export function ElevationProfile({ ride }: ElevationProfileProps): JSX.Element {
  const terrain = useMemo(() => elevFromRawTrack(ride), [ride]);
  const { dists, grades } = useMemo(() => {
    if (!terrain || !ride.rawTrack) return { dists: null as number[] | null, grades: null };
    const line: LatLon[] = ride.rawTrack.map((s: RawSample) => [s[0], s[1]]);
    const d = cumulative(line);
    return { dists: d, grades: observedGradePct(terrain, d) };
  }, [terrain, ride.rawTrack]);

  if (!terrain || !dists) {
    return (
      <section data-testid="elevation-none" className="card bg-base-200 shadow-sm mb-4">
        <div className="card-body">
          <h2 className="card-title text-base">Elevation profile</h2>
          <p className="text-sm text-base-content/60 m-0">
            No elevation recorded on this ride. The P1 recorder stores 1 Hz GPS only; the DEM
            lookup (§12.4) that would fill it is P3. Energy and verdict are scored on the flat
            profile — the same basis the server used when this ride was saved.
          </p>
        </div>
      </section>
    );
  }

  const W = 640; const H = 140;
  const total = dists[dists.length - 1] ?? 0;
  let minE = Infinity, maxE = -Infinity;
  for (const e of terrain) { if (e < minE) minE = e; if (e > maxE) maxE = e; }
  const spanE = Math.max(1e-6, maxE - minE);
  const px = (d: number): number => 8 + (d / Math.max(1e-6, total)) * (W - 16);
  const py = (e: number): number => H - 16 - ((e - minE) / spanE) * (H - 32);

  const area: string[] = [`M ${px(dists[0]!)} ${py(terrain[0]!)}`];
  for (let i = 1; i < dists.length; i++) area.push(`L ${px(dists[i]!)} ${py(terrain[i]!)}`);
  const linePath = area.join(" ");
  const areaPath = `${linePath} L ${px(total)} ${H - 16} L ${px(dists[0]!)} ${H - 16} Z`;

  return (
    <section data-testid="elevation-profile" className="card bg-base-200 shadow-sm mb-4">
      <div className="card-body">
        <h2 className="card-title text-base">Elevation profile</h2>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Elevation profile"
          className="bg-base-300 border border-base-300 rounded-lg block">
          <path d={areaPath} fill="var(--grade-flat)" opacity={0.3} />
          <path d={linePath} fill="none" stroke="var(--grade-flat)" strokeWidth={1.5} />
        </svg>
        <p data-testid="elevation-stats" className="text-xs text-base-content/60 mt-1">
          {minE.toFixed(0)}–{maxE.toFixed(0)} m · {total.toFixed(2)} km
          {grades && ` · observed grades ${grades.minPct.toFixed(1)}% … +${grades.maxPct.toFixed(1)}% (terrain context only — P1 energy basis is flat)`}
        </p>
      </div>
    </section>
  );
}

export interface RideDetailProps { ride: Ride; onBack?: () => void; }

export function RideDetail({ ride, onBack }: RideDetailProps): JSX.Element {
  const metrics = useMemo(() => recomputeFromRide(ride), [ride]);
  const match = useMemo(() => metricsMatchRide(ride, metrics), [ride, metrics]);
  const v = useMemo(() => rideVerdict(ride, metrics), [ride, metrics]);
  const terrain = useMemo(() => elevFromRawTrack(ride), [ride]);
  const observedClimb = terrain ? terrainClimbM(terrain) : null;

  const onExportJson = useCallback(() => {
    const text = rideToJson(ride, { metrics, verdict: v }, new Date().toISOString());
    downloadTextFile(`${exportFilename(ride)}.json`, "application/json", text);
  }, [ride, metrics, v]);
  const onExportGpx = useCallback(() => {
    downloadTextFile(`${exportFilename(ride)}.gpx`, "application/gpx+xml", rideToGpx(ride));
  }, [ride]);

  const levelColor = LEVEL_COLOR[v.verdict.level] ?? "var(--text)";
  const started = ride.startedAt.slice(0, 16).replace("T", " ");

  return (
    <main className="container mx-auto max-w-3xl p-4">
      {onBack && (
        <button type="button" className="btn btn-ghost btn-sm mb-3" data-testid="detail-back" onClick={onBack}>
          ← Back to history
        </button>
      )}
      <h1 data-testid="detail-title" className="text-2xl font-bold mb-1">{RIDE_MODE_LABELS[ride.mode]} ride</h1>
      <p data-testid="detail-subtitle" className="text-base-content/60 mb-4">
        {started} UTC · {ride.visibility} · sync: {ride.syncStatus}
      </p>

      <section data-testid="detail-verdict" className="border-2 rounded-lg p-3 mb-4" style={{ borderColor: levelColor }}>
        <h2 className="text-base font-semibold mb-1">
          <span data-testid="detail-verdict-badge" style={{ color: levelColor }}>{v.verdict.badge}</span>
          <span className="ml-2 text-sm font-normal text-base-content/60">
            — judged on {v.totalWh.toFixed(0)} Wh of {v.usableWh.toFixed(0)} Wh usable
          </span>
        </h2>
        <p data-testid="detail-verdict-text" className="text-sm m-0">{v.verdict.text}</p>
        <p className="text-xs text-base-content/60 mt-2">
          Board: {v.board.label}
          {v.board.source === "mode_default" && " (mode default — this ride saved no board config)"}
          {" · "}basis: flat profile (P1 stores no elevation profile)
        </p>
      </section>

      <section className="card bg-base-200 shadow-sm mb-4">
        <div className="card-body">
          <h2 className="card-title text-base">Ride stats</h2>
          <div className="stats stats-vertical sm:stats-horizontal shadow bg-base-300 w-full">
            <div className="stat"><div className="stat-title">Distance</div><div className="stat-value font-mono-nums text-lg" data-testid="detail-distance">{(ride.distanceM / 1000).toFixed(2)} km</div></div>
            <div className="stat"><div className="stat-title">Duration</div><div className="stat-value font-mono-nums text-lg" data-testid="detail-duration">{Math.round(ride.durationS / 60)} min</div></div>
            <div className="stat"><div className="stat-title">Avg speed</div><div className="stat-value font-mono-nums text-lg" data-testid="detail-avg">{ride.avgSpeedKmh.toFixed(1)} km/h</div></div>
            <div className="stat"><div className="stat-title">Max speed</div><div className="stat-value font-mono-nums text-lg" data-testid="detail-max">{ride.maxSpeedKmh.toFixed(1)} km/h</div></div>
            <div className="stat"><div className="stat-title">Elevation gain</div><div className="stat-value font-mono-nums text-lg" data-testid="detail-elev">{ride.elevGainM.toFixed(0)} m{observedClimb !== null && <span className="text-warning text-sm"> (+{observedClimb.toFixed(0)} m observed terrain)</span>}</div></div>
            <div className="stat"><div className="stat-title">Energy</div><div className="stat-value font-mono-nums text-lg" data-testid="detail-wh">{ride.batteryWhUsed.toFixed(1)} Wh</div></div>
          </div>
          <p data-testid="detail-parity" data-parity={match ? "match" : "mismatch"} className={`text-sm mt-3 ${match ? "text-success" : "text-error"}`}>
            {match
              ? "✓ Engine outputs identical to the save-time values — this verdict reproduces the one computed when the ride was saved."
              : "✗ Recomputed engine outputs differ from the stored save-time values. Verdict shown against the stored Wh."}
          </p>
        </div>
      </section>

      <div className="grid gap-4">
        <MapReplay ride={ride} />
        <ElevationProfile ride={ride} />
      </div>

      <section className="flex gap-3 mt-4">
        <button type="button" className="btn btn-ghost" data-testid="detail-export-json" onClick={onExportJson}>Export JSON</button>
        <button type="button" className="btn btn-ghost" data-testid="detail-export-gpx" onClick={onExportGpx}>Export GPX</button>
      </section>

      <LegalFooter />
    </main>
  );
}
