/**
 * Ride history state (WO-P1-A2): loads pages from the api when a session can
 * see one, falls back to the seeded demo rides when it cannot (P1 web has no
 * login surface yet — the fallback is explicit and visible, not silent).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RidesApiError, fetchRidesPage } from "./api.js";
import type { RidesApi } from "./api.js";
import type { Ride } from "./types.js";

export interface RideHistorySource {
  api?: RidesApi;
  /** Seeded rides used when no api is configured or the request fails. */
  demo?: Ride[];
}

export interface RideHistoryState {
  rides: Ride[];
  loading: boolean;
  /** Set when the api failed and demo rides are shown instead. */
  notice: string | null;
  origin: "api" | "demo";
  hasMore: boolean;
  loadMore: () => void;
}

const PAGE_SIZE = 100;

export function useRideHistory(source: RideHistorySource): RideHistoryState {
  const { api, demo } = source;
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [origin, setOrigin] = useState<"api" | "demo">(api ? "api" : "demo");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const started = useRef(false);

  const toDemo = useCallback(
    (reason: string | null) => {
      setOrigin("demo");
      setRides(demo ?? []);
      setNextCursor(null);
      setNotice(reason);
      setLoading(false);
    },
    [demo],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!api) {
      toDemo(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchRidesPage(api, { limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return;
        setOrigin("api");
        setRides(page.items);
        setNextCursor(page.nextCursor);
        setNotice(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const reason =
          err instanceof RidesApiError
            ? `Rides API unreachable (${err.code}); showing seeded demo rides.`
            : `Rides API unreachable; showing seeded demo rides.`;
        toDemo(reason);
      });
    return () => {
      cancelled = true;
    };
  }, [api, toDemo]);

  const loadMore = useCallback(() => {
    if (!api || !nextCursor) return;
    setLoading(true);
    fetchRidesPage(api, { limit: PAGE_SIZE, cursor: nextCursor })
      .then((page) => {
        setRides((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...page.items.filter((r) => !seen.has(r.id))];
        });
        setNextCursor(page.nextCursor);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setNotice(err instanceof RidesApiError ? `Load more failed: ${err.code}` : "Load more failed.");
        setLoading(false);
      });
  }, [api, nextCursor]);

  return { rides, loading, notice, origin, hasMore: nextCursor !== null, loadMore };
}
