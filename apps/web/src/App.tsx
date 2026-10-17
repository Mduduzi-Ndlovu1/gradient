import { useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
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
import { LegalFooter } from "./legal/index.js";

const LINE: LatLon[] = [
  [-33.9249, 18.4241],
  [-33.9159, 18.4241],
  [-33.9069, 18.4241],
];
const ELEV = [10, 30, 50];

type Tab = "engine" | "record" | "rides" | "plan";

function EngineCheck({ onNavigate }: { onNavigate: (t: Tab) => void }): JSX.Element {
  const mode = MODES["eskate"]!;
  const board = mode.boards[0]!;
  const { capWh, climbLimit, brakeLimit } = parseBoardValue(board.value);
  const usableWh = capWh * mode.phys.usable;
  const mass = RIDER_KIT_KG + mode.phys.vehicleKg;

  const { cum, totalWh, totalClimb } = scoreRoute(LINE, ELEV, mass);
  const distKm = cum[cum.length - 1]! / 1000;
  const segs = routeSegments(LINE, cumulative(LINE), LINE, ELEV, cum);
  const verdict = verdictFor(segs, totalWh, usableWh, climbLimit, brakeLimit, mode);

  const verdictClass =
    verdict.badge === "OK" ? "badge-success" : verdict.badge === "Caution" ? "badge-warning" : "badge-error";

  return (
    <main className="container mx-auto max-w-2xl p-4">
      <div className="card bg-base-200 shadow-sm mb-4">
        <div className="card-body">
          <h1 className="text-2xl font-bold">Gradient</h1>
          <p className="text-base-content/60 mb-4">Will my battery survive this hill?</p>
          <h2 className="text-xs uppercase tracking-widest text-base-content/50 mb-2">Engine check · synthetic 2 km / 40 m</h2>
          <div className="stats stats-horizontal shadow bg-base-300 w-full">
            <div className="stat">
              <div className="stat-title">Board</div>
              <div className="stat-value text-base">{board.label}</div>
            </div>
            <div className="stat">
              <div className="stat-title">Distance</div>
              <div className="stat-value">{distKm.toFixed(2)} km</div>
            </div>
            <div className="stat">
              <div className="stat-title">Climb</div>
              <div className="stat-value">{totalClimb.toFixed(0)} m</div>
            </div>
            <div className="stat">
              <div className="stat-title">Energy</div>
              <div className="stat-value">{totalWh.toFixed(1)} Wh</div>
            </div>
          </div>
          <div className="flex items-center gap-3 mt-4">
            <span className={`badge ${verdictClass} badge-lg`}>{verdict.badge}</span>
            <span className="text-sm text-base-content/60">{verdict.text}</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button className="btn btn-primary" onClick={() => onNavigate("record")}>Record a ride</button>
        <button className="btn btn-ghost" onClick={() => onNavigate("plan")}>Plan a route</button>
      </div>
      <LegalFooter />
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

const TABS: { id: Tab; label: string; testid?: string }[] = [
  { id: "engine", label: "Home" },
  { id: "record", label: "Record" },
  { id: "plan", label: "Plan", testid: "tab-plan" },
  { id: "rides", label: "Rides", testid: "tab-rides" },
];

export function App(): JSX.Element {
  const [tab, setTab] = useState<Tab>("engine");
  const mainRef = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (!mainRef.current) return;
    gsap.fromTo(mainRef.current, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
  }, { scope: mainRef, dependencies: [tab] });

  return (
    <div className="min-h-screen bg-base-100 text-base-content pb-16 md:pb-0 md:pl-16">
      <div ref={mainRef} className="pb-4">
        {tab === "engine" && <EngineCheck onNavigate={setTab} />}
        {tab === "plan" && <PlanScreen />}
        {tab === "record" && <RecordScreen />}
        {tab === "rides" && <RidesTab />}
      </div>
      <nav className="btm-nav md:fixed md:left-0 md:top-0 md:bottom-0 md:w-16 md:flex-col md:border-r md:border-base-300" aria-label="Primary">
        {TABS.map((t) => (
          <button
            key={t.id}
            data-testid={t.testid}
            className={tab === t.id ? "active" : ""}
            onClick={() => setTab(t.id)}
          >
            <span className="btm-nav-label">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
