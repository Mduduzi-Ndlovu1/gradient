/**
 * Rides API route tests (WO-P1-C2 acceptance).
 *
 * These run against the real routes, the real Zod boundary, and the real
 * `@gradient/engine` — only persistence is faked — so the engine-parity claim
 * below is a genuine stored-Wh vs engine-output comparison.
 */
import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { MODES, RIDER_KIT_KG, haversine, segWh } from "@gradient/engine";
import { buildServer } from "../src/server.js";
import { ENGINE_MODE_KEY } from "../src/modules/rides/recompute.js";
import type { LatLon, RideMode } from "../src/modules/rides/schema.js";
import { createFakeStore } from "./fake-store.js";
import { createFakeRideStore } from "./fake-ride-store.js";

const SECRET = "rides-test-secret";
const CSRF = { "x-requested-with": "gradient" };
/** Metres per degree of latitude at the engine's spherical radius: R·π/180. */
const METRES_PER_DEG_LAT = (Math.PI / 180) * 6_371_000;
const START = new Date("2026-10-01T06:00:00.000Z");

interface Rider {
  userId: string;
  cookie: string;
}

function build(): { app: FastifyInstance } {
  return {
    app: buildServer({ authStore: createFakeStore(), rideStore: createFakeRideStore(), jwtSecret: SECRET }),
  };
}

async function register(app: FastifyInstance, username: string): Promise<Rider> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { username, password: "eight-chars" },
  });
  expect(res.statusCode).toBe(201);
  const at = res.cookies.find((c) => c.name === "grad_at")?.value ?? "";
  const body = res.json() as { user: { id: string } };
  return { userId: body.user.id, cookie: `grad_at=${at}` };
}

interface SpecCase {
  label: string;
  mode: RideMode;
  metres: number;
  rise: number;
  speedKmh: number;
  specWh: number;
}

/**
 * The three SPEC.md regression anchors, expressed as a straight-line ride:
 * 2 track points (so distance = one haversine), `track_elev_m` carrying the
 * ascent, and a duration that makes the measured average speed the anchor's.
 */
function specCaseInput(c: SpecCase) {
  const track: LatLon[] = [
    [-33.9, 18.4],
    [-33.9 + c.metres / METRES_PER_DEG_LAT, 18.4],
  ];
  const origin = track[0];
  const end = track[1];
  if (!origin || !end) throw new Error("track construction failed");
  const distanceM = haversine(origin, end);
  const durationS = Math.max(1, Math.round(distanceM / (c.speedKmh / 3.6)));
  const startedAt = START;
  const finishedAt = new Date(startedAt.getTime() + durationS * 1000);
  const engineSpeedKmh = (distanceM / durationS) * 3.6;
  const phys = MODES[ENGINE_MODE_KEY[c.mode]]?.phys;
  if (!phys) throw new Error(`no engine params for ${c.mode}`);
  const expectedWh = segWh(distanceM, c.rise / Math.max(1, distanceM), RIDER_KIT_KG + phys.vehicleKg, engineSpeedKmh, phys);
  return { track, distanceM, durationS, startedAt, finishedAt, expectedWh, engineSpeedKmh };
}

async function postRide(
  app: FastifyInstance,
  rider: Rider,
  payload: Record<string, unknown>,
) {
  return app.inject({
    method: "POST",
    url: "/v1/rides",
    headers: { ...CSRF, cookie: rider.cookie },
    payload,
  });
}

