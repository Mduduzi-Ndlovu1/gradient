/**
 * P2 op-store backend tests. The memory backend is fully pinned here; the
 * IndexedDB backend is exercised against the real browser store by the
 * offline E2E (`e2e/offline-sync.spec.ts`) — node has no IndexedDB.
 */
import { describe, expect, it } from "vitest";
import { createOpStore, idbBackend, memoryBackend, newPendingRide } from "./backends.js";
import type { SavePayload } from "../record/save.js";

const PAYLOAD: SavePayload = {
  device_id: "backend-test",
  mode: "eskate",
  started_at: "2026-10-17T06:00:00.000Z",
  finished_at: "2026-10-17T06:01:00.000Z",
  board_config: {},
  track: [[-33.9, 18.4], [-33.89, 18.4]],
  raw_track: [[-33.9, 18.4, 0]],
};

describe("memoryBackend", () => {
  it("round-trips ops FIFO with count/remove/clear", async () => {
    const store = memoryBackend();
    const a = newPendingRide(PAYLOAD);
    const b = newPendingRide({ ...PAYLOAD, device_id: "b2" });
    expect(a.id).not.toBe(b.id);
    await store.enqueue(a);
    await store.enqueue(b);
    expect(await store.count()).toBe(2);
    expect((await store.list()).map((o) => o.id)).toEqual([a.id, b.id]);
    await store.remove(a.id);
    expect((await store.list()).map((o) => o.id)).toEqual([b.id]);
    await store.remove("no-such-op");
    expect(await store.count()).toBe(1);
    await store.clear();
    expect(await store.count()).toBe(0);
  });
});

describe("createOpStore", () => {
  it("returns a working store on this platform", async () => {
    const store = createOpStore();
    await store.enqueue(newPendingRide(PAYLOAD));
    expect(await store.count()).toBe(1);
    await store.clear();
  });
});

describe("idbBackend (fake-indexeddb)", () => {
  async function fakeIdbStore() {
    const { default: fakeIndexedDB } = await import("fake-indexeddb");
    const g = globalThis as Record<string, unknown>;
    const prev = g["indexedDB"];
    g["indexedDB"] = fakeIndexedDB;
    return () => {
      g["indexedDB"] = prev;
    };
  }

  it("round-trips ops FIFO with count/remove/clear", async () => {
    const restore = await fakeIdbStore();
    try {
      const store = idbBackend(`test-db-${Date.now().toString(36)}`);
      const a = newPendingRide(PAYLOAD);
      // Enqueue out of order: list() must still return FIFO by enqueuedAt.
      const b = { ...newPendingRide({ ...PAYLOAD, device_id: "b2" }), enqueuedAt: a.enqueuedAt - 1 };
      await store.enqueue(a);
      await store.enqueue(b);
      expect(await store.count()).toBe(2);
      expect((await store.list()).map((o) => o.payload.device_id)).toEqual(["b2", "backend-test"]);
      await store.remove(b.id);
      expect(await store.count()).toBe(1);
      await store.clear();
      expect(await store.count()).toBe(0);
      expect(await store.list()).toEqual([]);
    } finally {
      restore();
    }
  });
});
