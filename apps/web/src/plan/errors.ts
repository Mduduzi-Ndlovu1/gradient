/**
 * Plan-surface error classification (P5).
 *
 * The rider-facing copy for a failed plan is the difference between "try again"
 * and "fix your route", so the screen classifies the failure once, here, and the
 * component only renders. Two kinds, matching the two things a rider can do:
 *
 *  - `provider`: the map service behind `/v1/geo/*` is unreachable or failing
 *    (upstream 5xx, DNS failure, connection dropped). Nothing about the rider's
 *    route is wrong; the honest instruction is to retry.
 *  - `input`: the rider (or their session) must change something first — pick a
 *    start, log in again, or wait out a rate limit.
 *
 * No raw exception text reaches the UI: upstream messages can carry hostnames
 * and internals, and §9.1 treats internals as non-disclosure.
 */
import { GeoApiError } from "./client.js";

export type PlanErrorKind = "provider" | "input";

export interface PlanError {
  kind: PlanErrorKind;
  /** Rider-facing sentence. Never an exception message. */
  text: string;
}

const PROVIDER_TEXT = "The map service failed (upstream error). Try again in a moment.";
const OFFLINE_TEXT = "Could not reach the map service — check your connection and try again.";

/** Classify a thrown value from the geo proxy into a rider-facing message. */
export function classifyPlanError(err: unknown): PlanError {
  if (err instanceof GeoApiError) {
    if (err.status >= 500) return { kind: "provider", text: PROVIDER_TEXT };
    if (err.status === 401) return { kind: "input", text: "Your session expired — log in again." };
    if (err.status === 429) {
      return { kind: "input", text: "Too many map lookups — wait a moment and try again." };
    }
    return { kind: "input", text: `The map service rejected that request (${err.code}).` };
  }
  // fetch() only throws for transport failures (offline, DNS, TLS, abort).
  return { kind: "provider", text: OFFLINE_TEXT };
}