describe("rides API — engine parity (WO-P1-C2 acceptance)", () => {
  const cases: SpecCase[] = [
    { label: "flat, 25 km/h, 1 km → 14.5 Wh", mode: "eskate", metres: 1000, rise: 0, speedKmh: 25, specWh: 14.5 },
    { label: "flat, 40 km/h, 1 km → 24.7 Wh", mode: "eskate", metres: 1000, rise: 0, speedKmh: 40, specWh: 24.7 },
    { label: "1.9 km with 60 m ascent, 25 km/h → 51.4 Wh", mode: "eskate", metres: 1900, rise: 60, speedKmh: 25, specWh: 51.4 },
  ];

  for (const c of cases) {
    it(`stores engine output within 0.1% and the SPEC band: ${c.label}`, async () => {
      const { app } = build();
      const rider = await register(app, `spec_${c.speedKmh}_${c.rise}`);
      const input = specCaseInput(c);

      const res = await postRide(app, rider, {
        device_id: "board-1",
        mode: c.mode,
        started_at: input.startedAt.toISOString(),
        finished_at: input.finishedAt.toISOString(),
        board_config: { capWh: 336, climbLimit: 30, brakeLimit: 12 },
        track: input.track,
        track_elev_m: [0, c.rise],
      });
      expect(res.statusCode).toBe(201);
      const ride = (res.json() as { ride: Record<string, number> }).ride;

      // Stored Wh must be the engine's own number (server recomputation, §11.4).
      expect(Math.abs((ride["battery_wh_used"] ?? 0) - input.expectedWh) / input.expectedWh).toBeLessThan(0.001);
      // …and the anchor must still land inside the SPEC 5% oracle band (§11.3).
      expect(Math.abs((ride["battery_wh_used"] ?? 0) - c.specWh) / c.specWh).toBeLessThan(0.05);
      expect(ride["elev_gain_m"]).toBeCloseTo(c.rise, 3);
      expect(ride["distance_m"]).toBeCloseTo(input.distanceM, 3);
      expect(ride["avg_speed_kmh"]).toBeCloseTo(input.engineSpeedKmh, 6);
      expect(ride["duration_s"]).toBe(input.durationS);
    });
  }
});

describe("rides API — ownership (WO-P1-C2 acceptance)", () => {
  it("404s a non-owner read of a private ride and 403s their writes", async () => {
    const { app } = build();
    const alice = await register(app, "alice_own");
    const bob = await register(app, "bob_own");

    const created = await postRide(app, alice, {
      device_id: "board-a",
      mode: "ebike",
      started_at: START.toISOString(),
      finished_at: new Date(START.getTime() + 600_000).toISOString(),
      track: [
        [-33.9, 18.4],
        [-33.898, 18.402],
        [-33.896, 18.404],
        [-33.894, 18.406],
      ],
    });
    expect(created.statusCode).toBe(201);
    const rideId = (created.json() as { ride: { id: string } }).ride.id;

    const readOther = await app.inject({
      method: "GET",
      url: `/v1/rides/${rideId}`,
      headers: { cookie: bob.cookie },
    });
    expect([403, 404]).toContain(readOther.statusCode);
    expect(readOther.json()).toMatchObject({ error: { code: "RIDE_NOT_FOUND" } });

    const patchOther = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${rideId}`,
      headers: { ...CSRF, cookie: bob.cookie },
      payload: { visibility: "public" },
    });
    expect([403, 404]).toContain(patchOther.statusCode);
    expect(patchOther.json()).toMatchObject({ error: { code: "FORBIDDEN" } });

    const deleteOther = await app.inject({
      method: "DELETE",
      url: `/v1/rides/${rideId}`,
      headers: { ...CSRF, cookie: bob.cookie },
    });
    expect([403, 404]).toContain(deleteOther.statusCode);

    // The owner still sees it untouched, and can open it up explicitly.
    const readOwner = await app.inject({
      method: "GET",
      url: `/v1/rides/${rideId}`,
      headers: { cookie: alice.cookie },
    });
    expect(readOwner.statusCode).toBe(200);
    const openedUp = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${rideId}`,
      headers: { ...CSRF, cookie: alice.cookie },
      payload: { visibility: "public" },
    });
    expect(openedUp.statusCode).toBe(200);
    expect((openedUp.json() as { ride: { visibility: string } }).ride.visibility).toBe("public");

    // Public read is allowed, but §14.3 scrubbing applies: ends stripped, no raw_track.
    const readPublic = await app.inject({
      method: "GET",
      url: `/v1/rides/${rideId}`,
      headers: { cookie: bob.cookie },
    });
    expect(readPublic.statusCode).toBe(200);
    const publicView = (readPublic.json() as { ride: { track: unknown[]; raw_track: unknown } }).ride;
    expect(publicView.track).toHaveLength(2); // 4 points minus first and last
    expect(publicView.raw_track).toBeNull();
  });

  it("ignores a client-asserted owner: the session decides", async () => {
    const { app } = build();
    const alice = await register(app, "alice_own2");
    const bob = await register(app, "bob_own2");
    const created = await postRide(app, alice, {
      device_id: "board-a",
      mode: "push",
      started_at: START.toISOString(),
      finished_at: new Date(START.getTime() + 120_000).toISOString(),
      track: [
        [-33.9, 18.4],
        [-33.899, 18.401],
      ],
      user_id: bob.userId,
    });
    expect(created.statusCode).toBe(201);
    const ride = (created.json() as { ride: { user_id: string } }).ride;
    expect(ride.user_id).toBe(alice.userId);
  });
});

