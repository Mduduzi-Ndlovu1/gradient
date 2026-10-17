/**
 * P2 geo-proxy route tests (TDD slice 1, RED first).
 *
 * `GET /v1/geo/geocode`, `POST /v1/geo/route`, `POST /v1/geo/elevation` run
 * against the real routes and the real Zod boundary with the deterministic
 * stub provider (the E2E/dev default; P3 replaces it with the self-hosted
 * stack). Third-party keys never leave the server: the client only ever sees
 * the serialised { items | track | elev_m } shapes asserted here.
 */
import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import type { GeoProvider } from "../src/modules/geo/providers.js";
import { stubProvider } from "../src/modules/geo/providers.js";
import { createFakeStore } from "./fake-store.js";
import { createFakeRideStore } from "./fake-ride-store.js";

const SECRET = "geo-test-secret";
const CSRF = { "x-requested-with": "gradient" };

function build(): FastifyInstance {
  return buildServer({
    authStore: createFakeStore(),
    rideStore: createFakeRideStore(),
    jwtSecret: SECRET,
  });
}

async function riderCookie(app: FastifyInstance): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { username: `geo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, password: "eight-chars" },
  });
  expect(res.statusCode).toBe(201);
  const at = res.cookies.find((c) => c.name === "grad_at")?.value ?? "";
  return `grad_at=${at}`;
}

describe("GET /v1/geo/geocode (stub provider)", () => {
  it("401s without a session", async () => {
    const app = build();
    const res = await app.inject({ method: "GET", url: "/v1/geo/geocode?q=sea%20point" });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("400s without q", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const res = await app.inject({ method: "GET", url: "/v1/geo/geocode", headers: { cookie } });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it("resolves a known Cape Town place to lat/lon", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const res = await app.inject({
      method: "GET",
      url: "/v1/geo/geocode?q=sea%20point",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { displayName: string; lat: number; lon: number }[] };
    expect(body.items.length).toBeGreaterThan(0);
    const first = body.items[0]!;
    expect(first.lat).toBeGreaterThan(-34.1);
    expect(first.lat).toBeLessThan(-33.7);
    expect(first.lon).toBeGreaterThan(18.2);
    expect(first.lon).toBeLessThan(18.6);
    await app.close();
  });

  it("answers [] for an unknown place rather than inventing coordinates", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const res = await app.inject({
      method: "GET",
      url: "/v1/geo/geocode?q=zzzz-no-such-place-cape-town",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { items: unknown[] }).items).toEqual([]);
    await app.close();
  });
});

describe("POST /v1/geo/route (stub provider)", () => {
  const waypoints: [number, number][] = [
    [-33.9249, 18.4241],
    [-33.9069, 18.4241],
  ];

  it("401s without a session", async () => {
    const app = build();
    const res = await app.inject({
      method: "POST",
      url: "/v1/geo/route",
      headers: CSRF,
      payload: { waypoints },
    });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("400s on fewer than two waypoints", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const res = await app.inject({
      method: "POST",
      url: "/v1/geo/route",
      headers: { ...CSRF, cookie },
      payload: { waypoints: [waypoints[0]] },
    });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it("returns a densified track whose length matches the waypoint span", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const res = await app.inject({
      method: "POST",
      url: "/v1/geo/route",
      headers: { ...CSRF, cookie },
      payload: { waypoints },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { track: [number, number][]; distance_m: number };
    expect(body.track.length).toBeGreaterThan(2);
    expect(body.track[0]).toEqual(waypoints[0]);
    expect(body.track[body.track.length - 1]).toEqual(waypoints[1]);
    // ~2 km north along the meridian, within 5%.
    expect(Math.abs(body.distance_m - 2000) / 2000).toBeLessThan(0.05);
    await app.close();
  });
});

describe("POST /v1/geo/elevation (stub provider)", () => {
  const track: [number, number][] = [
    [-33.9249, 18.4241],
    [-33.9159, 18.4241],
    [-33.9069, 18.4241],
  ];

  it("401s without a session", async () => {
    const app = build();
    const res = await app.inject({
      method: "POST",
      url: "/v1/geo/elevation",
      headers: CSRF,
      payload: { track },
    });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("400s on a short track", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const res = await app.inject({
      method: "POST",
      url: "/v1/geo/elevation",
      headers: { ...CSRF, cookie },
      payload: { track: [track[0]] },
    });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it("returns one finite elevation per point, deterministically", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    const first = await app.inject({
      method: "POST",
      url: "/v1/geo/elevation",
      headers: { ...CSRF, cookie },
      payload: { track },
    });
    expect(first.statusCode).toBe(200);
    const a = first.json() as { elev_m: number[]; source: string };
    expect(a.elev_m).toHaveLength(track.length);
    for (const e of a.elev_m) expect(Number.isFinite(e)).toBe(true);
    expect(typeof a.source).toBe("string");

    const second = await app.inject({
      method: "POST",
      url: "/v1/geo/elevation",
      headers: { ...CSRF, cookie },
      payload: { track },
    });
    expect(second.json()).toEqual(first.json());
    await app.close();
  });
});

describe("geo proxy rate limits", () => {
  it("429s a burst past the geocode budget", async () => {
    const app = build();
    const cookie = await riderCookie(app);
    let saw429 = false;
    for (let i = 0; i < 45; i++) {
      const res = await app.inject({
        method: "GET",
        url: "/v1/geo/geocode?q=sea%20point",
        headers: { cookie },
      });
      if (res.statusCode === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
    await app.close();
  });
});

describe("geo provider failures", () => {
  function failingProvider(): GeoProvider {
    const stub = stubProvider();
    return {
      ...stub,
      name: "failing",
      async geocode(): Promise<never> {
        throw new Error("provider down");
      },
    };
  }

  it("answers 502 when the provider fails", async () => {
    const app = buildServer({
      authStore: createFakeStore(),
      rideStore: createFakeRideStore(),
      jwtSecret: SECRET,
      geoProvider: failingProvider(),
    });
    const cookie = await riderCookie(app);
    const res = await app.inject({
      method: "GET",
      url: "/v1/geo/geocode?q=sea%20point",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(502);
    expect((res.json() as { error: { code: string } }).error.code).toBe("GEO_PROVIDER_ERROR");
    await app.close();
  });
});
