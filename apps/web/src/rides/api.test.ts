/**
 * Rides API client (WO-P1-A2): the wire contract — pagination cursor, CSRF
 * header, credential mode, envelope errors, and DTO parsing — pinned with a
 * stubbed `fetch` (no network).
 */
import { describe, expect, it } from "vitest";
import { RidesApiError, fetchRide, fetchRidesPage } from "./api.js";
import { RideParseError, parseRideWire } from "./types.js";
import { generateSeededRides } from "./seed.js";
import { rideToWire } from "./export.js";

const seeds = generateSeededRides({ count: 3, seed: 55 });
const wire = rideToWire(seeds[0]!);

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("parseRideWire", () => {
  it("accepts a real wire ride", () => {
    const ride = parseRideWire(wire);
    expect(ride.id).toBe(seeds[0]!.id);
    expect(ride.mode).toBe(seeds[0]!.mode);
    expect(ride.track.length).toBe(seeds[0]!.track.length);
  });

  it("rejects malformed rides with a field-named error", () => {
    expect(() => parseRideWire(null)).toThrow(RideParseError);
    expect(() => parseRideWire({ ...wire, mode: "hovercraft" })).toThrow(/mode/);
    expect(() => parseRideWire({ ...wire, track: [[1, 2]] })).toThrow(/track/);
    expect(() => parseRideWire({ ...wire, track: [[95, 2], [1, 2]] })).toThrow(/latitude/);
    expect(() => parseRideWire({ ...wire, distance_m: -1 })).toThrow(/distance_m/);
    expect(() => parseRideWire({ ...wire, raw_track: [["a", "b", "c"]] })).toThrow(/raw_track/);
  });
});

describe("fetchRidesPage", () => {
  it("requests the first page with cursor-free params and api conventions", async () => {
    const calls: { url: string; init?: RequestInit | undefined }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(200, { items: [wire], next_cursor: "abc123" });
    }) as unknown as typeof fetch;

    const page = await fetchRidesPage({ base: "https://api.test", fetchImpl }, { limit: 100 });
    expect(calls.length).toBe(1);
    expect(calls[0]!.url).toBe("https://api.test/v1/rides?limit=100");
    expect(calls[0]!.init?.credentials).toBe("include");
    const headers = calls[0]!.init?.headers as Record<string, string>;
    expect(headers["X-Requested-With"]).toBe("gradient");
    expect(page.items.length).toBe(1);
    expect(page.items[0]!.id).toBe(seeds[0]!.id);
    expect(page.nextCursor).toBe("abc123");
  });

  it("passes the cursor through and clamps limit to the schema max", async () => {
    const calls: { url: string }[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push({ url });
      return jsonResponse(200, { items: [], next_cursor: null });
    }) as unknown as typeof fetch;

    const page = await fetchRidesPage({ base: "", fetchImpl }, { limit: 500, cursor: "abc123" });
    expect(calls[0]!.url).toBe("/v1/rides?limit=100&cursor=abc123");
    expect(page.nextCursor).toBeNull();
    expect(page.items).toEqual([]);
  });

  it("maps envelope errors to RidesApiError", async () => {
    const fetchImpl = (async () =>
      jsonResponse(401, { error: { code: "UNAUTHENTICATED", message: "Sign in first." } })) as unknown as typeof fetch;
    await expect(fetchRidesPage({ base: "", fetchImpl })).rejects.toMatchObject({
      name: "RidesApiError",
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect((await fetchRidesPage({ base: "", fetchImpl }).catch((e: unknown) => e)) instanceof RidesApiError).toBe(true);
  });

  it("fails loudly on a malformed item rather than rendering garbage", async () => {
    const fetchImpl = (async () => jsonResponse(200, { items: [{ ...wire, mode: "rocket" }], next_cursor: null })) as unknown as typeof fetch;
    await expect(fetchRidesPage({ base: "", fetchImpl })).rejects.toThrow(RideParseError);
  });
});

describe("fetchRide", () => {
  it("fetches and parses one ride by (encoded) id", async () => {
    const calls: { url: string }[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push({ url });
      return jsonResponse(200, { ride: wire });
    }) as unknown as typeof fetch;
    const ride = await fetchRide({ base: "https://api.test", fetchImpl }, seeds[0]!.id);
    expect(calls[0]!.url).toBe(`https://api.test/v1/rides/${seeds[0]!.id}`);
    expect(ride.id).toBe(seeds[0]!.id);
  });

  it("surfaces 404 as RIDE_NOT_FOUND", async () => {
    const fetchImpl = (async () =>
      jsonResponse(404, { error: { code: "RIDE_NOT_FOUND", message: "No such ride." } })) as unknown as typeof fetch;
    await expect(fetchRide({ base: "", fetchImpl }, "nope")).rejects.toMatchObject({ status: 404, code: "RIDE_NOT_FOUND" });
  });
});
