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

const API_PATHS = { base: "", post: "/v1/rides" } as const; // same origin in prod; proxy in dev

function fmt(m: number, unit: string, digits = 1): string {
  return `${m.toFixed(digits)} ${unit}`;
}

export function RecordScreen(): JSX.Element {
  const { phase, state, liveElapsedS, gpsError, lastAccuracyM, start, stop, reset } = useRecord();
  const [mode, setMode] = useState<RideMode>("eskate");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  // P2 offline: finished rides that cannot reach the api wait in an IndexedDB
  // op-queue and sync on reconnect with zero manual steps.
  const opStore = useMemo(() => createOpStore(), []);
  const poster = useMemo(() => makeRidePoster(API_PATHS), []);
  const sync = useOfflineSync(opStore, poster);

  const summary = useMemo(() => rideSummary(state), [state]);
  const savable = useMemo(() => isSavable(state), [state]);

  const queueOffline = useCallback(
    async (payload: SavePayload): Promise<void> => {
      await enqueueRide(opStore, payload);
      setResult("Queued offline — will sync automatically.");
      // Recount now; if the network is actually back this also syncs.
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
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 24, maxWidth: 560 }}>
      <h1>Record ride</h1>
      <p>Micromobility ride recorder — 1 Hz GPS, WO-P1-A1.</p>

      <section style={{ display: "flex", gap: 24, alignItems: "baseline", margin: "12px 0" }}>
        <label>
          Mode:{" "}
          <select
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
      </section>

      <section style={{ border: "1px solid #ccc", borderRadius: 8, padding: 16 }}>
        <h2>Live stats</h2>
        <dl>
          <div>
            <dt>Status</dt>
            <dd data-testid="record-phase">{phase}</dd>
          </div>
          <div>
            <dt>Elapsed</dt>
            <dd data-testid="record-elapsed">{fmt(liveElapsedS, "s", 0)}</dd>
          </div>
          <div>
            <dt>Distance</dt>
            <dd data-testid="record-distance">{fmt(summary.distanceM / 1000, "km")}</dd>
          </div>
          <div>
            <dt>Avg speed</dt>
            <dd data-testid="record-avg-speed">{fmt(summary.avgSpeedKmh, "km/h")}</dd>
          </div>
          <div>
            <dt>Max speed</dt>
            <dd data-testid="record-max-speed">{fmt(summary.maxSpeedKmh, "km/h")}</dd>
          </div>
          <div>
            <dt>Accepted fixes</dt>
            <dd>{summary.points}</dd>
          </div>
          <div title="Jumps: >100 m displacements rejected as bad fixes, never counted as movement">
            <dt>Rejected (jump / fast / stale)</dt>
            <dd data-testid="record-rejects">
              {summary.rejected.jump} / {summary.rejected.fast} / {summary.rejected.stale}
            </dd>
          </div>
          <div>
            <dt>Last fix accuracy</dt>
            <dd>{lastAccuracyM === null ? "—" : fmt(lastAccuracyM, "m")}</dd>
          </div>
        </dl>
      </section>

      {gpsError && (
        <p style={{ color: "crimson" }} role="alert" data-testid="record-gps-error">
          GPS error ({gpsError.code}): {gpsError.message}
        </p>
      )}

      <section style={{ display: "flex", gap: 12, margin: "16px 0" }}>
        {phase !== "recording" && (
          <button onClick={start}>{phase === "idle" ? "Record" : "Record new ride"}</button>
        )}
        {phase === "recording" && <button onClick={stop}>Stop</button>}
        {phase === "stopped" && (
          <button disabled={!savable || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save ride"}
          </button>
        )}
        {phase === "stopped" && (
          <button onClick={reset}>Discard</button>
        )}
      </section>

      {result && <p data-testid="record-save-result">{result}</p>}
      {sync.pending > 0 && (
        <p data-testid="record-offline-pending">
          {sync.pending} ride{sync.pending === 1 ? "" : "s"} waiting to sync
          {sync.syncing ? " — syncing…" : ""}
        </p>
      )}
      {sync.lastSyncedRideIds.length > 0 && (
        <p data-testid="record-sync-result">Synced — ride {sync.lastSyncedRideIds[sync.lastSyncedRideIds.length - 1]}</p>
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
