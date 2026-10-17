/**
 * P2 offline op-queue logic. A finished ride that cannot reach the api waits
 * as a `PendingRide`; `flushQueue` replays the queue FIFO when the network
 * returns. Disposition is by outcome: 2xx removes the op, a 4xx rejection
 * drops it with the error recorded (retrying a body the server refused is
 * pointless), and anything else (network throw, 5xx) keeps the op and stops
 * the flush so order is preserved for the next attempt.
 */
import { newPendingRide } from "./backends.js";
import type { OpStore } from "./backends.js";
import type { SavePayload } from "../record/save.js";

export type PostOutcome =
  | { ok: true; rideId: string }
  | { ok: false; status: number; message: string };

export type Poster = (payload: SavePayload) => Promise<PostOutcome>;

export interface FlushResult {
  sent: number;
  kept: number;
  dropped: number;
  errors: { id: string; message: string }[];
  rideIds: string[];
}

export async function enqueueRide(store: OpStore, payload: SavePayload): Promise<string> {
  const op = newPendingRide(payload);
  await store.enqueue(op);
  return op.id;
}

export async function flushQueue(store: OpStore, poster: Poster): Promise<FlushResult> {
  const out: FlushResult = { sent: 0, kept: 0, dropped: 0, errors: [], rideIds: [] };
  const ops = await store.list();
  for (const op of ops) {
    let outcome: PostOutcome;
    try {
      outcome = await poster(op.payload);
    } catch (err) {
      // Network down (or poster threw): keep this op and everything behind
      // it, stop here so the next attempt replays in the same order.
      out.kept = ops.length - out.sent - out.dropped;
      void err;
      break;
    }
    if (outcome.ok) {
      await store.remove(op.id);
      out.sent += 1;
      out.rideIds.push(outcome.rideId);
      continue;
    }
    if (outcome.status >= 400 && outcome.status < 500) {
      await store.remove(op.id);
      out.dropped += 1;
      out.errors.push({ id: op.id, message: outcome.message });
      continue;
    }
    out.kept = ops.length - out.sent - out.dropped;
    break;
  }
  return out;
}
