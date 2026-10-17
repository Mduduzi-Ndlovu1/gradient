/**
 * Ride exports (WO-P1-A2): JSON and GPX.
 *
 * JSON rides out in the api's own wire shape (`schema: gradient.ride-export
 * .v1`), so a downloaded file can be diffed against `GET /v1/rides/:id` and —
 * once an import path exists — replayed into `POST /v1/rides` without
 * reshaping. It also carries the recomputed engine block (metrics + verdict)
 * so the file is self-describing about what the engine said.
 *
 * GPX 1.1: one `<trk>` per ride, one `<trkseg>`, `<trkpt>` per raw 1 Hz sample
 * with `ele` when the sample carries the optional 4th slot and `time` derived
 * from `started_at` + tSeconds. Rides without raw tracks degrade to the
 * downsampled `track` with no `ele`/`time` — the file stays valid, and it
 * never invents data it does not have.
 */
import type { RideMetrics } from "./recompute.js";
import type { RideBoard, RideVerdict } from "./verdict.js";
import type { Ride } from "./types.js";

export const RIDE_EXPORT_SCHEMA = "gradient.ride-export.v1";

/** The ride in the api's snake_case wire shape (round-trips into POST /v1/rides). */
export function rideToWire(ride: Ride): Record<string, unknown> {
  return {
    id: ride.id,
    user_id: ride.userId,
    device_id: ride.deviceId,
    mode: ride.mode,
    started_at: ride.startedAt,
    finished_at: ride.finishedAt,
    duration_s: ride.durationS,
    distance_m: ride.distanceM,
    elev_gain_m: ride.elevGainM,
    max_speed_kmh: ride.maxSpeedKmh,
    avg_speed_kmh: ride.avgSpeedKmh,
    battery_wh_used: ride.batteryWhUsed,
    board_config: ride.boardConfig,
    track: ride.track.map(([lat, lon]) => [lat, lon]),
    raw_track: ride.rawTrack ? ride.rawTrack.map((s) => [...s]) : null,
    visibility: ride.visibility,
    sync_status: ride.syncStatus,
    created_at: ride.createdAt,
    updated_at: ride.updatedAt,
  };
}

export interface RideExportExtras {
  metrics: RideMetrics;
  verdict: RideVerdict;
}

export interface RideExportFile {
  schema: string;
  exported_at: string;
  ride: Record<string, unknown>;
  engine: {
    basis: string;
    recomputed: RideMetrics;
    board: RideBoard;
    verdict_level: string;
    verdict_badge: string;
    verdict_text: string;
  };
}

export function rideToExport(ride: Ride, extras: RideExportExtras, exportedAt: string): RideExportFile {
  return {
    schema: RIDE_EXPORT_SCHEMA,
    exported_at: exportedAt,
    ride: rideToWire(ride),
    engine: {
      basis: "flat_profile (P1 stores no elevation profile; §12.4 is P3)",
      recomputed: extras.metrics,
      board: extras.verdict.board,
      verdict_level: extras.verdict.verdict.level,
      verdict_badge: extras.verdict.verdict.badge,
      verdict_text: extras.verdict.verdict.text,
    },
  };
}

export function rideToJson(ride: Ride, extras: RideExportExtras, exportedAt: string): string {
  return JSON.stringify(rideToExport(ride, extras, exportedAt), null, 2);
}

function xmlEscape(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function isoAt(startedAt: string, tSeconds: number): string | null {
  const startMs = Date.parse(startedAt);
  if (!Number.isFinite(startMs)) return null;
  return new Date(startMs + Math.round(tSeconds * 1000)).toISOString();
}

/** A filesystem-safe export filename stem, e.g. `gradient-eskate-2026-10-17`. */
export function exportFilename(ride: Ride): string {
  const day = ride.startedAt.slice(0, 10);
  const safeMode = ride.mode.replace(/[^a-z0-9]/gi, "");
  return `gradient-${safeMode}-${day}-${ride.id.slice(0, 8)}`;
}

/** GPX 1.1 document for one ride. */
export function rideToGpx(ride: Ride): string {
  const name = `Gradient ${ride.mode} ride ${ride.startedAt.slice(0, 16).replace("T", " ")}`;
  const boardLabel = typeof ride.boardConfig.label === "string" ? ride.boardConfig.label : "default board";
  const desc = `mode=${ride.mode} board=${boardLabel} wh=${ride.batteryWhUsed.toFixed(1)} visibility=${ride.visibility}`;
  const pts: string[] = [];
  const raw = ride.rawTrack;
  if (raw && raw.length > 0) {
    for (const s of raw) {
      const ele = s[3];
      const time = isoAt(ride.startedAt, s[2]);
      let line = `      <trkpt lat="${s[0]}" lon="${s[1]}">`;
      if (typeof ele === "number") line += `<ele>${ele.toFixed(1)}</ele>`;
      if (time) line += `<time>${time}</time>`;
      line += "</trkpt>";
      pts.push(line);
    }
  } else {
    for (const [lat, lon] of ride.track) {
      pts.push(`      <trkpt lat="${lat}" lon="${lon}"></trkpt>`);
    }
  }
  const seg = pts.length > 0 ? `    <trkseg>\n${pts.join("\n")}\n    </trkseg>\n` : "";
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="gradient (WO-P1-A2)" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata>`,
    `    <name>${xmlEscape(name)}</name>`,
    `    <desc>${xmlEscape(desc)}</desc>`,
    `    <time>${xmlEscape(ride.startedAt)}</time>`,
    `  </metadata>`,
    `  <trk>`,
    `    <name>${xmlEscape(name)}</name>`,
    `    <type>${xmlEscape(ride.mode)}</type>`,
    seg + `  </trk>`,
    `</gpx>`,
    ``,
  ].join("\n");
}

/**
 * Trigger a browser download. DOM-only (the engine package purity rule does
 * not apply here — this is the web app layer); kept out of the pure modules so
 * tests never need a DOM.
 */
export function downloadTextFile(filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
