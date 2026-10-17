/**
 * Live-Postgres integration for the rides API (PLAN.md §15.1). Runs ONLY when
 * GRAD_RUN_DB_TESTS=1 with GRAD_DATABASE_URL set (CI provides a PostGIS service).
 * Applies the real migrations, then drives the real PgAuthStore + PgRideStore
 * through HTTP injection — so PostGIS WKT in/out, the keyset cursor SQL, and
 * ownership all get exercised for real.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { MODES, RIDER_KIT_KG, haversine, segWh } from "@gradient/engine";
import { buildServer } from "../../src/server.js";
import { migrate } from "../../src/db/migrate.js";
import { PgRideStore } from "../../src/modules/rides/store.js";
import { expectOwnershipHolds, seedPrivateRide } from "../fixtures/ride-ownership.js";

const LIVE = process.env["GRAD_RUN_DB_TESTS"] === "1" && !!process.env["GRAD_DATABASE_URL"];
const CSRF = { "x-requested-with": "gradient" };
const METRES_PER_DEG_LAT = (Math.PI / 180) * 6_371_000;
const START = new Date("2026-10-02T05:00:00.000Z");

interface Rider {
  userId: string;
  cookie: string;
}

async function register(app: FastifyInstance, username: string): Promise<Rider> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { username, password: "integration-pass" },
  });
  expect(res.statusCode).toBe(201);
  const at = res.cookies.find((c) => c.name === "grad_at")?.value ?? "";
  return { userId: (res.json() as { user: { id: string } }).user.id, cookie: `grad_at=${at}` };
}

describe.skipIf(!LIVE)("postgres-backed rides API", () => {
  it("persists POST/GET/PATCH/DELETE with PostGIS, ownership, and engine parity", async () => {
    const ran = await migrate();
    expect(Array.isArray(ran)).toBe(true);

    const app = buildServer({ jwtSecret: "integration-rides-secret" });
    await app.ready();
    const tag = Date.now().toString(36);
    const alice = await register(app, `int_alice_${tag}`);
    const bob = await register(app, `int_bob_${tag}`);

    // SPEC anchor 1 as a stored ride: flat 1 km, ~25 km/h, no client metrics.
    const track = [
      [-33.9, 18.4],
      [-33.9 + 1000 / METRES_PER_DEG_LAT, 18.4],
    ];
    const distanceM = haversine(track[0] as [number, number], track[1] as [number, number]);
    const durationS = Math.round(distanceM / (25 / 3.6));
    const engineV = (distanceM / durationS) * 3.6;
    const phys = MODES["eskate"]?.phys;
    if (!phys) throw new Error("engine params missing");
    const expectedWh = segWh(distanceM, 0, RIDER_KIT_KG + phys.vehicleKg, engineV, phys);

    const created = await app.inject({
      method: "POST",
      url: "/v1/rides",
      headers: { ...CSRF, cookie: alice.cookie },
      payload: {
        device_id: "int-board",
        mode: "eskate",
        started_at: START.toISOString(),
        finished_at: new Date(START.getTime() + durationS * 1000).toISOString(),
        track,
      },
    });
    expect(created.statusCode).toBe(201);
    const ride = (created.json() as { ride: Record<string, number> & { id: string } }).ride;
    expect(Math.abs((ride["battery_wh_used"] ?? 0) - expectedWh) / expectedWh).toBeLessThan(0.001);
    expect(Math.abs((ride["battery_wh_used"] ?? 0) - 14.5) / 14.5).toBeLessThan(0.05);
    expect(ride["distance_m"]).toBeCloseTo(distanceM, 0);

    // A second ride, so pagination has something to page through.
    const earlier = new Date(START.getTime() - 3_600_000);
    const second = await app.inject({
      method: "POST",
      url: "/v1/rides",
      headers: { ...CSRF, cookie: alice.cookie },
      payload: {
        device_id: "int-board",
        mode: "kick",
        started_at: earlier.toISOString(),
        finished_at: new Date(earlier.getTime() + 120_000).toISOString(),
        track: [
          [-33.9, 18.4],
          [-33.89, 18.41],
        ],
      },
    });
    expect(second.statusCode).toBe(201);

    // Non-owner: private read 404s, writes 403.
    const bobRead = await app.inject({ method: "GET", url: `/v1/rides/${ride.id}`, headers: { cookie: bob.cookie } });
    expect([403, 404]).toContain(bobRead.statusCode);
    const bobPatch = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: bob.cookie },
      payload: { visibility: "public" },
    });
    expect([403, 404]).toContain(bobPatch.statusCode);
    expect(bobPatch.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
    const bobDelete = await app.inject({
      method: "DELETE",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: bob.cookie },
    });
    expect([403, 404]).toContain(bobDelete.statusCode);

    // Owner pagination: newest first, opaque cursor, last page has no cursor.
    const page1 = await app.inject({ method: "GET", url: "/v1/rides?limit=1", headers: { cookie: alice.cookie } });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json() as { items: Array<{ id: string }>; next_cursor: string | null };
    expect(body1.items[0]?.id).toBe(ride.id);
    expect(body1.next_cursor).toBeTruthy();
    const page2 = await app.inject({
      method: "GET",
      url: `/v1/rides?limit=1&cursor=${encodeURIComponent(body1.next_cursor ?? "")}`,
      headers: { cookie: alice.cookie },
    });
    const body2 = page2.json() as { items: Array<{ id: string }>; next_cursor: string | null };
    expect(body2.items).toHaveLength(1);
    expect(body2.next_cursor).toBeNull();

    // Sharing is explicit; a non-owner read then succeeds with §14.3 scrubbing.
    const shared = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: alice.cookie },
      payload: { visibility: "public" },
    });
    expect(shared.statusCode).toBe(200);
    const bobPublic = await app.inject({ method: "GET", url: `/v1/rides/${ride.id}`, headers: { cookie: bob.cookie } });
    expect(bobPublic.statusCode).toBe(200);
    const publicView = (bobPublic.json() as { ride: { track: unknown[]; raw_track: unknown } }).ride;
    expect(publicView.track).toHaveLength(0);
    expect(publicView.raw_track).toBeNull();

    // Path-moving PATCH re-runs the engine (elevation gain follows the new track).
    const moved = await app.inject({
      method: "PATCH",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: alice.cookie },
      payload: {
        track: [
          [-33.9, 18.4],
          [-33.8, 18.5],
          [-33.7, 18.6],
        ],
        track_elev_m: [0, 30, 60],
        started_at: START.toISOString(),
        finished_at: new Date(START.getTime() + durationS * 1000).toISOString(),
      },
    });
    expect(moved.statusCode).toBe(200);
    const movedRide = (moved.json() as { ride: Record<string, number> }).ride;
    expect(movedRide["elev_gain_m"]).toBeCloseTo(60, 3);
    expect(movedRide["distance_m"]).toBeGreaterThan(distanceM);

    // DELETE removes the row; the read then 404s.
    const gone = await app.inject({
      method: "DELETE",
      url: `/v1/rides/${ride.id}`,
      headers: { ...CSRF, cookie: alice.cookie },
    });
    expect(gone.statusCode).toBe(204);
    const afterDelete = await app.inject({ method: "GET", url: `/v1/rides/${ride.id}`, headers: { cookie: alice.cookie } });
    expect(afterDelete.statusCode).toBe(404);

    await app.close();
  });
});

describe.skipIf(!LIVE)("postgres-backed rides ownership (seeded fixture)", () => {
  beforeAll(async () => {
    await migrate();
  });

  it("denies a non-owner every verb against a ride seeded straight into Postgres", async () => {
    const app = buildServer({ jwtSecret: "integration-rides-secret" });
    await app.ready();
    const tag = `${Date.now().toString(36)}_seed`;
    const owner = await register(app, `int_owner_${tag}`);
    const intruder = await register(app, `int_intruder_${tag}`);

    const seeded = await seedPrivateRide(new PgRideStore(), owner, START);
    await expectOwnershipHolds(app, owner, intruder, seeded.id);

    await app.close();
  });

  it("round-trips raw_track through the jsonb column for the owner", async () => {
    const app = buildServer({ jwtSecret: "integration-rides-secret" });
    await app.ready();
    const tag = `${Date.now().toString(36)}_raw`;
    const rider = await register(app, `int_raw_${tag}`);
    const north = -33.9 + 1000 / METRES_PER_DEG_LAT;
    const raw: Array<[number, number, number, number]> = [
      [-33.9, 18.4, 0, 0],
      [north, 18.4, 144, 3],
    ];

    const created = await app.inject({
      method: "POST",
      url: "/v1/rides",
      headers: { ...CSRF, cookie: rider.cookie },
      payload: {
        device_id: "int-raw",
        mode: "eskate",
        started_at: START.toISOString(),
        finished_at: new Date(START.getTime() + 144_000).toISOString(),
        track: [
          [-33.9, 18.4],
          [north, 18.4],
        ],
        raw_track: raw,
      },
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { ride: { id: string } }).ride.id;

    const read = await app.inject({ method: "GET", url: `/v1/rides/${id}`, headers: { cookie: rider.cookie } });
    expect((read.json() as { ride: { raw_track: unknown } }).ride.raw_track).toEqual(raw);

    await app.close();
  });
});