describe("rides API — boundary and state guards", () => {
  it("401s without a session, 403s without the CSRF header, 400s bad bodies", async () => {
    const { app } = build();
    const payload = {
      device_id: "board-1",
      mode: "eskate",
      started_at: START.toISOString(),
      finished_at: new Date(START.getTime() + 60_000).toISOString(),
      track: [
        [-33.9, 18.4],
        [-33.899, 18.401],
      ],
    };
    const anon = await app.inject({ method: "POST", url: "/v1/rides", headers: CSRF, payload });
    expect(anon.statusCode).toBe(401);

    const rider = await register(app, "boundary");
    const noCsrf = await app.inject({
      method: "POST",
      url: "/v1/rides",
      headers: { cookie: rider.cookie },
      payload,
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toMatchObject({ error: { code: "CSRF_REQUIRED" } });

    const badMode = await postRide(app, rider, { ...payload, mode: "hoverboard" });
    expect(badMode.statusCode).toBe(400);
    expect(badMode.json()).toMatchObject({ error: { code: "INVALID_BODY" } });

    const tooShort = await postRide(app, rider, { ...payload, track: [[-33.9, 18.4]] });
    expect(tooShort.statusCode).toBe(400);
    const fields = (tooShort.json() as { error: { fields: Record<string, string[]> } }).error.fields;
    expect(fields["track"]).toBeTruthy();

    const backwards = await postRide(app, rider, {
      ...payload,
      finished_at: new Date(START.getTime() - 1000).toISOString(),
    });
    expect(backwards.statusCode).toBe(400);
    expect((backwards.json() as { error: { fields: Record<string, string[]> } }).error.fields["finished_at"]).toBeTruthy();

    const badElev = await postRide(app, rider, { ...payload, track_elev_m: [0] });
    expect(badElev.statusCode).toBe(400);
    expect((badElev.json() as { error: { fields: Record<string, string[]> } }).error.fields["track_elev_m"]).toBeTruthy();
  });

  it("422s when a client-asserted metric disagrees with the engine", async () => {
    const { app } = build();
    const rider = await register(app, "liar");
    const res = await postRide(app, rider, {
      device_id: "board-1",
      mode: "eskate",
      started_at: START.toISOString(),
      finished_at: new Date(START.getTime() + 144_000).toISOString(),
      track: [
        [-33.9, 18.4],
        [-33.9 + 1000 / METRES_PER_DEG_LAT, 18.4],
      ],
      battery_wh_used: 999,
    });
    expect(res.statusCode).toBe(422);
    const body = res.json() as { error: { code: string; fields: Record<string, string[]> } };
    expect(body.error.code).toBe("ENGINE_MISMATCH");
    expect(body.error.fields["battery_wh_used"]).toBeTruthy();
  });

  it("404s malformed and unknown ride ids", async () => {
    const { app } = build();
    const rider = await register(app, "notfound");
    for (const url of ["/v1/rides/nope", "/v1/rides/4f0e9c4a-0000-4000-8000-000000000000"]) {
      const res = await app.inject({ method: "GET", url, headers: { cookie: rider.cookie } });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: { code: "RIDE_NOT_FOUND" } });
    }
  });
});

