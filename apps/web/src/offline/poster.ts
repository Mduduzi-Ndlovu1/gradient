/**
 * P2 ride poster: adapts the record screen's `saveRide` to the queue's
 * `Poster` disposition. 201 → sent; HTTP 4xx → dropped with the server
 * message; HTTP 5xx → kept; network failure → throws so the flush keeps the
 * op and stops (order preserved for the next attempt).
 */
import { saveRide } from "../record/save.js";
import type { SavePayload } from "../record/save.js";
import type { Poster } from "./queue.js";

export interface RidePostPaths {
  base: string;
  post: string;
}

const HTTP_STATUS = /^HTTP (\d{3})\b/;

export function makeRidePoster(api: RidePostPaths): Poster {
  return async (payload: SavePayload) => {
    const res = await saveRide(payload, api);
    if (res.ok) return { ok: true, rideId: res.rideId };
    if (res.message.startsWith("Network error")) throw new Error(res.message);
    const m = HTTP_STATUS.exec(res.message);
    const status = m?.[1] !== undefined ? Number(m[1]) : 422;
    return { ok: false, status, message: res.message };
  };
}
