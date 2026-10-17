/**
 * Rides API client (WO-P1-A2): `GET /v1/rides` (keyset pages) and
 * `GET /v1/rides/:id`, matching the api surface from WO-P1-C2 (PLAN.md §9.3).
 *
 * Same conventions as the record screen's save path: same-origin by default,
 * `credentials: "include"`, and the CSRF guard header the session plugin
 * requires (`X-Requested-With: gradient`). The fetch implementation is
 * injectable so tests can pin the wire contract without a network.
 */
import { parseRideWire } from "./types.js";
import type { Ride } from "./types.js";

export interface RidesApi {
  /** Origin prefix; "" for same-origin production. */
  base: string;
  fetchImpl?: typeof fetch;
}

export class RidesApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(`HTTP ${status} — ${code}: ${message}`);
    this.name = "RidesApiError";
    this.status = status;
    this.code = code;
  }
}

export interface RidesPage {
  items: Ride[];
  nextCursor: string | null;
}

function headers(): Record<string, string> {
  return { Accept: "application/json", "X-Requested-With": "gradient" };
}

async function readEnvelope(res: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await res.json();
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}

async function apiError(res: Response): Promise<RidesApiError> {
  const body = await readEnvelope(res);
  const err = body.error as { code?: unknown; message?: unknown } | undefined;
  const code = typeof err?.code === "string" ? err.code : "UNKNOWN";
  const message = typeof err?.message === "string" ? err.message : res.statusText || "request failed";
  return new RidesApiError(res.status, code, message);
}

/** One page of the ride history (newest first, `limit` ≤ 100 per the schema). */
export async function fetchRidesPage(
  api: RidesApi,
  opts: { limit?: number; cursor?: string | null } = {},
): Promise<RidesPage> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 100));
  const params = new URLSearchParams({ limit: String(limit) });
  if (opts.cursor) params.set("cursor", opts.cursor);
  const fetchImpl = api.fetchImpl ?? fetch;
  const res = await fetchImpl(`${api.base}/v1/rides?${params.toString()}`, {
    method: "GET",
    credentials: "include",
    headers: headers(),
  });
  if (!res.ok) throw await apiError(res);
  const body = await readEnvelope(res);
  const items = Array.isArray(body.items) ? body.items : [];
  const nextCursor = typeof body.next_cursor === "string" ? body.next_cursor : null;
  return { items: items.map(parseRideWire), nextCursor };
}

/** One ride by id. */
export async function fetchRide(api: RidesApi, id: string): Promise<Ride> {
  const fetchImpl = api.fetchImpl ?? fetch;
  const res = await fetchImpl(`${api.base}/v1/rides/${encodeURIComponent(id)}`, {
    method: "GET",
    credentials: "include",
    headers: headers(),
  });
  if (!res.ok) throw await apiError(res);
  const body = await readEnvelope(res);
  return parseRideWire(body.ride);
}
