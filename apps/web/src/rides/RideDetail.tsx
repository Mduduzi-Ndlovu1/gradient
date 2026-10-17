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
/** Display-only cap: replay polylines are thinned past this many points. */
const MAX_MAP_POINTS = 1500;

/**
 * Measured-speed colour ramp for the replay. Web-layer presentation only —
 * the palette mirrors engine `band()` colours, but the thresholds are speed,
 * not grade (the P1 energy basis is flat, so grade colouring would be a lie).
 */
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
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [lat, lon] of line) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  if (!Number.isFinite(minLat)) {
    minLat = 0;
    maxLat = 0;
    minLon = 0;
    maxLon = 0;
  }
  const padX = MAP_W * 0.06;
  const padY = MAP_H * 0.06;
  const spanLat = Math.max(1e-9, maxLat - minLat);
  const spanLon = Math.max(1e-9, maxLon - minLon);
  return {
    bounds: { minLat, maxLat, minLon, maxLon },
    project: (p: LatLon) => ({
      x: padX + ((p[1] - minLon) / spanLon) * (MAP_W - 2 * padX),
      // SVG y grows downward; latitude grows upward.
      y: MAP_H - padY - ((p[0] - minLat) / spanLat) * (MAP_H - 2 * padY),
    }),
  };
}

export interface MapReplayProps {
  ride: Ride;
}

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
        if (i + 1 >= points.length) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 120);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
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
      <line
        key={i}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={speedColor(speeds[i] ?? 0)}
        strokeWidth={2.5}
        strokeLinecap="round"
      />,
    );
  }

  return (
    <section data-testid="map-replay" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12 }}>
      <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Map replay</h2>
      <svg
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        width="100%"
        role="img"
        aria-label="Ride map replay, coloured by measured speed"
        style={{ background: "var(--bg-elev-2)", border: "1px solid var(--border)", borderRadius: 6, display: "block" }}
      >
        {segments}
        <circle cx={start.x} cy={start.y} r={5} fill="var(--accent)" />
        <circle data-testid="map-playhead" cx={here.x} cy={here.y} r={6} fill="#111" stroke="#fff" strokeWidth={2} />
      </svg>
      <div style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 8, fontSize: 14 }}>
        <button type="button" data-testid="map-play" onClick={togglePlay}>
          {playing ? "Pause" : "Play"}
        </button>
        <span data-testid="map-playhead-time">
          {timesS[Math.min(idx, timesS.length - 1)] ?? 0} s
        </span>
        <span data-testid="map-playhead-speed">
          {(speeds[Math.min(idx, speeds.length - 1)] ?? 0).toFixed(1)} km/h
        </span>
        <span style={{ color: "var(--text-muted)" }}>
          {thinned ? `replay thinned for display (${points.length} pts)` : `${points.length} pts`}
        </span>
      </div>
      <div style={{ display: "flex", gap: 12, marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>
        <span>
          <svg width="10" height="10" style={{ background: speedColor(5) }} /> &lt;10
        </span>
        <span>
          <svg width="10" height="10" style={{ background: speedColor(15) }} /> 10–20
        </span>
        <span>
          <svg width="10" height="10" style={{ background: speedColor(25) }} /> 20–30
        </span>
        <span>
          <svg width="10" height="10" style={{ background: speedColor(35) }} /> 30–45
        </span>
        <span>
          <svg width="10" height="10" style={{ background: speedColor(50) }} /> 45+ km/h
        </span>
        {terrain && <span>· blue dot = start</span>}
      </div>
    </section>
  );
}

export interface ElevationProfileProps {
  ride: Ride;
}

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
      <section data-testid="elevation-none" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Elevation profile</h2>
        <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 14 }}>
          No elevation recorded on this ride. The P1 recorder stores 1 Hz GPS only; the DEM
          lookup (§12.4) that would fill it is P3. Energy and verdict are scored on the flat
          profile — the same basis the server used when this ride was saved.
        </p>
      </section>
    );
  }

  const W = 640;
  const H = 140;
  const total = dists[dists.length - 1] ?? 0;
  let minE = Infinity;
  let maxE = -Infinity;
  for (const e of terrain) {
    if (e < minE) minE = e;
    if (e > maxE) maxE = e;
  }
  const spanE = Math.max(1e-6, maxE - minE);
  const px = (d: number): number => 8 + (d / Math.max(1e-6, total)) * (W - 16);
  const py = (e: number): number => H - 16 - ((e - minE) / spanE) * (H - 32);

  const area: string[] = [`M ${px(dists[0]!)} ${py(terrain[0]!)}`];
  for (let i = 1; i < dists.length; i++) {
    area.push(`L ${px(dists[i]!)} ${py(terrain[i]!)}`);
  }
  const linePath = area.join(" ");
  const areaPath = `${linePath} L ${px(total)} ${H - 16} L ${px(dists[0]!)} ${H - 16} Z`;

  return (
    <section data-testid="elevation-profile" style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12 }}>
      <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Elevation profile</h2>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Elevation profile" style={{ background: "var(--bg-elev-2)", border: "1px solid var(--border)", borderRadius: 6, display: "block" }}>
        <path d={areaPath} fill="var(--grade-flat)" opacity="0.35" />
        <path d={linePath} fill="none" stroke="var(--grade-flat)" strokeWidth={1.5} />
      </svg>
      <p data-testid="elevation-stats" style={{ margin: "6px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
        {minE.toFixed(0)}–{maxE.toFixed(0)} m · {total.toFixed(2)} km
        {grades && ` · observed grades ${grades.minPct.toFixed(1)}% … +${grades.maxPct.toFixed(1)}% (terrain context only — P1 energy basis is flat)`}
      </p>
    </section>
  );
}

