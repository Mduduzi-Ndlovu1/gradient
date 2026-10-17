/**
 * P2 plan-client tests (TDD slice 2, RED first). The geo proxy client speaks
 * same-origin `/v1/geo/*` (the dev vite proxy forwards to the api) with the
 * session cookie + CSRF header, and translates the snake_case wire shapes to
 * camelCase. Fetch is injectable so the wire contract pins without network.
 */
import { describe, expect, it, vi } from "vitest";
import { GeoApiError, fetchElevation, fetchRoute, geocodePlace } from "./client.js";

function stubFetch(body: unknown, status = 200): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
}

describe("geocodePlace", () => {
  it("GETs the query and returns camelCase hits", async () => {
    const seen: string[] = [];
    const impl = (async (url: string | URL | Request) => {
      seen.push(String(url));
      return new Response(
        JSON.stringify({ items: [{ displayName: "Sea Point Promenade, Cape Town", lat: -33.9148, lon: 18.3897 }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;
    const hits = await geocodePlace({ base: "", fetchImpl: impl }, "sea point");
    expect(seen[0]).toContain("/v1/geo/geocode?");
    expect(seen[0]).toContain("q=sea+point");
    expect(hits).toEqual([{ displayName: "Sea Point Promenade, Cape Town", lat: -33.9148, lon: 18.3897 }]);
  });

  it("throws GeoApiError with the envelope code on failure", async () => {
    const impl = stubFetch({ error: { code: "RATE_LIMITED", message: "Slow down." } }, 429);
    await expect(geocodePlace({ base: "", fetchImpl: impl }, "sea point")).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });
  });

  it("sends the session cookie credentials mode", async () => {
    const impl = vi.fn(stubFetch({ items: [] }));
    await geocodePlace({ base: "", fetchImpl: impl }, "x");
    expect(impl.mock.calls[0]?.[1]).toMatchObject({ credentials: "include" });
  });
});

describe("fetchRoute", () => {
  it("POSTs waypoints with the CSRF header and returns track + distance", async () => {
    const impl = vi.fn(
      stubFetch({ track: [[-33.9, 18.4], [-33.89, 18.4]], distance_m: 1113.2 }),
    );
    const out = await fetchRoute(
      { base: "", fetchImpl: impl },
      [[-33.9, 18.4], [-33.89, 18.4]],
    );
    const init = impl.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-Requested-With"]).toBe("gradient");
    expect(out).toEqual({
      track: [[-33.9, 18.4], [-33.89, 18.4]],
      distanceM: 1113.2,
    });
  });

  it("throws GeoApiError on a 400 boundary rejection", async () => {
    const impl = stubFetch({ error: { code: "INVALID_BODY", message: "Bad." } }, 400);
    await expect(fetchRoute({ base: "", fetchImpl: impl }, [[0, 0]])).rejects.toBeInstanceOf(GeoApiError);
  });
});

describe("fetchElevation", () => {
  it("POSTs the track and returns elevM + source", async () => {
    const impl = stubFetch({ elev_m: [10, 12, 9], source: "stub" });
    const out = await fetchElevation(
      { base: "", fetchImpl: impl },
      [[-33.9, 18.4], [-33.89, 18.4]],
    );
    expect(out).toEqual({ elevM: [10, 12, 9], source: "stub" });
  });
});
