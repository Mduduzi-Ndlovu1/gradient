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

  const statusClass =
    phase === "recording" ? "g-status-pill g-status-pill--recording" : "g-status-pill";

  return (
    <main className="g-container">
      <h1 style={{ margin: 0, fontSize: "var(--text-2xl)", fontWeight: 700 }}>Record ride</h1>
      <p style={{ color: "var(--text-muted)", margin: "var(--s-1) 0 var(--s-4)" }}>
        Micromobility ride recorder — 1 Hz GPS.
      </p>

      <section className="g-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--s-3)" }}>
          <h2 style={{ margin: 0 }}>Live stats</h2>
          <span className={statusClass}>
            <span className="dot" />
            <span data-testid="record-phase">{phase}</span>
          </span>
        </div>
        <div className="g-stat-grid">
          <div className="g-stat"><dt>Elapsed</dt><dd data-testid="record-elapsed">{fmt(liveElapsedS, "s", 0)}</dd></div>
          <div className="g-stat"><dt>Distance</dt><dd data-testid="record-distance">{fmt(summary.distanceM / 1000, "km")}</dd></div>
          <div className="g-stat"><dt>Avg speed</dt><dd data-testid="record-avg-speed">{fmt(summary.avgSpeedKmh, "km/h")}</dd></div>
          <div className="g-stat"><dt>Max speed</dt><dd data-testid="record-max-speed">{fmt(summary.maxSpeedKmh, "km/h")}</dd></div>
          <div className="g-stat"><dt>Accepted fixes</dt><dd>{summary.points}</dd></div>
          <div className="g-stat" title="Jumps / fast / stale rejected">
            <dt>Rejected (j/f/s)</dt>
            <dd data-testid="record-rejects">
              {summary.rejected.jump} / {summary.rejected.fast} / {summary.rejected.stale}
            </dd>
          </div>
        </div>
        <div style={{ marginTop: "var(--s-3)", fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>
          Last fix accuracy: {lastAccuracyM === null ? "—" : fmt(lastAccuracyM, "m")}
        </div>
      </section>

      <section className="g-card" style={{ padding: "var(--s-4)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "var(--s-3)" }}>
          <span style={{ fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>Mode</span>
          <select
            className="g-input"
            style={{ width: "auto", flex: 1 }}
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

      {gpsError && (
        <div className="g-banner g-banner--error" role="alert" data-testid="record-gps-error">
          GPS error ({gpsError.code}): {gpsError.message}
        </div>
      )}

      <div className="g-btn-bar">
        {phase !== "recording" && (
          <button className="g-btn g-btn--primary" onClick={start}>
            {phase === "idle" ? "Record" : "Record new ride"}
          </button>
        )}
        {phase === "recording" && (
          <button className="g-btn g-btn--danger" onClick={stop}>
            Stop
          </button>
        )}
        {phase === "stopped" && (
          <>
            <button
              className="g-btn g-btn--primary"
              disabled={!savable || saving}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save ride"}
            </button>
            <button className="g-btn g-btn--ghost" onClick={reset}>
              Discard
            </button>
          </>
        )}
      </div>

      {result && <p data-testid="record-save-result" style={{ marginTop: "var(--s-3)", color: "var(--text-muted)" }}>{result}</p>}
      {sync.pending > 0 && (
        <p data-testid="record-offline-pending" className="g-status-pill" style={{ marginTop: "var(--s-2)" }}>
          {sync.pending} ride{sync.pending === 1 ? "" : "s"} waiting to sync
          {sync.syncing ? " — syncing…" : ""}
        </p>
      )}
      {sync.lastSyncedRideIds.length > 0 && (
        <p data-testid="record-sync-result" style={{ marginTop: "var(--s-2)", color: "var(--accent)" }}>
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
