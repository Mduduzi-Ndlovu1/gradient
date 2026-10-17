/**
 * Edge-path coverage for the rides routes (WO-P1-D1): auth on every verb,
 * cursor and id failures, lost-update races, visibility defaults, the §14.3
 * scrubbing branches, the upload rate limit, and the tolerance option.
 * Real routes and real engine; only persistence and user prefs are faked.
 */
import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { haversine } from "@gradient/engine";
import { buildServer } from "../src/server.js";
import type { RideStore } from "../src/modules/rides/store.js";
import { createFakeStore } from "./fake-store.js";
import { createFakeRideStore } from "./fake-ride-store.js";
import { expectOwnershipHolds, seedPrivateRide } from "./fixtures/ride-ownership.js";

const SECRET = "rides-edge-secret";
const CSRF = { "x-requested-with": "gradient" };
const METRES_PER_DEG_LAT = (Math.PI / 180) * 6_371_000;
const START = new Date("2026-10-01T06:00:00.000Z");

interface Rider {
  userId: string;
  cookie: string;
}

interface Harness {
  app: FastifyInstance;
  authStore: ReturnType<typeof createFakeStore>;
  rideStore: RideStore;
}

function build(opts?: { rideStore?: RideStore; engineTolerance?: number }): Harness {
  const authStore = createFakeStore();
  const rideStore = opts?.rideStore ?? createFakeRideStore();
  const app = buildServer({
    authStore,
    rideStore,
    jwtSecret: SECRET,
    ...(opts?.engineTolerance !== undefined && { engineTolerance: opts.engineTolerance }),
  });
  return { app, authStore, rideStore };
}

async function register(app: FastifyInstance, username: string): Promise<Rider> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { username, password: "eight-chars" },
  });
  expect(res.statusCode).toBe(201);
  const at = res.cookies.find((c) => c.name === "grad_at")?.value ?? "";
  return { userId: (res.json() as { user: { id: string } }).user.id, cookie: `grad_at=${at}` };
}

/** A 4-point track, ~3 km north, with a 600 s window. */
const TRACK: Array<[number, number]> = [
  [-33.9, 18.4],
  [-33.898, 18.4],
  [-33.896, 18.4],
  [-33.894, 18.4],
];

function rideBody(overrides: Record<string, unknown> = {}) {
  return {
    device_id: "board-e",
    mode: "eskate",
    started_at: START.toISOString(),
    finished_at: new Date(START.getTime() + 600_000).toISOString(),
    track: TRACK,
    ...overrides,
  };
}

async function postRide(app: FastifyInstance, rider: Rider, payload: Record<string, unknown>) {
  return app.inject({ method: "POST", url: "/v1/rides", headers: { ...CSRF, cookie: rider.cookie }, payload });
}

async function createOwned(app: FastifyInstance, rider: Rider, overrides?: Record<string, unknown>) {
  const res = await postRide(app, rider, rideBody(overrides));
  expect(res.statusCode).toBe(201);
  return (res.json() as { ride: { id: string } }).ride.id;
}

function b64url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

describe("rides routes — session guard on every verb", () => {
  it("401s list, patch and delete without a session", async () => {
    const { app } = build();
    const list = await app.inject({ method: "GET", url: "/v1/rides" });
    expect(list.statusCode).toBe(401);
    expect(list.json()).toMatchObject({ error: { code: "INVALID_TOKEN" } });

    const id = "4f0e9c4a-0000-4000-8000-000000000000";
    const patch = await app.inject({ method: "PATCH", url: `/v1/rides/${id}`, headers: CSRF, payload: { visibility: "public" } });
    expect(patch.statusCode).toBe(401);
    const del = await app.inject({ method: "DELETE", url: `/v1/rides/${id}`, headers: CSRF });
    expect(del.statusCode).toBe(401);
  });

  it("401s a session cookie that does not verify", async () => {
    const { app } = build();
    const res = await app.inject({ method: "GET", url: "/v1/rides", headers: { cookie: "grad_at=not.a.jwt" } });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: "INVALID_TOKEN" } });
  });
});

