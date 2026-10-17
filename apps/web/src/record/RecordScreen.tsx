/**
 * Record screen (WO-P1-A1): start/stop a 1 Hz GPS recording, show live
 * derived stats, save the finished ride to the API (POST /v1/rides).
 */
import { useCallback, useMemo, useState } from "react";
import type { JSX } from "react";
import { createOpStore, enqueueRide, makeRidePoster, useOfflineSync } from "../offline/index.js";
import { useRecord } from "./use-record.js";
import {
  RIDE_MODE_LABELS,
  RIDE_MODES,
  buildSavePayload,
  isSavable,
  rideSummary,
  saveRide,
} from "./save.js";
import type { RideMode, SavePayload } from "./save.js";

const API_PATHS = { base: "", post: "/v1/rides" } as const;

function fmt(m: number, unit: string, digits = 1): string {
  return `${m.toFixed(digits)} ${unit}`;
}

export function RecordScreen(): JSX.Element {
  const { phase, state, liveElapsedS, gpsError, lastAccuracyM, start, stop, reset } = useRecord();
  const [mode, setMode] = useState<RideMode>("eskate");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const opStore = useMemo(() => createOpStore(), []);
  const poster = useMemo(() => makeRidePoster(API_PATHS), []);
  const sync = useOfflineSync(opStore, poster);

  const summary = useMemo(() => rideSummary(state), [state]);
  const savable = useMemo(() => isSavable(state), [state]);

  const queueOffline = useCallback(
    async (payload: SavePayload): Promise<void> => {
      await enqueueRide(opStore, payload);
      setResult("Queued offline — will sync automatically.");
      await sync.flushNow();
    },
    [opStore, sync],
  );

  const save = useCallback(async (): Promise<void> => {
    if (!isSavable(state)) return;
    const deviceId = getOrCreateDeviceId();
    const payload = buildSavePayload(state, deviceId, mode);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      await queueOffline(payload);
      return;
    }
    setSaving(true);
    setResult(null);
    try {
      const outcome = await saveRide(payload, API_PATHS);
      if (outcome.ok) {
        setResult(`Saved — ride ${outcome.rideId}`);
        reset();
      } else if (outcome.message.startsWith("Network error")) {
        await queueOffline(payload);
      } else {
        setResult(outcome.message);
      }
    } finally {
      setSaving(false);
    }
  }, [state, mode, reset, queueOffline]);

  return (
    <main className="container mx-auto max-w-2xl p-4">
      <h1 className="text-2xl font-bold mb-1">Record ride</h1>
      <p className="text-base-content/60 mb-4">Micromobility ride recorder — 1 Hz GPS.</p>

      <div className="card bg-base-200 shadow-sm mb-4">
        <div className="card-body">
          <div className="flex justify-between items-center mb-3">
            <h2 className="card-title">Live stats</h2>
            <span className={`badge ${phase === "recording" ? "badge-success animate-pulse" : phase === "stopped" ? "badge-warning" : "badge-ghost"}`}>
              <span data-testid="record-phase">{phase}</span>
            </span>
          </div>
          <div className="stats stats-vertical sm:stats-horizontal shadow bg-base-300 w-full">
            <div className="stat">
              <div className="stat-title">Elapsed</div>
              <div className="stat-value font-mono-nums" data-testid="record-elapsed">{fmt(liveElapsedS, "s", 0)}</div>
            </div>
            <div className="stat">
              <div className="stat-title">Distance</div>
              <div className="stat-value font-mono-nums" data-testid="record-distance">{fmt(summary.distanceM / 1000, "km")}</div>
            </div>
            <div className="stat">
              <div className="stat-title">Avg speed</div>
              <div className="stat-value font-mono-nums" data-testid="record-avg-speed">{fmt(summary.avgSpeedKmh, "km/h")}</div>
            </div>
            <div className="stat">
              <div className="stat-title">Max speed</div>
              <div className="stat-value font-mono-nums" data-testid="record-max-speed">{fmt(summary.maxSpeedKmh, "km/h")}</div>
            </div>
            <div className="stat">
              <div className="stat-title">Accepted fixes</div>
              <div className="stat-value font-mono-nums">{summary.points}</div>
            </div>
            <div className="stat">
              <div className="stat-title">Rejected (j/f/s)</div>
              <div className="stat-value font-mono-nums" data-testid="record-rejects">
                {summary.rejected.jump} / {summary.rejected.fast} / {summary.rejected.stale}
              </div>
            </div>
          </div>
          <div className="text-sm text-base-content/60 mt-3">
            Last fix accuracy: {lastAccuracyM === null ? "—" : fmt(lastAccuracyM, "m")}
          </div>
        </div>
      </div>

      <div className="card bg-base-200 shadow-sm mb-4">
        <div className="card-body py-3">
          <label className="flex items-center gap-3">
            <span className="text-sm text-base-content/60">Mode</span>
            <select
              className="select select-bordered flex-1"
              value={mode}
              onChange={(e) => setMode(e.target.value as RideMode)}
              disabled={phase === "recording"}
            >
              {RIDE_MODES.map((m) => (
                <option key={m} value={m}>
                  {RIDE_MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {gpsError && (
        <div className="alert alert-error mb-4" role="alert" data-testid="record-gps-error">
          <span>GPS error ({gpsError.code}): {gpsError.message}</span>
        </div>
      )}

      <div className="flex gap-2 sticky bottom-16 md:bottom-0 bg-base-100 py-3">
        {phase !== "recording" && (
          <button className="btn btn-primary flex-1" onClick={start}>
            {phase === "idle" ? "Record" : "Record new ride"}
          </button>
        )}
        {phase === "recording" && (
          <button className="btn btn-error flex-1" onClick={stop}>
            Stop
          </button>
        )}
        {phase === "stopped" && (
          <>
            <button
              className="btn btn-primary flex-1"
              disabled={!savable || saving}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save ride"}
            </button>
            <button className="btn btn-ghost" onClick={reset}>
              Discard
            </button>
          </>
        )}
      </div>

      {result && <p data-testid="record-save-result" className="text-base-content/60 mt-3">{result}</p>}
      {sync.pending > 0 && (
        <div data-testid="record-offline-pending" className="badge badge-warning gap-2 mt-2">
          {sync.pending} ride{sync.pending === 1 ? "" : "s"} waiting to sync
          {sync.syncing ? " — syncing…" : ""}
        </div>
      )}
      {sync.lastSyncedRideIds.length > 0 && (
        <p data-testid="record-sync-result" className="text-success mt-2">
          Synced — ride {sync.lastSyncedRideIds[sync.lastSyncedRideIds.length - 1]}
        </p>
      )}
    </main>
  );
}

function getOrCreateDeviceId(): string {
  const key = "gradient:device_id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const fresh = window.crypto.randomUUID();
  window.localStorage.setItem(key, fresh);
  return fresh;
}

export type { SavePayload };
