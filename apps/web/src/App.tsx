/**
 * Phase 0 shell. Proves the browser shares @gradient/engine verbatim with the
 * future api: a synthetic 2 km / 40 m-climb route is scored live and the
 * verdict rendered. The full route-planning port lands next (PLAN.md §17).
 */
import type { JSX } from "react";
import {
  MODES,
  RIDER_KIT_KG,
  cumulative,
  parseBoardValue,
  routeSegments,
  scoreRoute,
  verdictFor,
} from "@gradient/engine";
import type { LatLon } from "@gradient/engine";

const LINE: LatLon[] = [
  [-33.9249, 18.4241],
  [-33.9159, 18.4241], // ~1 km north
  [-33.9069, 18.4241], // ~2 km north
];
const ELEV = [10, 30, 50]; // 40 m of climbing

export function App(): JSX.Element {
  const mode = MODES["eskate"]!;
  const board = mode.boards[0]!;
  const { capWh, climbLimit, brakeLimit } = parseBoardValue(board.value);
  const usableWh = capWh * mode.phys.usable;
  const mass = RIDER_KIT_KG + mode.phys.vehicleKg;

  const { cum, totalWh, totalClimb } = scoreRoute(LINE, ELEV, mass);
  const distKm = cum[cum.length - 1]! / 1000;
  const segs = routeSegments(LINE, cumulative(LINE), LINE, ELEV, cum);
  const verdict = verdictFor(segs, totalWh, usableWh, climbLimit, brakeLimit, mode);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 24, maxWidth: 560 }}>
      <h1>Gradient</h1>
      <p>Micromobility route lab — climb / brake / range. Web shell, Phase 0.</p>
      <section style={{ border: "1px solid #ccc", borderRadius: 8, padding: 16 }}>
        <h2>Engine check (synthetic 2 km / 40 m route)</h2>
        <dl>
          <div>
            <dt>Board</dt>
            <dd>{board.label}</dd>
          </div>
          <div>
            <dt>Distance</dt>
            <dd>{distKm.toFixed(2)} km</dd>
          </div>
          <div>
            <dt>Climb</dt>
            <dd>{totalClimb.toFixed(0)} m</dd>
          </div>
          <div>
            <dt>Energy</dt>
            <dd>
              {totalWh.toFixed(1)} Wh ({((totalWh / usableWh) * 100).toFixed(0)}% of usable)
            </dd>
          </div>
          <div>
            <dt>Verdict</dt>
            <dd>
              <strong>{verdict.badge}</strong> — {verdict.text}
            </dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
