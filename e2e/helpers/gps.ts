/**
 * Scripted-GPS helper for the record-screen E2E flows (wave-3b).
 *
 * Installs an `addInitScript` that replaces `navigator.geolocation`
 * wholesale with a deterministic synthetic feed:
 *
 *   1. a straight line of 1 Hz fixes at a steady ground speed,
 *   2. one deliberate > 100 m jump fix (the tracker must reject it as a jump,
 *      never count it as movement),
 *   3. more normal fixes afterwards.
 *
 * Timestamps are generated on a fixed arithmetic grid (startMs + n * interval)
 * so the tracker's stale gate can never fire from wall-clock jitter; the only
 * real-time component is the `setTimeout` cadence that gates when fixes arrive.
 */
import type { Page } from "@playwright/test";

export interface GpsStubOptions {
  originLat: number;
  originLon: number;
  /** Steady ground speed along the line, metres per second. */
  speedMps: number;
  /** Course over ground, degrees clockwise from north (0 north, 90 east). */
  headingDeg: number;
  /** Fix cadence. */
  intervalMs: number;
  /** Accuracy reported on each fix, metres. */
  accuracyM: number;
  /** Fix index (1-based) at which exactly one >100 m jump fix is delivered. */
  jumpFixIndex: number;
  /** Separation of the jump fix from the true line position, metres (north). */
  jumpMeters: number;
}

/** The shared scenario for the P1 record flow. */
export const RECORD_GPS_STUB: GpsStubOptions = {
  originLat: -33.9249,
  originLon: 18.4241,
  speedMps: 10,
  headingDeg: 90, // due east
  intervalMs: 1000,
  accuracyM: 5,
  jumpFixIndex: 8,
  jumpMeters: 500,
};

/**
 * A clean anchor feed for the continuous P1 flow (wave-3c): a straight, flat,
 * due-east line at exactly 25 km/h with NO jump fix — the shape the SPEC.md
 * regression anchor "flat, 25 km/h, 1 km → 14.5 Wh" assumes. Because segWh is
 * linear in distance at fixed grade/speed, the anchor is a distance-independent
 * oracle: 14.5 Wh per km at 25 km/h. `jumpFixIndex: 0` can never equal a
 * 1-based tick, so every fix is accepted and nothing is counted as a jump.
 */
export const ANCHOR_GPS_STUB: GpsStubOptions = {
  originLat: -33.9249,
  originLon: 18.4241,
  speedMps: 25 / 3.6, // 25 km/h
  headingDeg: 90, // due east
  intervalMs: 1000,
  accuracyM: 5,
  jumpFixIndex: 0, // never fires
  jumpMeters: 0,
};

/**
 * Ground-truth numbers implied by the stub, used for assertions:
 * the accepted path length equals speed * duration (the jump tick costs one
 * second of acceptance but the legs straddling it add up to the same 10 m/s),
 * i.e. the ride the tracker folds is the straight line, never the jump.
 */
export function expectedDistanceM(o: GpsStubOptions, durationS: number): number {
  return o.speedMps * durationS;
}

/* eslint-disable no-var */
function gpsStubBootstrap(o: GpsStubOptions): void {
  const PER_DEG_LAT = 111_320;
  const cosLat0 = Math.cos((o.originLat * Math.PI) / 180);
  const PER_DEG_LON = cosLat0 * PER_DEG_LAT;
  const rad = (o.headingDeg * Math.PI) / 180;
  const mPerSecNorth = Math.cos(rad) * o.speedMps;
  const mPerSecEast = Math.sin(rad) * o.speedMps;

  function positionFor(watchStartMs: number, n: number): GeolocationPosition {
    let northM = mPerSecNorth * n;
    let eastM = mPerSecEast * n;
    if (n === o.jumpFixIndex) {
      northM += o.jumpMeters; // straight north; guaranteed haversine > 100 m
    }
    const coords: GeolocationCoordinates = {
      accuracy: o.accuracyM,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      latitude: o.originLat + northM / PER_DEG_LAT,
      longitude: o.originLon + eastM / PER_DEG_LON,
      speed: null,
    };
    const pos: GeolocationPosition = {
      timestamp: watchStartMs + n * o.intervalMs,
      coords,
      toJSON: () => pos,
    };
    return pos;
  }

  interface Watch {
    startMs: number;
    timer: ReturnType<typeof setTimeout> | null;
    stopped: boolean;
  }
  const watches = new Map<number, Watch>();

  function emitTick(watch: Watch, success: GeolocationPositionCallback, n: number): void {
    if (watch.stopped) return;
    // Deterministic clock: every fix sits exactly `intervalMs` after the
    // previous one, so the 1 Hz throttler and the stale gate behave the same
    // on every machine and every run.
    success(positionFor(watch.startMs, n));
    if (watch.stopped) return;
    watch.timer = setTimeout(() => emitTick(watch, success, n + 1), o.intervalMs);
  }

  const geo: Geolocation = {
    getCurrentPosition(success, _error, _options): void {
      success(positionFor(Date.now(), 1));
    },
    watchPosition(success, _error, _options): number {
      const id = watches.size + Math.floor(Math.random() * 1_000_000) + 1;
      const watch: Watch = { startMs: Date.now(), timer: null, stopped: false };
      watches.set(id, watch);
      watch.timer = setTimeout(() => emitTick(watch, success, 1), o.intervalMs);
      return id;
    },
    clearWatch(id: number): void {
      const watch = watches.get(id);
      if (!watch) return;
      watch.stopped = true;
      if (watch.timer !== null) clearTimeout(watch.timer);
      watches.delete(id);
    },
  };

  Object.defineProperty(navigator, "geolocation", {
    value: geo,
    configurable: true,
    writable: false,
  });
}

/**
 * Install the stub on `page` so every document (including SPA revisits) gets
 * the scripted feed before any app code runs.
 */
export async function installGpsStub(page: Page, options: GpsStubOptions): Promise<void> {
  await page.addInitScript(gpsStubBootstrap, options);
}
