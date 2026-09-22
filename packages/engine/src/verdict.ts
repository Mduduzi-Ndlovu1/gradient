/**
 * Route verdicts. Ported verbatim from the prototype (`index.html`
 * verdictFor). Pure — takes the mode explicitly instead of reading a global.
 */
import { MODES } from "./modes.js";
import type { TransportMode } from "./modes.js";
import type { RouteSeg } from "./geometry.js";

export type VerdictLevel = "stop" | "caution" | "ok";

export interface Verdict {
  level: VerdictLevel;
  badge: string;
  text: string;
}

export function verdictFor(
  segs: RouteSeg[],
  totalWh: number,
  usableWh: number,
  climbLimit: number,
  brakeLimit: number,
  mode?: TransportMode,
): Verdict {
  const m: TransportMode = mode ?? MODES["eskate"]!;
  const worstDescent = Math.min(0, ...segs.map((s) => s.grade));
  const worstClimb = Math.max(0, ...segs.map((s) => s.grade));
  const kcal = (wh: number): string => (wh * 0.86).toFixed(0);

  if (Math.abs(worstDescent) >= brakeLimit) {
    return {
      level: "stop",
      badge: "Stop",
      text: `This route drops at up to ${Math.abs(worstDescent).toFixed(0)}%, past this ${m.unit}'s ${brakeLimit}% braking limit. ${m.brakeNote}`,
    };
  }
  if (totalWh > usableWh) {
    return {
      level: "stop",
      badge: "Stop",
      text: m.human
        ? `Estimated effort (${kcal(totalWh)} kcal) is beyond a comfortable day's output (${kcal(usableWh)} kcal). Shorten the route or plan a proper food stop.`
        : `Estimated energy use (${totalWh.toFixed(0)} Wh) exceeds this ${m.unit}'s usable capacity (${usableWh.toFixed(0)} Wh). You will not make this distance on one charge.`,
    };
  }
  if (worstClimb >= climbLimit) {
    return {
      level: "caution",
      badge: "Caution",
      text: `Peak climb of ${worstClimb.toFixed(0)}% is at or beyond this ${m.unit}'s rated climb limit (${climbLimit}%). ${m.climbNote}`,
    };
  }
  if (totalWh > usableWh * 0.7) {
    return {
      level: "caution",
      badge: "Caution",
      text: m.human
        ? `This route burns ${((totalWh / usableWh) * 100).toFixed(0)}% of a comfortable day's effort one way. Fine as a single leg, heavy as a round trip.`
        : `This route uses ${((totalWh / usableWh) * 100).toFixed(0)}% of usable battery one way. Fine for a single leg, tight for a round trip without charging in between.`,
    };
  }
  return {
    level: "ok",
    badge: "OK",
    text: m.human
      ? `Comfortably within a day's effort and within this ${m.unit}'s climb and braking limits — ${kcal(totalWh)} kcal, ${((totalWh / usableWh) * 100).toFixed(0)}% of the day's budget.`
      : `Comfortably within range and within this ${m.unit}'s climb and braking limits — ${totalWh.toFixed(0)} Wh, ${((totalWh / usableWh) * 100).toFixed(0)}% of usable battery.`,
  };
}
