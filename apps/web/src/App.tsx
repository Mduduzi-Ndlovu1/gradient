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
    verdict.badge === "OK" ? "g-badge--ok" : verdict.badge === "Caution" ? "g-badge--caution" : "g-badge--stop";

  return (
    <main className="g-container">
      <section className="g-card">
        <h1 style={{ margin: 0, fontSize: "var(--text-2xl)", fontWeight: 700 }}>Gradient</h1>
        <p style={{ color: "var(--text-muted)", margin: "var(--s-1) 0 var(--s-4)" }}>
          Will my battery survive this hill?
        </p>
        <h2 className="g-section-title">Engine check · synthetic 2 km / 40 m</h2>
        <div className="g-stat-grid">
          <div className="g-stat"><dt>Board</dt><dd style={{ fontSize: "var(--text-base)" }}>{board.label}</dd></div>
          <div className="g-stat"><dt>Distance</dt><dd>{distKm.toFixed(2)} km</dd></div>
          <div className="g-stat"><dt>Climb</dt><dd>{totalClimb.toFixed(0)} m</dd></div>
          <div className="g-stat"><dt>Energy</dt><dd>{totalWh.toFixed(1)} Wh</dd></div>
        </div>
        <div style={{ marginTop: "var(--s-4)", display: "flex", alignItems: "center", gap: "var(--s-3)" }}>
          <span className={`g-badge ${verdictClass}`}>{verdict.badge}</span>
          <span style={{ color: "var(--text-muted)", fontSize: "var(--text-sm)" }}>{verdict.text}</span>
        </div>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--s-3)" }}>
        <button className="g-btn g-btn--primary" onClick={() => onNavigate("record")}>
          Record a ride
        </button>
        <button className="g-btn g-btn--ghost" onClick={() => onNavigate("plan")}>
          Plan a route
        </button>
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
  return (
    <div className="g-app">
      <div className="g-main">
        {tab === "engine" && <EngineCheck onNavigate={setTab} />}
        {tab === "plan" && <PlanScreen />}
        {tab === "record" && <RecordScreen />}
        {tab === "rides" && <RidesTab />}
      </div>
      <nav className="g-tabbar" aria-label="Primary">
        {TABS.map((t) => (
          <button
            key={t.id}
            data-testid={t.testid}
            className={tab === t.id ? "active" : ""}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