describe("rides routes — cursor and id failures", () => {
  it("400s a cursor that decodes to something other than a valid position", async () => {
    const { app } = build();
    const rider = await register(app, "cursor_bad");
    const cases = [
      b64url(JSON.stringify(["not", "an", "object-with-keys"])),
      b64url(JSON.stringify({ s: "not-a-date", i: "abc" })),
      b64url(JSON.stringify({ s: "2026-10-01T06:00:00.000Z" })),
      "%%%not-base64-json",
    ];
    for (const cursor of cases) {
      const res = await app.inject({
        method: "GET",
        url: `/v1/rides?cursor=${encodeURIComponent(cursor)}`,
        headers: { cookie: rider.cookie },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: { code: "INVALID_CURSOR" } });
    }
  });

  it("404s PATCH and DELETE on a malformed or unknown id", async () => {
    const { app } = build();
    const rider = await register(app, "idnotfound");
    const unknown = "4f0e9c4a-0000-4000-8000-000000000000";
    for (const id of ["nope", unknown]) {
      const patch = await app.inject({
        method: "PATCH",
        url: `/v1/rides/${id}`,
        headers: { ...CSRF, cookie: rider.cookie },
        payload: { visibility: "public" },
      });
      expect(patch.statusCode).toBe(404);
      expect(patch.json()).toMatchObject({ error: { code: "RIDE_NOT_FOUND" } });

      const del = await app.inject({ method: "DELETE", url: `/v1/rides/${id}`, headers: { ...CSRF, cookie: rider.cookie } });
      expect(del.statusCode).toBe(404);
    }
  });

  it("400s a PATCH with an invalid body", async () => {
    const { app } = build();
    const rider = await register(app, "patchbad");
    const id = await createOwned(app, rider);
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { mode: "hoverboard" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "INVALID_BODY" } });
  });

  it("400s a path-moving PATCH that reverses the stored window", async () => {
    const { app } = build();
    const rider = await register(app, "reverse");
    const id = await createOwned(app, rider);
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { finished_at: new Date(START.getTime() - 1000).toISOString() },
    });
    expect(res.statusCode).toBe(400);
    expect((res.json() as { error: { fields: Record<string, string[]> } }).error.fields["finished_at"]).toBeTruthy();
  });
});

describe("rides routes — engine recomputation on PATCH", () => {
  it("re-runs the engine when the mode or start time changes, and rejects disagreeing reports", async () => {
    const { app } = build();
    const rider = await register(app, "recalc");
    const id = await createOwned(app, rider);

    const lying = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { mode: "kick", battery_wh_used: 999 },
    });
    expect(lying.statusCode).toBe(422);
    expect((lying.json() as { error: { fields: Record<string, string[]> } }).error.fields["battery_wh_used"]).toBeTruthy();

    const moved = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { mode: "kick", started_at: START.toISOString(), finished_at: new Date(START.getTime() + 1_200_000).toISOString() },
    });
    expect(moved.statusCode).toBe(200);
    const ride = (moved.json() as { ride: { mode: string; duration_s: number; battery_wh_used: number } }).ride;
    expect(ride.mode).toBe("kick");
    expect(ride.duration_s).toBe(1200);
    expect(ride.battery_wh_used).toBeGreaterThan(0);
  });

  it("accepts a path PATCH whose reported distance agrees with the engine", async () => {
    const { app } = build();
    const rider = await register(app, "agree");
    const id = await createOwned(app, rider);
    const origin: [number, number] = [-33.9, 18.4];
    const north: [number, number] = [-33.9 + 1000 / METRES_PER_DEG_LAT, 18.4];
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: {
        track: [origin, north],
        distance_m: haversine(origin, north),
      },
    });
    expect(res.statusCode).toBe(200);
  });

  it("stores raw_track for the owner and clears it on an explicit null", async () => {
    const { app } = build();
    const rider = await register(app, "rawtrack");
    const north = -33.9 + 1000 / METRES_PER_DEG_LAT;
    const raw: Array<[number, number, number, number]> = [
      [-33.9, 18.4, 0, 0],
      [north, 18.4, 144, 3],
    ];
    const created = await postRide(
      app,
      rider,
      rideBody({
        track: [
          [-33.9, 18.4],
          [north, 18.4],
        ],
        finished_at: new Date(START.getTime() + 144_000).toISOString(),
        raw_track: raw,
      }),
    );
    expect(created.statusCode).toBe(201);
    const ride = (created.json() as { ride: { id: string; raw_track: unknown } }).ride;
    expect(ride.raw_track).toEqual(raw);

    const cleared = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { raw_track: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect((cleared.json() as { ride: { raw_track: unknown } }).ride.raw_track).toBeNull();
  });
});

