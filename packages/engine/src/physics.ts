/**
 * Energy physics. Ported verbatim from the prototype (`index.html` segWh).
 * Canonical text: SPEC.md "The physics model". Do not "simplify".
 */
import { MODES } from "./modes.js";
import type { PhysParams } from "./modes.js";

/** Standard gravity, m/s². */
export const G = 9.81;
/** Air density, kg/m³. */
export const RHO = 1.2;

/**
 * Wh consumed over one segment.
 * @param distance metres
 * @param grade fraction (0.06 = 6%)
 * @param mass rider + kit + vehicle, kg
 * @param vKmh speed; defaults to the mode's cruise speed
 * @param P physics params; defaults to e-skate (keeps the SPEC regression
 *   cases callable as `segWh(1000, 0, 116.8, 25)`)
 */
export function segWh(
  distance: number,
  grade: number,
  mass: number,
  vKmh?: number,
  P?: PhysParams,
): number {
  const p: PhysParams = P ?? MODES["eskate"]!.phys;
  const v = (vKmh ?? p.speed) / 3.6;
  const fRoll = p.crr * mass * G;
  const fAir = 0.5 * RHO * p.cda * v * v;
  const fGrav = mass * G * Math.sin(Math.atan(grade));
  const f = Math.max(0, fRoll + fAir + fGrav); // clamped: no regen credited
  return (f * distance) / p.eff / 3600;
}
