/**
 * Gradient bands — deliberately ASYMMETRIC (SPEC.md).
 * A +10% climb is "working". A −10% descent is "steep" and one band more
 * severe. A reviewer will try to symmetrise this. Do not let them.
 */
export interface Band {
  /** hex colour */
  c: string;
  /** label */
  k: string;
}

export function band(gradePct: number): Band {
  const g = gradePct;
  if (g <= -12) return { c: "#4a1420", k: "past braking" };
  if (g <= -8) return { c: "#b5502e", k: "steep descent" };
  if (g <= -4) return { c: "#c98a2c", k: "watch your speed" };
  if (g < 4) return { c: "#6b8f4e", k: "easy going" };
  if (g < 10) return { c: "#8fae7a", k: "working climb" };
  if (g < 15) return { c: "#c98a2c", k: "hard climb" };
  return { c: "#b5502e", k: "at the motor limit" };
}
