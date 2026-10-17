/**
 * Auto-sync hook (P2): flush the op-queue with zero manual steps. Runs once
 * on mount when the browser reports online, again on every `online` event,
 * and exposes the pending count + last outcome for the record screen.
 */
import { useCallback, useEffect, useState } from "react";
import type { OpStore } from "./backends.js";
import { flushQueue } from "./queue.js";
import type { FlushResult, Poster } from "./queue.js";

export interface OfflineSyncState {
  pending: number;
  syncing: boolean;
  lastSyncedRideIds: string[];
  lastError: string | null;
}

export function useOfflineSync(store: OpStore, poster: Poster): OfflineSyncState & { flushNow: () => Promise<FlushResult> } {
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedRideIds, setLastSyncedRideIds] = useState<string[]>([]);
  const [lastError, setLastError] = useState<string | null>(null);

  const flushNow = useCallback(async (): Promise<FlushResult> => {
    setSyncing(true);
    try {
      const out = await flushQueue(store, poster);
      setPending(await store.count());
      setLastSyncedRideIds(out.rideIds);
      setLastError(out.errors.length > 0 ? out.errors.map((e) => e.message).join("; ") : null);
      return out;
    } finally {
      setSyncing(false);
      setPending(await store.count());
    }
  }, [store, poster]);

  useEffect(() => {
    let cancelled = false;
    void store.count().then((n) => {
      if (!cancelled) setPending(n);
    });
    if (typeof navigator !== "undefined" && navigator.onLine === false) return () => {};
    void flushNow();
    const onOnline = (): void => {
      void flushNow();
    };
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
    };
  }, [store, flushNow]);

  return { pending, syncing, lastSyncedRideIds, lastError, flushNow };
}
