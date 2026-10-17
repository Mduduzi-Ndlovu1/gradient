/**
 * P2 offline op-queue tests (TDD slice 3, RED first). Rides recorded without
 * a network wait in a FIFO queue; `flushQueue` posts them in order when the
 * network returns. 2xx removes the op, 5xx/network keeps it and stops (retry
 * later), 4xx drops it (retrying a rejected body is pointless) and records
 * the error. Backends are swappable: memory in unit tests, IndexedDB in the
 * browser (covered by the offline E2E against the real browser store).
 */
import { describe, expect, it } from "vitest";
import { enqueueRide, flushQueue } from "./queue.js";
import { memoryBackend } from "./backends.js";
import type { SavePayload } from "../record/save.js";

function payload(device: string): SavePayload {
  return {
    device_id: device,
    mode: "eskate",
    started_at: "2026-10-17T06:00:00.000Z",
    finished_at: "2026-10-17T06:01:00.000Z",
    board_config: {},
    track: [[-33.9, 18.4], [-33.89, 18.4]],
    raw_track: [[-33.9, 18.4, 0]],
  };
}

describe("offline op-queue", () => {
  it("enqueues rides FIFO and reports the pending count", async () => {
    const q = memoryBackend();
    expect(await q.count()).toBe(0);
    await enqueueRide(q, payload("a"));
    await enqueueRide(q, payload("b"));
    expect(await q.count()).toBe(2);
    const ops = await q.list();
    expect(ops.map((o) => o.payload.device_id)).toEqual(["a", "b"]);
  });

  it("flush posts in order and removes what the server accepted", async () => {
    const q = memoryBackend();
    await enqueueRide(q, payload("a"));
    await enqueueRide(q, payload("b"));
    const posted: string[] = [];
    const out = await flushQueue(q, async (p) => {
      posted.push(p.device_id);
      return { ok: true as const, rideId: `ride-${p.device_id}` };
    });
    expect(posted).toEqual(["a", "b"]);
    expect(out).toMatchObject({ sent: 2, kept: 0, dropped: 0 });
    expect(await q.count()).toBe(0);
  });

  it("keeps the failed op and stops on network/5xx so order is preserved", async () => {
    const q = memoryBackend();
    await enqueueRide(q, payload("a"));
    await enqueueRide(q, payload("b"));
    const posted: string[] = [];
    const out = await flushQueue(q, async (p) => {
      posted.push(p.device_id);
      throw new Error("Network error: offline");
    });
    expect(posted).toEqual(["a"]);
    expect(out).toMatchObject({ sent: 0, kept: 2, dropped: 0 });
    expect(await q.count()).toBe(2);
  });

  it("drops a 4xx rejection and continues with the rest", async () => {
    const q = memoryBackend();
    await enqueueRide(q, payload("bad"));
    await enqueueRide(q, payload("good"));
    const out = await flushQueue(q, async (p) => {
      if (p.device_id === "bad") return { ok: false as const, status: 422, message: "rejected" };
      return { ok: true as const, rideId: "ride-good" };
    });
    expect(out).toMatchObject({ sent: 1, kept: 0, dropped: 1 });
    expect(out.errors).toHaveLength(1);
    expect(await q.count()).toBe(0);
  });
});