describe("rides routes — visibility defaults and §14.3 scrubbing", () => {
  it("defaults a new ride to the owner's privacy default, and an explicit value wins", async () => {
    const { app, authStore } = build();
    const rider = await register(app, "defaults");
    const user = authStore.users.get(rider.userId);
    if (!user) throw new Error("user missing");
    user.privacyDefault = "public";

    const byDefault = await postRide(app, rider, rideBody());
    expect((byDefault.json() as { ride: { visibility: string } }).ride.visibility).toBe("public");

    const explicit = await postRide(app, rider, rideBody({ visibility: "private" }));
    expect((explicit.json() as { ride: { visibility: string } }).ride.visibility).toBe("private");
  });

  it("returns the full track to a non-owner when the owner turned start/end hiding off", async () => {
    const { app, authStore } = build();
    const alice = await register(app, "reveal_alice");
    const bob = await register(app, "reveal_bob");
    const user = authStore.users.get(alice.userId);
    if (!user) throw new Error("user missing");
    user.hideStartEnd = false;
    const id = await createOwned(app, alice, { visibility: "public" });

    const res = await app.inject({ method: "GET", url: `/v1/rides/${id}`, headers: { cookie: bob.cookie } });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { ride: { track: unknown[] } }).ride.track).toHaveLength(4);
  });

  it("hides start and end by default when the owner row can no longer be found", async () => {
    const { app, authStore } = build();
    const alice = await register(app, "gone_alice");
    const bob = await register(app, "gone_bob");
    const id = await createOwned(app, alice, { visibility: "public" });
    authStore.users.delete(alice.userId);

    const res = await app.inject({ method: "GET", url: `/v1/rides/${id}`, headers: { cookie: bob.cookie } });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { ride: { track: unknown[] } }).ride.track).toHaveLength(2);
  });

  it("empties a three-point public track for a non-owner", async () => {
    const { app } = build();
    const alice = await register(app, "tiny_alice");
    const bob = await register(app, "tiny_bob");
    const id = await createOwned(app, alice, {
      visibility: "public",
      track: [TRACK[0], TRACK[1], TRACK[2]],
    });
    const res = await app.inject({ method: "GET", url: `/v1/rides/${id}`, headers: { cookie: bob.cookie } });
    expect((res.json() as { ride: { track: unknown[] } }).ride.track).toEqual([]);
  });

  it("404s a followers-only ride to a non-owner, since follows are not yet modelled", async () => {
    const { app } = build();
    const alice = await register(app, "fol_alice");
    const bob = await register(app, "fol_bob");
    const id = await createOwned(app, alice, { visibility: "followers" });
    const res = await app.inject({ method: "GET", url: `/v1/rides/${id}`, headers: { cookie: bob.cookie } });
    expect(res.statusCode).toBe(404);
  });
});

describe("rides routes — seeded ownership-violation fixture", () => {
  it("keeps a privately seeded ride away from every non-owner verb", async () => {
    const { app, rideStore } = build();
    const alice = await register(app, "seed_alice");
    const bob = await register(app, "seed_bob");
    const seeded = await seedPrivateRide(rideStore, alice, START);
    await expectOwnershipHolds(app, alice, bob, seeded.id);
  });
});

describe("rides routes — lost-update races and limits", () => {
  it("404s a PATCH when the store reports the row vanished mid-write", async () => {
    const base = createFakeRideStore();
    const { app } = build({ rideStore: { ...base, update: async () => null } });
    const rider = await register(app, "race_update");
    const id = await createOwned(app, rider);
    const res = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${id}`,
      headers: { ...CSRF, cookie: rider.cookie },
      payload: { visibility: "public" },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: "RIDE_NOT_FOUND" } });
  });

  it("404s a DELETE when the store reports nothing was removed", async () => {
    const base = createFakeRideStore();
    const { app } = build({ rideStore: { ...base, delete: async () => false } });
    const rider = await register(app, "race_delete");
    const id = await createOwned(app, rider);
    const res = await app.inject({ method: "DELETE", url: `/v1/rides/${id}`, headers: { ...CSRF, cookie: rider.cookie } });
    expect(res.statusCode).toBe(404);
  });

  it("429s the 61st upload inside a minute", async () => {
    const { app } = build();
    const rider = await register(app, "flood");
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      statuses.push((await postRide(app, rider, rideBody())).statusCode);
    }
    expect(statuses.slice(0, 60).every((s) => s === 201)).toBe(true);
    expect(statuses[60]).toBe(429);
  });

  it("applies a configured engine tolerance to client-reported metrics", async () => {
    const { app } = build({ engineTolerance: 1000 });
    const rider = await register(app, "loose");
    const res = await postRide(app, rider, rideBody({ battery_wh_used: 999 }));
    expect(res.statusCode).toBe(201);
  });
});
