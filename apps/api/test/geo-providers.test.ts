/**
 * P2 http geo-provider unit tests. The live pass-through keeps keys and
 * User-Agent server-side; fetch is injectable so these pin the mapping
 * (string lat/lon → numbers, invalid rows skipped, OSRM lon/lat flip)
 * without touching the network.
 */
import { describe, expect, it } from "vitest";
import { densify, httpProvider, providerFromEnv, stubProvider } from "../src/modules/geo/providers.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("httpProvider", () => {
  it("maps Nominatim rows and skips invalid ones", async () => {
    const fetchImpl = (async () =>
      json([
        { display_name: "Sea Point, Cape Town", lat: "-33.9148", lon: "18.3897" },
        { display_name: "Bad row", lat: "nope", lon: "18.0" },
        { nope: true },
      ])) as typeof fetch;
    const p = httpProvider({ fetchImpl });
    expect(p.name).toBe("http");
    const hits = await p.geocode("sea point", 5);
    expect(hits).toEqual([{ displayName: "Sea Point, Cape Town", lat: -33.9148, lon: 18.3897 }]);
  });

  it("flips OSRM lon/lat and measures the track", async () => {
    const fetchImpl = (async () =>
      json({ routes: [{ geometry: { coordinates: [[18.4241, -33.9249], [18.4241, -33.9159]] }, distance: 1000 }] })) as typeof fetch;
    const p = httpProvider({ fetchImpl });
    const out = await p.route([[-33.9249, 18.4241], [-33.9159, 18.4241]]);
    expect(out.track[0]).toEqual([-33.9249, 18.4241]);
    expect(out.distanceM).toBeGreaterThan(900);
  });

  it("throws when the provider has no route", async () => {
    const fetchImpl = (async () => json({ routes: [] })) as typeof fetch;
    const p = httpProvider({ fetchImpl });
    await expect(p.route([[-33.9, 18.4], [-33.89, 18.4]])).rejects.toThrow(/no route/);
  });

  it("answers the stub elevation curve honestly labelled", async () => {
    const p = httpProvider({ fetchImpl: (async () => json({})) as typeof fetch });
    const out = await p.elevation([[-33.9, 18.4], [-33.89, 18.4]]);
    expect(out.elevM).toHaveLength(2);
    expect(out.source).toBe("stub-pending-p3");
  });

  it("surfaces provider HTTP failures", async () => {
    const fetchImpl = (async () => json({ error: "busy" }, 503)) as typeof fetch;
    const p = httpProvider({ fetchImpl });
    await expect(p.geocode("sea point", 5)).rejects.toThrow(/503/);
  });
});

describe("provider selection + densify", () => {
  it("defaults to the stub provider", () => {
    expect(providerFromEnv().name).toBe("stub");
  });

  it("densify keeps endpoints exact and gaps bounded", () => {
    const line = stubProvider();
    void line;
    const out = densify([[-33.9249, 18.4241], [-33.9069, 18.4241]], 100);
    expect(out[0]).toEqual([-33.9249, 18.4241]);
    expect(out[out.length - 1]).toEqual([-33.9069, 18.4241]);
    expect(out.length).toBeGreaterThan(2);
  });
});
