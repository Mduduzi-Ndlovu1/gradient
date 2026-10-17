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
        fontFamily: "system-ui, sans-serif",
        fontSize: 14,
        background: index % 2 === 0 ? "#fafafa" : "#fff",
        border: "1px solid #e2e2e2",
        borderRadius: 6,
        cursor: onSelect ? "pointer" : "default",
      }}
    >
      <span data-ride-date="" style={{ minWidth: 150 }}>
        {rideDayLabel(ride.startedAt)}
      </span>
      <span data-ride-mode="" style={{ minWidth: 80 }}>
        {RIDE_MODE_LABELS[ride.mode]}
      </span>
      <span data-ride-distance="" style={{ minWidth: 80 }}>
        {fmtKm(ride.distanceM)}
      </span>
      <span data-ride-speeds="" style={{ minWidth: 140 }}>
        avg {ride.avgSpeedKmh.toFixed(1)} · max {ride.maxSpeedKmh.toFixed(1)} km/h
      </span>
      <span data-ride-wh="" style={{ minWidth: 80 }}>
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
  /** Shown under the header (demo/API state, loading, errors). */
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
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 24, maxWidth: 760 }}>
      <h1 data-testid="history-title">{title}</h1>
      <p data-testid="history-totals">
        {totals.count} rides · {fmtKm(totals.distanceM)} · {fmtWh(totals.wh)}
      </p>
      {notice && (
        <p data-testid="history-notice" style={{ color: "#7a5b00" }}>
          {notice}
        </p>
      )}
      <div
        data-testid="history-scroll"
        style={{ height: viewportH, overflowY: "auto", border: "1px solid #ddd", borderRadius: 8, padding: 4 }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {rides.length === 0 ? (
          <p style={{ padding: 16, color: "#666" }}>{loading ? "Loading rides…" : "No rides yet."}</p>
        ) : (
          <RideListWindow rides={rides} window={vw} onSelect={onSelect} />
        )}
      </div>
      {hasMore && (
        <button type="button" disabled={loading} onClick={onLoadMore} style={{ marginTop: 12 }}>
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </main>
  );
}
