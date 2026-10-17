/**
 * P2 route-planning screen: geocode → route → elevation → score → verdict,
 * plus a draw-a-route mode. All map data comes from the same-origin geo proxy
 * (`/v1/geo/*`); keys and provider choice stay server-side. Physics is the
 * shared engine via `scorePlan`, so the verdict matches what a saved ride
 * would cost. Every route-showing surface carries the legal footer.
 */
import { useCallback, useMemo, useState } from "react";
import type { JSX } from "react";
import type { LatLon } from "@gradient/engine";
import { LegalFooter } from "../legal/index.js";
import { RIDE_MODES, RIDE_MODE_LABELS } from "../record/save.js";
import type { RideMode } from "../record/save.js";
import { fetchElevation, fetchRoute, geocodePlace } from "./client.js";
import type { GeocodeHit } from "./client.js";
import { classifyPlanError } from "./errors.js";
import type { PlanError } from "./errors.js";
import { addWaypoint, clearWaypoints, removeWaypoint } from "./draw.js";
import { scorePlan } from "./score.js";
import type { PlanScore } from "./score.js";

const GEO = { base: "" } as const;

/** Equirectangular view over greater Cape Town for the draw canvas. */
const BBOX = { minLon: 18.3, maxLon: 18.55, minLat: -34.15, maxLat: -33.8 };
const CANVAS_W = 480;
const CANVAS_H = 360;

function toXY([lat, lon]: LatLon): [number, number] {
  const x = ((lon - BBOX.minLon) / (BBOX.maxLon - BBOX.minLon)) * CANVAS_W;
  const y = ((BBOX.maxLat - lat) / (BBOX.maxLat - BBOX.minLat)) * CANVAS_H;
  return [x, y];
}

function fromXY(x: number, y: number): LatLon {
  const lon = BBOX.minLon + (x / CANVAS_W) * (BBOX.maxLon - BBOX.minLon);
  const lat = BBOX.maxLat - (y / CANVAS_H) * (BBOX.maxLat - BBOX.minLat);
  return [Math.round(lat * 1e7) / 1e7, Math.round(lon * 1e7) / 1e7];
}

type Phase = "idle" | "working" | "scored";

function fmt(n: number, digits = 1): string {
  return n.toFixed(digits);
}

