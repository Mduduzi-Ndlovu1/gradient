/**
 * Transport modes and board presets.
 * Ported verbatim from the prototype (`index.html` MODES + RIDER_KIT_KG).
 * Pure data + types only — no DOM, no I/O (PLAN.md §11).
 */
export interface PhysParams {
  /** drag area, m² */
  cda: number;
  /** rolling-resistance coefficient */
  crr: number;
  /** drivetrain (or muscular) efficiency, 0..1 */
  eff: number;
  /** usable share of nameplate capacity, 0..1 */
  usable: number;
  /** cruise speed, km/h */
  speed: number;
  /** vehicle mass, kg */
  vehicleKg: number;
}

export interface BoardPreset {
  label: string;
  /** "Wh|climbLimitPct|brakeLimitPct" */
  value: string;
}

export interface TransportMode {
  label: string;
  tag: string;
  group: "electric" | "human";
  unit: string;
  human?: boolean;
  climbNote: string;
  brakeNote: string;
  phys: PhysParams;
  boards: BoardPreset[];
}

/** Rider + kit mass in kg; vehicle mass comes from the active mode. */
export const RIDER_KIT_KG = 110;

export const MODES: Record<string, TransportMode> = {
  eskate: {
    label: "E-skate",
    tag: "Boards that grind uphill, brakes that fear downhill",
    group: "electric",
    unit: "board",
    climbNote:
      "Expect the motors to labour, speed to drop sharply, and range to run worse than estimated on that stretch.",
    phys: { cda: 0.65, crr: 0.02, eff: 0.8, usable: 0.87, speed: 22, vehicleKg: 6.8 },
    boards: [
      { label: "Journ-E Phantom · 336 Wh", value: "336|30|12" },
      { label: "Budget single-motor · 200 Wh", value: "200|20|10" },
      { label: "Off-road dual-motor · 450 Wh", value: "450|35|15" },
    ],
    brakeNote:
      "That's a braking problem, not an effort problem — worst right after a full charge, when electronic braking is weakest. Don't ride this leg unless you know it and can footbrake it.",
  },
  ebike: {
    label: "E-bike",
    tag: "Gears climb, hydraulic discs stop",
    group: "electric",
    unit: "bike",
    climbNote:
      "Expect to drop to the granny gear and grind — speed will fall off and the battery will drain faster than estimated there.",
    phys: { cda: 0.95, crr: 0.008, eff: 0.85, usable: 0.9, speed: 25, vehicleKg: 22 },
    boards: [
      { label: "City commuter · 500 Wh", value: "500|25|22" },
      { label: "Cargo longtail · 750 Wh", value: "750|22|20" },
      { label: "Ultralight road · 360 Wh", value: "360|28|25" },
    ],
    brakeNote:
      "That's past what this bike's brakes can hold comfortably on a sustained descent — walk it, reroute, or expect serious brake fade.",
  },
  scooter: {
    label: "E-scooter",
    tag: "Small wheels, short braking margin",
    group: "electric",
    unit: "scooter",
    climbNote:
      "Expect the motors to bog down and speed to collapse on that pitch — small wheels stall fast on steep grades.",
    phys: { cda: 0.8, crr: 0.012, eff: 0.82, usable: 0.88, speed: 22, vehicleKg: 14 },
    boards: [
      { label: "Commuter · 350 Wh", value: "350|18|12" },
      { label: "Dual-motor · 600 Wh", value: "600|25|15" },
      { label: "Lightweight · 250 Wh", value: "250|15|10" },
    ],
    brakeNote:
      "Small wheels and short wheelbase make steep descents sketchy fast — past this limit the scooter can out-brake its own stability. Reroute.",
  },
  euc: {
    label: "EUC / Onewheel",
    tag: "Climbs anything, nosedives downhill",
    group: "electric",
    unit: "wheel",
    climbNote:
      "Expect tilt-back and beeping alarms on that pitch — the wheel will be at its torque limit.",
    phys: { cda: 0.7, crr: 0.015, eff: 0.85, usable: 0.88, speed: 20, vehicleKg: 12 },
    boards: [
      { label: "Onewheel-class · 500 Wh", value: "500|25|10" },
      { label: "EUC mid · 1000 Wh", value: "1000|30|12" },
      { label: "EUC long-range · 1500 Wh", value: "1500|30|12" },
    ],
    brakeNote:
      "Self-balancing wheels climb hard but overspeed downhill — past this grade you risk pedal tilt-back or cutout. Do not ride it.",
  },
  push: {
    label: "Push skate",
    tag: "Your legs are the motor, your shoe is the brake",
    group: "human",
    unit: "board",
    human: true,
    climbNote: "You won't be pushing up that — expect to walk the board up on foot.",
    phys: { cda: 0.65, crr: 0.02, eff: 0.24, usable: 1.0, speed: 12, vehicleKg: 4 },
    boards: [
      { label: 'Longboard 38" · push', value: "1200|8|12" },
      { label: "Double-drop LDP · push", value: "1200|7|12" },
      { label: 'Cruiser 30" · push', value: "1200|6|10" },
    ],
    brakeNote:
      "Footbraking has a hard limit — past this grade expect the shoe to smoke and the speed to keep building. Walk it.",
  },
  bike: {
    label: "Pedal bike",
    tag: "Gears, lungs and lunch",
    group: "human",
    unit: "bike",
    human: true,
    climbNote: "Expect to be out of the saddle — or off it, pushing — on that pitch.",
    phys: { cda: 0.95, crr: 0.006, eff: 0.24, usable: 1.0, speed: 20, vehicleKg: 12 },
    boards: [
      { label: "Road bike · 2×12", value: "1500|25|25" },
      { label: "Hardtail MTB · 1×12", value: "1500|30|30" },
      { label: "City 3-speed · coaster", value: "1500|15|20" },
    ],
    brakeNote:
      "Past this grade even good rim or disc brakes cook on a long descent — plan stops to let them cool or reroute.",
  },
  kick: {
    label: "Kick scooter",
    tag: "Kick, coast, repeat",
    group: "human",
    unit: "scooter",
    human: true,
    climbNote: "You won't be scooting up that — expect to walk it.",
    phys: { cda: 0.8, crr: 0.01, eff: 0.24, usable: 1.0, speed: 12, vehicleKg: 5 },
    boards: [
      { label: "Adult big-wheel · 200 mm", value: "900|7|10" },
      { label: "Standard · 145 mm", value: "900|5|8" },
      { label: 'Dirt scoot · 2×26"', value: "900|6|10" },
    ],
    brakeNote:
      "A heel brake on tiny wheels can only do so much — past this grade you'll be running it out or bailing. Walk it.",
  },
};

export type ModeId = keyof typeof MODES;

/** Parse a board preset value "Wh|climb|brake" into numbers. */
export function parseBoardValue(value: string): {
  capWh: number;
  climbLimit: number;
  brakeLimit: number;
} {
  const [capWh, climbLimit, brakeLimit] = value.split("|").map(Number);
  if (
    capWh === undefined ||
    climbLimit === undefined ||
    brakeLimit === undefined ||
    !Number.isFinite(capWh) ||
    !Number.isFinite(climbLimit) ||
    !Number.isFinite(brakeLimit)
  ) {
    throw new Error(`Invalid board preset value: ${value}`);
  }
  return { capWh, climbLimit, brakeLimit };
}
