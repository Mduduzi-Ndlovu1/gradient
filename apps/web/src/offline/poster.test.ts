/**
 * P2 ride poster tests (slice 3 integration, RED first). `makeRidePoster`
 * adapts the record screen's `saveRide` to the queue's `Poster`: 201 resolves
 * to sent, an HTTP 5xx resolves to kept (status ≥ 500), an HTTP 4xx resolves
 * to dropped, and a network failure throws (keep + stop the flush).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRidePoster } from "./poster.js";
import type { SavePayload } from "../record/save.js";

const PAYLOAD: SavePayload = {
  device_id: "poster-test",
  mode: "eskate",
  started_at: "2026-10-17T06:00:00.000Z",
  finished_at: "2026-10-17T06:01:00.000Z",
  board_config: {},
  track: [[-33.9, 18.4], [-33.89, 18.4]],
  raw_track: [[-33.9, 18.4, 0]],
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("makeRidePoster", () => {
  it("resolves sent on 201", async () => {
    vi.stubGlobal("fetch", async () => json(201, { ride: { id: "r1" } }));
    const poster = makeRidePoster({ base: "", post: "/v1/rides" });
    await expect(poster(PAYLOAD)).resolves.toEqual({ ok: true, rideId: "r1" });
  });

  it("throws on network failure so the flush keeps the op", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    const poster = makeRidePoster({ base: "", post: "/v1/rides" });
    await expect(poster(PAYLOAD)).rejects.toThrow(/Network error/);
  });

  it("resolves dropped on 422 with the server message", async () => {
    vi.stubGlobal("fetch", async () =>
      json(422, { error: { code: "ENGINE_MISMATCH", message: "Nope." } }),
    );
    const poster = makeRidePoster({ base: "", post: "/v1/rides" });
    await expect(poster(PAYLOAD)).resolves.toMatchObject({ ok: false, status: 422 });
  });

  it("resolves kept on 500", async () => {
    vi.stubGlobal("fetch", async () =>
      json(500, { error: { code: "INTERNAL", message: "Boom." } }),
    );
    const poster = makeRidePoster({ base: "", post: "/v1/rides" });
    await expect(poster(PAYLOAD)).resolves.toMatchObject({ ok: false, status: 500 });
  });
});