describe("rides API — list pagination", () => {
  it("walks own rides newest-first with an opaque cursor", async () => {
    const { app } = build();
    const rider = await register(app, "pager");
    const other = await register(app, "pager_other");
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await postRide(app, rider, {
        device_id: "board-1",
        mode: "kick",
        started_at: new Date(START.getTime() + i * 3_600_000).toISOString(),
        finished_at: new Date(START.getTime() + i * 3_600_000 + 100_000).toISOString(),
        track: [
          [-33.9, 18.4],
          [-33.899 + i * 0.001, 18.401],
        ],
      });
      expect(res.statusCode).toBe(201);
      ids.push((res.json() as { ride: { id: string } }).ride.id);
    }
    // Another rider's ride must never appear.
    await postRide(app, other, {
      device_id: "board-2",
      mode: "kick",
      started_at: START.toISOString(),
      finished_at: new Date(START.getTime() + 100_000).toISOString(),
      track: [
        [-33.9, 18.4],
        [-33.899, 18.401],
      ],
    });

    const first = await app.inject({ method: "GET", url: "/v1/rides?limit=2", headers: { cookie: rider.cookie } });
    expect(first.statusCode).toBe(200);
    const page1 = first.json() as { items: Array<{ id: string }>; next_cursor: string | null };
    expect(page1.items.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    expect(page1.next_cursor).toBeTruthy();

    const second = await app.inject({
      method: "GET",
      url: `/v1/rides?limit=2&cursor=${encodeURIComponent(page1.next_cursor ?? "")}`,
      headers: { cookie: rider.cookie },
    });
    expect(second.statusCode).toBe(200);
    const page2 = second.json() as { items: Array<{ id: string }>; next_cursor: string | null };
    expect(page2.items.map((r) => r.id)).toEqual([ids[0]]);
    expect(page2.next_cursor).toBeNull();

    const badCursor = await app.inject({
      method: "GET",
      url: "/v1/rides?cursor=not-a-cursor",
      headers: { cookie: rider.cookie },
    });
    expect(badCursor.statusCode).toBe(400);
    expect(badCursor.json()).toMatchObject({ error: { code: "INVALID_CURSOR" } });

    const badLimit = await app.inject({ method: "GET", url: "/v1/rides?limit=101", headers: { cookie: rider.cookie } });
    expect(badLimit.statusCode).toBe(400);
  });
});

describe("rides API — writes recompute", () => {
  it("recomputes metrics on a path-moving PATCH and leaves metadata-only PATCHes alone", async () => {
    const { app } = build();
    const rider = await register(app, "patcher");
    const slow = specCaseInput({
      label: "slow",
      mode: "eskate",
      metres: 1000,
      rise: 0,
      speedKmh: 25,
      specWh: 14.5,
    });
    const created = await postRide(app, rider, {
      device_id: "board-1",
      mode: "eskate",
      started_at: slow.startedAt.toISOString(),
      finished_at: slow.finishedAt.toISOString(),
      track: slow.track,
    });
    expect(created.statusCode).toBe(201);
    const ride = (created.json() as { ride: Record<string, number> & { id: string } }).ride;

    const patched = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: {
        track: [
          [-33.9, 18.4],
          [-33.1, 18.4],
        ],
        track_elev_m: [0, 200],
        started_at: START.toISOString(),
        finished_at: new Date(START.getTime() + 600_000).toISOString(),
      },
    });
    expect(patched.statusCode).toBe(200);
    const afterPath = (patched.json() as { ride: Record<string, number> }).ride;
    expect(afterPath["battery_wh_used"]).not.toBeCloseTo(ride["battery_wh_used"] ?? 0, 1);
    expect(afterPath["elev_gain_m"]).toBeCloseTo(200, 3);
    expect(afterPath["distance_m"]).toBeGreaterThan(80_000);

    const metaOnly = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { device_id: "board-2", visibility: "followers" },
    });
    expect(metaOnly.statusCode).toBe(200);
    const afterMeta = (metaOnly.json() as { ride: Record<string, number> }).ride;
    expect(afterMeta["battery_wh_used"]).toBe(afterPath["battery_wh_used"]);
    expect(afterMeta["distance_m"]).toBe(afterPath["distance_m"]);

    const empty = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: {},
    });
    expect(empty.statusCode).toBe(400);
  });

  it("deletes own rides and 404s afterwards", async () => {
    const { app } = build();
    const rider = await register(app, "deleter");
    const created = await postRide(app, rider, {
      device_id: "board-1",
      mode: "kick",
      started_at: START.toISOString(),
      finished_at: new Date(START.getTime() + 60_000).toISOString(),
      track: [
        [-33.9, 18.4],
        [-33.899, 18.401],
      ],
    });
    const rideId = (created.json() as { ride: { id: string } }).ride.id;
    const del = await app.inject({
      method: "DELETE",
      url: `/v1/rides/${rideId}`,
      headers: { ...CSRF, cookie: rider.cookie },
    });
    expect(del.statusCode).toBe(204);
    const gone = await app.inject({ method: "GET", url: `/v1/rides/${rideId}`, headers: { cookie: rider.cookie } });
    expect(gone.statusCode).toBe(404);
  });
});