export interface RideDetailProps {
  ride: Ride;
  onBack?: () => void;
}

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

  const levelColor = LEVEL_COLOR[v.verdict.level] ?? "#333";
  const started = ride.startedAt.slice(0, 16).replace("T", " ");

  return (
    <main style={{ fontFamily: "var(--font-sans)", padding: "var(--s-6)", maxWidth: 760, margin: "0 auto" }}>
      {onBack && (
        <button type="button" data-testid="detail-back" onClick={onBack} style={{ marginBottom: 12 }}>
          ← Back to history
        </button>
      )}
      <h1 data-testid="detail-title">{RIDE_MODE_LABELS[ride.mode]} ride</h1>
      <p data-testid="detail-subtitle" style={{ color: "var(--text-muted)", margin: "0 0 16px" }}>
        {started} UTC · {ride.visibility} · sync: {ride.syncStatus}
      </p>

      <section data-testid="detail-verdict" style={{ border: `2px solid ${levelColor}`, borderRadius: 8, padding: 12, marginBottom: 16 }}>
        <h2 style={{ margin: "0 0 6px", fontSize: 16 }}>
          <span data-testid="detail-verdict-badge" style={{ color: levelColor }}>
            {v.verdict.badge}
          </span>{" "}
          <span style={{ fontWeight: 400, fontSize: 14, color: "var(--text-muted)" }}>
            · judged on {v.totalWh.toFixed(0)} Wh of {v.usableWh.toFixed(0)} Wh usable
          </span>
        </h2>
        <p data-testid="detail-verdict-text" style={{ margin: 0, fontSize: 14 }}>{v.verdict.text}</p>
        <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
          Board: {v.board.label}
          {v.board.source === "mode_default" && " (mode default — this ride saved no board config)"}
          {" · "}basis: flat profile (P1 stores no elevation profile; §12.4 DEM is P3)
        </p>
      </section>

      <section style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, marginBottom: 16 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Ride stats</h2>
        <dl style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, margin: 0, fontSize: 14 }}>
          <div><dt style={{ color: "var(--text-muted)" }}>Distance</dt><dd data-testid="detail-distance" style={{ margin: 0 }}>{(ride.distanceM / 1000).toFixed(2)} km</dd></div>
          <div><dt style={{ color: "var(--text-muted)" }}>Duration</dt><dd data-testid="detail-duration" style={{ margin: 0 }}>{Math.round(ride.durationS / 60)} min</dd></div>
          <div><dt style={{ color: "var(--text-muted)" }}>Avg speed</dt><dd data-testid="detail-avg" style={{ margin: 0 }}>{ride.avgSpeedKmh.toFixed(1)} km/h</dd></div>
          <div><dt style={{ color: "var(--text-muted)" }}>Max speed</dt><dd data-testid="detail-max" style={{ margin: 0 }}>{ride.maxSpeedKmh.toFixed(1)} km/h</dd></div>
          <div><dt style={{ color: "var(--text-muted)" }}>Elevation gain</dt><dd data-testid="detail-elev" style={{ margin: 0 }}>{ride.elevGainM.toFixed(0)} m{observedClimb !== null && <span style={{ color: "var(--warn)" }}> (+{observedClimb.toFixed(0)} m observed terrain)</span>}</dd></div>
          <div><dt style={{ color: "var(--text-muted)" }}>Energy</dt><dd data-testid="detail-wh" style={{ margin: 0 }}>{ride.batteryWhUsed.toFixed(1)} Wh</dd></div>
        </dl>
        <p
          data-testid="detail-parity"
          data-parity={match ? "match" : "mismatch"}
          style={{ margin: "10px 0 0", fontSize: 13, color: match ? "var(--ok)" : "var(--danger)" }}
        >
          {match
            ? "✓ Engine outputs identical to the save-time values — this verdict reproduces the one computed when the ride was saved."
            : "⚠ Recomputed engine outputs differ from the stored save-time values (a DEM-scored save cannot be re-derived in P1). Verdict shown against the stored Wh."}
        </p>
      </section>

      <div style={{ display: "grid", gap: 16 }}>
        <MapReplay ride={ride} />
        <ElevationProfile ride={ride} />
      </div>

      <section style={{ display: "flex", gap: 12, marginTop: 16 }}>
        <button type="button" data-testid="detail-export-json" onClick={onExportJson}>
          Export JSON
        </button>
        <button type="button" data-testid="detail-export-gpx" onClick={onExportGpx}>
          Export GPX
        </button>
      </section>

      <LegalFooter />
    </main>
  );
}
