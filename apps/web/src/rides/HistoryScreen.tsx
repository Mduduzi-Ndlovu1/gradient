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
      className={`absolute left-0 right-0 flex items-center gap-4 px-4 text-sm rounded-lg border border-base-300 cursor-pointer text-left ${index % 2 === 0 ? "bg-base-200" : "bg-base-300"}`}
      style={{ top, height: DEFAULT_ROW_H - 4 }}
    >
      <span data-ride-date="" className="min-w-[150px] text-base-content/60">
        {rideDayLabel(ride.startedAt)}
      </span>
      <span data-ride-mode="" className="min-w-[80px]">
        {RIDE_MODE_LABELS[ride.mode]}
      </span>
      <span data-ride-distance="" className="min-w-[80px] font-mono-nums font-semibold">
        {fmtKm(ride.distanceM)}
      </span>
      <span data-ride-speeds="" className="min-w-[140px] text-xs text-base-content/60">
        avg {ride.avgSpeedKmh.toFixed(1)} · max {ride.maxSpeedKmh.toFixed(1)} km/h
      </span>
      <span data-ride-wh="" className="min-w-[80px] font-mono-nums">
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
    <main className="container mx-auto max-w-3xl p-4">
      <h1 data-testid="history-title" className="text-2xl font-bold mb-1">{title}</h1>
      <p data-testid="history-totals" className="text-base-content/60 mb-4">
        {totals.count} rides · {fmtKm(totals.distanceM)} · {fmtWh(totals.wh)}
      </p>
      {notice && (
        <p data-testid="history-notice" className="text-warning text-sm mb-3">{notice}</p>
      )}
      <div
        data-testid="history-scroll"
        className="border border-base-300 rounded-lg bg-base-200"
        style={{ height: viewportH, overflowY: "auto", padding: 4 }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        {rides.length === 0 ? (
          <p className="p-4 text-base-content/60">{loading ? "Loading rides…" : "No rides yet."}</p>
        ) : (
          <RideListWindow rides={rides} window={vw} onSelect={onSelect} />
        )}
      </div>
      {hasMore && (
        <button className="btn btn-ghost mt-3" type="button" disabled={loading} onClick={onLoadMore}>
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </main>
  );
}
