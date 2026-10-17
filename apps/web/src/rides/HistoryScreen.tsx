/**
 * Ride history list (WO-P1-A2): every row shows date, mode, distance, speeds
 * and energy; the DOM is windowed so it holds at most `MAX_DOM_ROWS` (20)
 * rows whatever the ride count (acceptance), proven in `list-dom.test.ts`
 * with 150- and 500-ride sets at several scroll positions.
 *
 * `RideListWindow` is the presentational half (pure props, SSR-renderable for
 * the DOM-count assertion); `HistoryScreen` wires it to a real scroll box.
 */
import { useMemo, useState } from "react";
import type { JSX } from "react";
import { RIDE_MODE_LABELS } from "../record/save.js";
import { historyTotals } from "./seed.js";
import { DEFAULT_ROW_H, virtualWindow } from "./virtual-window.js";
import type { VirtualWindow } from "./virtual-window.js";
import type { Ride } from "./types.js";

/** Fixed viewport height of the scroll box (matches the row-height tuning). */
export const HISTORY_VIEWPORT_H = 560;

function fmtKm(m: number): string {
  return `${(m / 1000).toFixed(2)} km`;
}
function fmtWh(wh: number): string {
  return `${wh.toFixed(1)} Wh`;
}
/** Deterministic UTC label — no locale drift between machines/tests. */
export function rideDayLabel(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export interface RideRowProps {
  ride: Ride;
  index: number;
  top: number;
  onSelect?: ((ride: Ride) => void) | undefined;
}

export function RideRow({ ride, index, top, onSelect }: RideRowProps): JSX.Element {
  return (
    <button
      type="button"
      data-ride-row=""
      data-ride-index={index}
      data-ride-id={ride.id}
      onClick={() => onSelect?.(ride)}
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        height: DEFAULT_ROW_H - 4,
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "0 16px",
        textAlign: "left",
        fontFamily: "var(--font-sans)",
        fontSize: "var(--text-sm)",
        background: index % 2 === 0 ? "var(--bg-elev)" : "var(--bg-elev-2)",
        border: "1px solid var(--border)",
        borderRadius: "var(--r-md)",
        cursor: onSelect ? "pointer" : "default",
        color: "var(--text)",
      }}
    >
      <span data-ride-date="" style={{ minWidth: 150, color: "var(--text-muted)" }}>
        {rideDayLabel(ride.startedAt)}
      </span>
      <span data-ride-mode="" style={{ minWidth: 80 }}>
        {RIDE_MODE_LABELS[ride.mode]}
      </span>
      <span data-ride-distance="" style={{ minWidth: 80, fontFamily: "var(--font-mono)", fontWeight: 600 }}>
        {fmtKm(ride.distanceM)}
      </span>
      <span data-ride-speeds="" style={{ minWidth: 140, color: "var(--text-muted)", fontSize: "var(--text-xs)" }}>
        avg {ride.avgSpeedKmh.toFixed(1)} · max {ride.maxSpeedKmh.toFixed(1)} km/h
      </span>
      <span data-ride-wh="" style={{ minWidth: 80, fontFamily: "var(--font-mono)" }}>
        {fmtWh(ride.batteryWhUsed)}
      </span>
    </button>
  );
}

export interface RideListWindowProps {
  rides: Ride[];
  window: VirtualWindow;
  rowH?: number | undefined;
  onSelect?: ((ride: Ride) => void) | undefined;
}

/** Absolutely-positioned rows inside a full-height spacer. */
export function RideListWindow({ rides, window: vw, rowH = DEFAULT_ROW_H, onSelect }: RideListWindowProps): JSX.Element {
  const rows: JSX.Element[] = [];
  for (let i = vw.start; i < vw.end; i++) {
    const ride = rides[i];
    if (!ride) continue;
    rows.push(<RideRow key={ride.id} ride={ride} index={i} top={i * rowH} onSelect={onSelect} />);
  }
  return (
    <div data-testid="ride-list-window" data-window-start={vw.start} data-window-end={vw.end} style={{ position: "relative", height: vw.totalH }}>
      {rows}
    </div>
  );
}

export interface HistoryScreenProps {
  rides: Ride[];
  onSelect?: (ride: Ride) => void;
  title?: string;
  notice?: string | null;
  loading?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  viewportH?: number;
}

export function HistoryScreen({
  rides,
  onSelect,
  title = "Ride history",
  notice,
  loading = false,
  hasMore = false,
  onLoadMore,
  viewportH = HISTORY_VIEWPORT_H,
}: HistoryScreenProps): JSX.Element {
  const [scrollTop, setScrollTop] = useState(0);
  const totals = useMemo(() => historyTotals(rides), [rides]);
  const vw = useMemo(
    () => virtualWindow({ total: rides.length, rowH: DEFAULT_ROW_H, viewportH, scrollTop }),
    [rides.length, viewportH, scrollTop],
  );

  return (
    <main className="g-container">
      <h1 data-testid="history-title" style={{ margin: 0, fontSize: "var(--text-2xl)", fontWeight: 700 }}>{title}</h1>
      <p data-testid="history-totals" style={{ color: "var(--text-muted)", margin: "var(--s-1) 0 var(--s-4)" }}>
        {totals.count} rides · {fmtKm(totals.distanceM)} · {fmtWh(totals.wh)}
      </p>
      {notice && (
        <p data-testid="history-notice" style={{ color: "var(--warn)", fontSize: "var(--text-sm)", marginBottom: "var(--s-3)" }}>
          {notice}
        </p>
      )}
      <div
        data-testid="history-scroll"
        style={{ height: viewportH, overflowY: "auto", border: "1px solid var(--border)", borderRadius: "var(--r-lg)", padding: "var(--s-1)", background: "var(--bg-elev)" }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {rides.length === 0 ? (
          <p style={{ padding: "var(--s-4)", color: "var(--text-muted)" }}>{loading ? "Loading rides…" : "No rides yet."}</p>
        ) : (
          <RideListWindow rides={rides} window={vw} onSelect={onSelect} />
        )}
      </div>
      {hasMore && (
        <button className="g-btn g-btn--ghost" type="button" disabled={loading} onClick={onLoadMore} style={{ marginTop: "var(--s-3)" }}>
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </main>
  );
}
