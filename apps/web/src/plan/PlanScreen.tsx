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
      ? "g-badge--ok"
      : score?.verdict.badge === "Caution"
        ? "g-badge--caution"
        : "g-badge--stop";

  return (
    <main className="g-container">
      <h1 style={{ margin: 0, fontSize: "var(--text-2xl)", fontWeight: 700 }}>Plan a route</h1>
      <p style={{ color: "var(--text-muted)", margin: "var(--s-1) 0 var(--s-4)" }}>
        Search places, or draw on the canvas — scored by the shared engine.
      </p>

      <section className="g-card" style={{ padding: "var(--s-4)" }}>
        <div style={{ display: "flex", gap: "var(--s-3)", alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "var(--s-2)", flex: 1 }}>
            <span style={{ fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>Mode</span>
            <select className="g-input" style={{ flex: 1 }} value={mode} onChange={(e) => setMode(e.target.value as RideMode)}>
              {RIDE_MODES.map((m) => (
                <option key={m} value={m}>
                  {RIDE_MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
          <button className="g-btn g-btn--ghost" data-testid="plan-draw-toggle" onClick={() => setDraw((d) => !d)}>
            {draw ? "Hide draw mode" : "Draw a route"}
          </button>
        </div>
      </section>

      {!draw && (
        <section className="g-card">
          <h2>Search route</h2>
          <div style={{ display: "flex", gap: "var(--s-2)", marginBottom: "var(--s-3)" }}>
            <input
              className="g-input"
              data-testid="plan-from"
              aria-label="Start place"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="Start, e.g. Sea Point"
            />
            <button className="g-btn g-btn--primary" data-testid="plan-search-from" onClick={() => void search(from, "from")}>
              Search
            </button>
          </div>
          {fromHits.length > 0 && (
            <ul style={{ listStyle: "none", padding: 0, margin: "0 0 var(--s-3)" }}>
              {fromHits.map((h, i) => (
                <li key={`${h.lat},${h.lon}`} style={{ marginBottom: "var(--s-1)" }}>
                  <button
                    className="g-btn g-btn--ghost"
                    style={{ width: "100%", justifyContent: "flex-start" }}
                    data-testid={`plan-from-result-${i}`}
                    onClick={() => {
                      setFromSel(h);
                      setFromHits([]);
                    }}
                  >
                    {h.displayName}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div style={{ display: "flex", gap: "var(--s-2)", marginBottom: "var(--s-3)" }}>
            <input
              className="g-input"
              data-testid="plan-to"
              aria-label="Destination place"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="Destination, e.g. Camps Bay"
            />
            <button className="g-btn g-btn--primary" data-testid="plan-search-to" onClick={() => void search(to, "to")}>
              Search
            </button>
          </div>
          {toHits.length > 0 && (
            <ul style={{ listStyle: "none", padding: 0, margin: "0 0 var(--s-3)" }}>
              {toHits.map((h, i) => (
                <li key={`${h.lat},${h.lon}`} style={{ marginBottom: "var(--s-1)" }}>
                  <button
                    className="g-btn g-btn--ghost"
                    style={{ width: "100%", justifyContent: "flex-start" }}
                    data-testid={`plan-to-result-${i}`}
                    onClick={() => {
                      setToSel(h);
                      setToHits([]);
                    }}
                  >
                    {h.displayName}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p data-testid="plan-waypoints" style={{ color: "var(--text-muted)", fontSize: "var(--text-sm)", margin: "0 0 var(--s-3)" }}>
            {fromSel ? `From: ${fromSel.displayName}` : "From: —"} ·{" "}
            {toSel ? `To: ${toSel.displayName}` : "To: —"}
          </p>
          <button
            className="g-btn g-btn--primary"
            style={{ width: "100%" }}
            data-testid="plan-plan-button"
            onClick={() => void plan()}
            disabled={phase === "working"}
          >
            {phase === "working" ? "Planning…" : "Plan route"}
          </button>
        </section>
      )}

      {draw && (
        <section className="g-card">
          <h2>Draw a route</h2>
          <p style={{ color: "var(--text-muted)", fontSize: "var(--text-sm)" }}>Click the canvas to add waypoints in order.</p>
          <svg
            data-testid="plan-draw-canvas"
            viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
            width={CANVAS_W}
            height={CANVAS_H}
            style={{ border: "1px solid var(--border)", borderRadius: "var(--r-md)", cursor: "crosshair", maxWidth: "100%", background: "var(--bg-elev-2)" }}
            onClick={onCanvasClick}
          >
            {polyline && <polyline points={polyline} fill="none" stroke="var(--accent)" strokeWidth={3} />}
            {drawn.map((p, i) => {
              const [x, y] = toXY(p);
              return <circle key={i} cx={x} cy={y} r={5} fill={i === 0 ? "var(--grade-flat)" : "var(--accent)"} />;
            })}
          </svg>
          <p data-testid="plan-draw-count" style={{ color: "var(--text-muted)", fontSize: "var(--text-sm)", margin: "var(--s-2) 0" }}>
            {drawn.length} waypoint{drawn.length === 1 ? "" : "s"}
          </p>
          {drawFull && <p style={{ color: "var(--warn)", fontSize: "var(--text-sm)" }}>Waypoint limit reached (25) — remove one to keep drawing.</p>}
          <div style={{ display: "flex", gap: "var(--s-2)" }}>
            <button className="g-btn g-btn--primary" data-testid="plan-draw-score" onClick={() => void scoreDrawn()} disabled={phase === "working"}>
              {phase === "working" ? "Scoring…" : "Score drawn route"}
            </button>
            <button className="g-btn g-btn--ghost" data-testid="plan-draw-clear" onClick={() => { setDrawn(clearWaypoints()); setDrawFull(false); }}>
              Clear
            </button>
            {drawn.length > 0 && (
              <button className="g-btn g-btn--ghost" data-testid="plan-draw-undo" onClick={() => setDrawn((d) => removeWaypoint(d, d.length - 1))}>
                Undo
              </button>
            )}
          </div>
        </section>
      )}

      {error && (
        <div role="alert" data-testid="plan-error" className="g-banner g-banner--error">
          <span data-testid={error.kind === "provider" ? "plan-provider-error" : "plan-input-error"}>
            {error.text}
          </span>
        </div>
      )}

      {score && (
        <section data-testid="plan-score" className="g-card" style={{ marginTop: "var(--s-4)" }}>
          <h2>Score</h2>
          <div className="g-stat-grid">
            <div className="g-stat"><dt>Distance</dt><dd data-testid="plan-distance">{fmt(score.distanceM / 1000, 2)} km</dd></div>
            <div className="g-stat"><dt>Climb</dt><dd data-testid="plan-climb">{fmt(score.climbM, 0)} m</dd></div>
            <div className="g-stat"><dt>Energy</dt><dd data-testid="plan-energy">{fmt(score.totalWh, 1)} Wh</dd></div>
            <div className="g-stat">
              <dt>Verdict</dt>
              <dd data-testid="plan-verdict">
                <span className={`g-badge ${verdictClass}`}>{score.verdict.badge}</span>
                <span style={{ marginLeft: "var(--s-2)", fontSize: "var(--text-sm)", color: "var(--text-muted)" }}> — {score.verdict.text}</span>
              </dd>
            </div>
          </div>
        </section>
      )}

      <LegalFooter />
    </main>
  );
}
