/**
 * Phase 0 shell. Proves the browser shares @gradient/engine verbatim with the
 * future api: a synthetic 2 km / 40 m-climb route is scored live and the
 * verdict rendered. The full route-planning port lands next (PLAN.md §17).
 *
 * WO-P1-A2 adds the Rides tab: history list (windowed) + ride detail (map
 * replay, elevation profile, engine verdict, JSON/GPX export). Without a web
 * login surface (P1), it shows the seeded demo rides and says so; pointing it
 * at a signed-in api is a one-line change (`useRideHistory`).
 */
import { useMemo, useState } from "react";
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
import { RecordScreen } from "./record/index.js";
import { PlanScreen } from "./plan/index.js";
import { HistoryScreen, RideDetail, generateSeededRides, useRideHistory } from "./rides/index.js";
import type { Ride } from "./rides/index.js";

const LINE: LatLon[] = [
  [-33.9249, 18.4241],
  [-33.9159, 18.4241], // ~1 km north
  [-33.9069, 18.4241], // ~2 km north
];
const ELEV = [10, 30, 50]; // 40 m of climbing

function EngineCheck(): JSX.Element {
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

function RidesTab(): JSX.Element {
  const demo = useMemo(() => generateSeededRides(), []);
  const history = useRideHistory({ api: { base: "" }, demo });
  const [selected, setSelected] = useState<Ride | null>(null);

  if (selected) {
    return <RideDetail ride={selected} onBack={() => setSelected(null)} />;
  }
  return (
    <HistoryScreen
      rides={history.rides}
      onSelect={setSelected}
      title={history.origin === "api" ? "Ride history" : "Ride history (seeded demo rides)"}
      notice={history.notice}
      loading={history.loading}
      hasMore={history.hasMore}
      onLoadMore={history.loadMore}
    />
  );
}

export function App(): JSX.Element {
  const [tab, setTab] = useState<"engine" | "record" | "rides" | "plan">("engine");
  return (
    <>
      <nav style={{ display: "flex", gap: 12, padding: "12px 24px 0" }}>
        <button onClick={() => setTab("engine")} disabled={tab === "engine"}>
          Plan check
        </button>
        <button data-testid="tab-plan" onClick={() => setTab("plan")} disabled={tab === "plan"}>
          Plan
        </button>
        <button onClick={() => setTab("record")} disabled={tab === "record"}>
          Record
        </button>
        <button data-testid="tab-rides" onClick={() => setTab("rides")} disabled={tab === "rides"}>
          Rides
        </button>
      </nav>
      {tab === "engine" && <EngineCheck />}
      {tab === "plan" && <PlanScreen />}
      {tab === "record" && <RecordScreen />}
      {tab === "rides" && <RidesTab />}
    </>
  );
}
