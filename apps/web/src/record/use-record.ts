/**
 * React hook driving the record-state machine from the 1 Hz geolocation
 * stream (WO-P1-A1). Ride detail lives entirely in the TrackerState; only
 * genuine fix events (and a 1 s elapsed ticker) re-render the screen.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { acceptFix, elapsedS, initialTrackerState } from "./tracker.js";
import type { Fix, TrackerState } from "./tracker.js";
import { GPS_ERROR_TEXT, watchLocation1Hz } from "./watch.js";
import type { GpsErrorCode } from "./watch.js";

export type RecordPhase = "idle" | "recording" | "stopped";

export interface RecordHook {
  phase: RecordPhase;
  state: TrackerState;
  /** Seconds since the ride window started. */
  liveElapsedS: number;
  gpsError: { code: GpsErrorCode; message: string } | null;
  lastAccuracyM: number | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
}

export function useRecord(): RecordHook {
  const [phase, setPhase] = useState<RecordPhase>("idle");
  const [state, setState] = useState<TrackerState>(initialTrackerState);
  const [gpsError, setGpsError] = useState<{ code: GpsErrorCode; message: string } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const stopWatchRef = useRef<(() => void) | null>(null);

  // 1 s ticker so the on-screen clock moves between radio fixes.
  useEffect(() => {
    if (phase !== "recording") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    setNowMs(Date.now());
    return () => window.clearInterval(id);
  }, [phase]);

  const start = useCallback((): void => {
    stopWatchRef.current?.();
    setGpsError(null);
    setState(initialTrackerState()); // a fresh ride per press of Record
    setPhase("recording");
    stopWatchRef.current = watchLocation1Hz(
      (fix: Fix) => setState((s) => acceptFix(s, fix)),
      (code, message) => setGpsError({ code, message }),
    );
  }, []);

  const stop = useCallback((): void => {
    stopWatchRef.current?.();
    stopWatchRef.current = null;
    setPhase("stopped");
  }, []);

  const reset = useCallback((): void => {
    stopWatchRef.current?.();
    stopWatchRef.current = null;
    setPhase("idle");
    setState(initialTrackerState());
    setGpsError(null);
  }, []);

  // Detach the watch if the component unmounts mid-recording.
  useEffect(() => () => stopWatchRef.current?.(), []);

  const liveElapsedS =
    phase === "recording" && state.startedAtMs !== null
      ? Math.max(0, (nowMs - state.startedAtMs) / 1000)
      : elapsedS(state);

  const lastAccuracyM = state.samples[state.samples.length - 1]?.accuracyM ?? null;

  return { phase, state, liveElapsedS, gpsError, lastAccuracyM, start, stop, reset };
}

export function gpsErrorLabel(code: GpsErrorCode): string {
  return GPS_ERROR_TEXT[code] ?? code;
}