export function PlanScreen(): JSX.Element {
  const [mode, setMode] = useState<RideMode>("eskate");
  const [from, setFrom] = useState("Sea Point");
  const [to, setTo] = useState("Camps Bay");
  const [fromHits, setFromHits] = useState<GeocodeHit[]>([]);
  const [toHits, setToHits] = useState<GeocodeHit[]>([]);
  const [fromSel, setFromSel] = useState<GeocodeHit | null>(null);
  const [toSel, setToSel] = useState<GeocodeHit | null>(null);
  const [draw, setDraw] = useState(false);
  const [drawn, setDrawn] = useState<LatLon[]>([]);
  const [drawFull, setDrawFull] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [score, setScore] = useState<PlanScore | null>(null);
  const [error, setError] = useState<PlanError | null>(null);

  const search = useCallback(
    async (q: string, which: "from" | "to"): Promise<void> => {
      setError(null);
      try {
        const hits = await geocodePlace(GEO, q);
        if (which === "from") setFromHits(hits);
        else setToHits(hits);
        if (hits.length === 0) {
          setError({ kind: "input", text: "No places found — try another search." });
        }
      } catch (e) {
        setError(classifyPlanError(e));
      }
    },
    [],
  );

  const plan = useCallback(async (): Promise<void> => {
    if (!fromSel || !toSel) {
      setError({ kind: "input", text: "Pick a start and a destination from the search results first." });
      return;
    }
    setPhase("working");
    setError(null);
    setScore(null);
    try {
      const waypoints: LatLon[] = [
        [fromSel.lat, fromSel.lon],
        [toSel.lat, toSel.lon],
      ];
      const route = await fetchRoute(GEO, waypoints);
      const elev = await fetchElevation(GEO, route.track);
      setScore(scorePlan(route.track, elev.elevM, mode));
      setPhase("scored");
    } catch (e) {
      setError(classifyPlanError(e));
      setPhase("idle");
    }
  }, [fromSel, toSel, mode]);

  const scoreDrawn = useCallback(async (): Promise<void> => {
    if (drawn.length < 2) {
      setError({ kind: "input", text: "Draw at least two points on the canvas first." });
      return;
    }
    setPhase("working");
    setError(null);
    setScore(null);
    try {
      const route = await fetchRoute(GEO, drawn);
      const elev = await fetchElevation(GEO, route.track);
      setScore(scorePlan(route.track, elev.elevM, mode));
      setPhase("scored");
    } catch (e) {
      setError(classifyPlanError(e));
      setPhase("idle");
    }
  }, [drawn, mode]);

  const onCanvasClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>): void => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
      const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
      const r = addWaypoint(drawn, fromXY(x, y));
      setDrawn(r.points);
      setDrawFull(r.rejected === "max");
    },
    [drawn],
  );

  const polyline = useMemo(
    () => drawn.map(toXY).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
    [drawn],
  );

  const verdictClass =
    score?.verdict.badge === "OK"
      ? "badge-success"
      : score?.verdict.badge === "Caution"
        ? "badge-warning"
        : "badge-error";

  return (
    <main className="container mx-auto max-w-2xl p-4">
      <h1 className="text-2xl font-bold mb-1">Plan a route</h1>
      <p className="text-base-content/60 mb-4">Search places, or draw on the canvas — scored by the shared engine.</p>

      <div className="card bg-base-200 shadow-sm mb-4">
        <div className="card-body py-3">
          <div className="flex flex-wrap gap-3 items-center">
            <label className="flex items-center gap-2 flex-1">
              <span className="text-sm text-base-content/60">Mode</span>
              <select className="select select-bordered flex-1" value={mode} onChange={(e) => setMode(e.target.value as RideMode)}>
                {RIDE_MODES.map((m) => (
                  <option key={m} value={m}>{RIDE_MODE_LABELS[m]}</option>
                ))}
              </select>
            </label>
            <button className="btn btn-ghost" data-testid="plan-draw-toggle" onClick={() => setDraw((d) => !d)}>
              {draw ? "Hide draw mode" : "Draw a route"}
            </button>
          </div>
        </div>
      </div>

      {!draw && (
        <div className="card bg-base-200 shadow-sm mb-4">
          <div className="card-body">
            <h2 className="card-title">Search route</h2>
            <div className="flex gap-2 mb-3">
              <input className="input input-bordered flex-1" data-testid="plan-from" aria-label="Start place" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Start, e.g. Sea Point" />
              <button className="btn btn-primary" data-testid="plan-search-from" onClick={() => void search(from, "from")}>Search</button>
            </div>
            {fromHits.length > 0 && (
              <ul className="menu bg-base-300 rounded-box mb-3">
                {fromHits.map((h, i) => (
                  <li key={`${h.lat},${h.lon}`}>
                    <button data-testid={`plan-from-result-${i}`} onClick={() => { setFromSel(h); setFromHits([]); }}>{h.displayName}</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2 mb-3">
              <input className="input input-bordered flex-1" data-testid="plan-to" aria-label="Destination place" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Destination, e.g. Camps Bay" />
              <button className="btn btn-primary" data-testid="plan-search-to" onClick={() => void search(to, "to")}>Search</button>
            </div>
            {toHits.length > 0 && (
              <ul className="menu bg-base-300 rounded-box mb-3">
                {toHits.map((h, i) => (
                  <li key={`${h.lat},${h.lon}`}>
                    <button data-testid={`plan-to-result-${i}`} onClick={() => { setToSel(h); setToHits([]); }}>{h.displayName}</button>
                  </li>
                ))}
              </ul>
            )}
            <p data-testid="plan-waypoints" className="text-sm text-base-content/60 mb-3">
              {fromSel ? `From: ${fromSel.displayName}` : "From: —"} · {toSel ? `To: ${toSel.displayName}` : "To: —"}
            </p>
            <button className="btn btn-primary w-full" data-testid="plan-plan-button" onClick={() => void plan()} disabled={phase === "working"}>
              {phase === "working" ? "Planning…" : "Plan route"}
            </button>
          </div>
        </div>
      )}

      {draw && (
        <div className="card bg-base-200 shadow-sm mb-4">
          <div className="card-body">
            <h2 className="card-title">Draw a route</h2>
            <p className="text-sm text-base-content/60">Click the canvas to add waypoints in order.</p>
            <svg
              data-testid="plan-draw-canvas"
              viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
              width={CANVAS_W}
              height={CANVAS_H}
              className="border border-base-300 rounded-lg cursor-crosshair max-w-full bg-base-300"
              onClick={onCanvasClick}
            >
              {polyline && <polyline points={polyline} fill="none" stroke="oklch(var(--p))" strokeWidth={3} />}
              {drawn.map((p, i) => {
                const [x, y] = toXY(p);
                return <circle key={i} cx={x} cy={y} r={5} fill={i === 0 ? "oklch(var(--su))" : "oklch(var(--p))"} />;
              })}
            </svg>
            <p data-testid="plan-draw-count" className="text-sm text-base-content/60 my-2">
              {drawn.length} waypoint{drawn.length === 1 ? "" : "s"}
            </p>
            {drawFull && <p className="text-sm text-warning">Waypoint limit reached (25) — remove one to keep drawing.</p>}
            <div className="flex gap-2">
              <button className="btn btn-primary" data-testid="plan-draw-score" onClick={() => void scoreDrawn()} disabled={phase === "working"}>
                {phase === "working" ? "Scoring…" : "Score drawn route"}
              </button>
              <button className="btn btn-ghost" data-testid="plan-draw-clear" onClick={() => { setDrawn(clearWaypoints()); setDrawFull(false); }}>
                Clear
              </button>
              {drawn.length > 0 && (
                <button className="btn btn-ghost" data-testid="plan-draw-undo" onClick={() => setDrawn((d) => removeWaypoint(d, d.length - 1))}>
                  Undo
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" data-testid="plan-error" className="alert alert-error mb-4">
          <span data-testid={error.kind === "provider" ? "plan-provider-error" : "plan-input-error"}>
            {error.text}
          </span>
        </div>
      )}

      {score && (
        <div data-testid="plan-score" className="card bg-base-200 shadow-sm mb-4">
          <div className="card-body">
            <h2 className="card-title">Score</h2>
            <div className="stats stats-vertical sm:stats-horizontal shadow bg-base-300 w-full">
              <div className="stat">
                <div className="stat-title">Distance</div>
                <div className="stat-value font-mono-nums" data-testid="plan-distance">{fmt(score.distanceM / 1000, 2)} km</div>
              </div>
              <div className="stat">
                <div className="stat-title">Climb</div>
                <div className="stat-value font-mono-nums" data-testid="plan-climb">{fmt(score.climbM, 0)} m</div>
              </div>
              <div className="stat">
                <div className="stat-title">Energy</div>
                <div className="stat-value font-mono-nums" data-testid="plan-energy">{fmt(score.totalWh, 1)} Wh</div>
              </div>
              <div className="stat">
                <div className="stat-title">Verdict</div>
                <div className="stat-value" data-testid="plan-verdict">
                  <span className={`badge ${verdictClass} badge-lg`}>{score.verdict.badge}</span>
                  <span className="ml-2 text-sm text-base-content/60"> — {score.verdict.text}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <LegalFooter />
    </main>
  );
}
