/**
 * Ride verdict for the detail screen (WO-P1-A2).
 *
 * The verdict is anchored to the engine outputs the server computed when the
 * ride was saved: `totalWh` is the ride's stored `battery_wh_used`, and the
 * segment grades come from the same flat profile the server scored against
 * (the P1 store keeps no elevation profile — see recompute.ts). That is what
 * makes "the verdict shown at save" reproducible: same inputs, same engine
 * (`verdictFor`, verbatim from the prototype), same output — pinned by
 * `parity.test.ts` against the server's own module.
 *
 * Board resolution: P1's record screen sends an empty `board_config`, so the
 * verdict falls back to the mode's first board preset and says so. A
 * `board_config` carrying either `value: "Wh|climb|brake"` (the engine's
 * preset encoding) or explicit numeric `capWh`/`climbLimit`/`brakeLimit`
 * wins over the fallback.
 */
import {
  MODES,
  cumulative,
  parseBoardValue,
  routeSegments,
  verdictFor,
} from "@gradient/engine";
import type { TransportMode, Verdict } from "@gradient/engine";
import type { Ride } from "./types.js";
import { ENGINE_MODE_KEY, recomputeFromRide } from "./recompute.js";
import type { RideMetrics } from "./recompute.js";

export interface RideBoard {
  label: string;
  capWh: number;
  climbLimit: number;
  brakeLimit: number;
  source: "board_config" | "mode_default";
}

function numberOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** The board a ride's verdict is judged against. */
export function boardForRide(ride: Ride, mode: TransportMode): RideBoard {
  const cfg = ride.boardConfig;
  const presetLabel = mode.boards[0]?.label ?? mode.label;
  const preset = mode.boards[0] ? parseBoardValue(mode.boards[0].value) : { capWh: 0, climbLimit: 0, brakeLimit: 0 };

  if (typeof cfg.value === "string") {
    try {
      const p = parseBoardValue(cfg.value);
      return {
        label: typeof cfg.label === "string" ? cfg.label : presetLabel,
        capWh: p.capWh,
        climbLimit: p.climbLimit,
        brakeLimit: p.brakeLimit,
        source: "board_config",
      };
    } catch {
      // fall through to the numeric form / default
    }
  }
  if (typeof cfg.capWh === "number" || typeof cfg.climbLimit === "number" || typeof cfg.brakeLimit === "number") {
    return {
      label: typeof cfg.label === "string" ? cfg.label : presetLabel,
      capWh: numberOr(cfg.capWh, preset.capWh),
      climbLimit: numberOr(cfg.climbLimit, preset.climbLimit),
      brakeLimit: numberOr(cfg.brakeLimit, preset.brakeLimit),
      source: "board_config",
    };
  }
  return { label: presetLabel, ...preset, source: "mode_default" };
}

export interface RideVerdict {
  verdict: Verdict;
  board: RideBoard;
  mode: TransportMode;
  usableWh: number;
  /** The Wh figure the verdict was judged on (stored save-time engine output). */
  totalWh: number;
  /** Always the save-time basis in P1 (flat profile); documented, not hidden. */
  basis: "flat_profile";
}

export function rideVerdict(ride: Ride, metrics?: RideMetrics): RideVerdict {
  const m = metrics ?? recomputeFromRide(ride);
  const mode = MODES[ENGINE_MODE_KEY[ride.mode]];
  if (!mode) throw new Error(`Unknown ride mode: ${ride.mode}`);
  const board = boardForRide(ride, mode);
  const usableWh = board.capWh * mode.phys.usable;

  const elev = ride.track.map(() => 0);
  const cum = cumulative(ride.track);
  const segs = routeSegments(ride.track, cum, ride.track, elev, cum);
  const verdict = verdictFor(segs, m.batteryWhUsed, usableWh, board.climbLimit, board.brakeLimit, mode);

  return { verdict, board, mode, usableWh, totalWh: m.batteryWhUsed, basis: "flat_profile" };
}

/**
 * Worst observed grade (%) from a ride's recorded terrain, when it has any.
 * Informational context for the elevation chart — in P1 the energy/verdict
 * basis stays flat (no stored profile), so this is labelled "observed", not
 * fed into the engine pass.
 */
export function observedGradePct(elev: number[], dists: number[]): { minPct: number; maxPct: number } | null {
  if (elev.length < 2 || dists.length !== elev.length) return null;
  let minPct = 0;
  let maxPct = 0;
  for (let i = 1; i < elev.length; i++) {
    const d = Math.max(1, dists[i]! - dists[i - 1]!);
    const pct = ((elev[i]! - elev[i - 1]!) / d) * 100;
    if (pct < minPct) minPct = pct;
    if (pct > maxPct) maxPct = pct;
  }
  return { minPct, maxPct };
}
