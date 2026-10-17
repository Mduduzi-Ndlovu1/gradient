/**
 * Seeded ownership-violation fixture (WO-P1-D1). A ride is written straight into
 * the store as its owner, then a second rider drives every rides verb against
 * it. Shared by the route suite (fake store, runs everywhere) and the
 * live-Postgres suite (CI), so a broken ownership gate fails both.
 */
import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import type { NewRideRow, RideRow, RideStore } from "../../src/modules/rides/store.js";

export const OWNERSHIP_CSRF = { "x-requested-with": "gradient" };

export interface Actor {
  userId: string;
  cookie: string;
}

/** A private 2-point ride inserted directly, bypassing the HTTP write path. */
export async function seedPrivateRide(store: RideStore, owner: Actor, startedAt: Date): Promise<RideRow> {
  const input: NewRideRow = {
    userId: owner.userId,
    deviceId: "seeded-board",
    mode: "eskate",
    startedAt,
    finishedAt: new Date(startedAt.getTime() + 144_000),
    durationS: 144,
    distanceM: 1000,
    elevGainM: 0,
    maxSpeedKmh: 25,
    avgSpeedKmh: 25,
    batteryWhUsed: 14.5,
    boardConfig: {},
    track: [
      [-33.9, 18.4],
      [-33.891, 18.4],
    ],
    rawTrack: null,
    visibility: "private",
  };
  return store.create(input);
}

/**
 * Asserts a non-owner cannot see, change, or remove a private ride, and that
 * the owner still sees it untouched afterwards.
 */
export async function expectOwnershipHolds(
  app: FastifyInstance,
  owner: Actor,
  intruder: Actor,
  rideId: string,
): Promise<void> {
  const url = `/v1/rides/${rideId}`;

  const read = await app.inject({ method: "GET", url, headers: { cookie: intruder.cookie } });
  expect(read.statusCode).toBe(404);
  expect(read.json()).toMatchObject({ error: { code: "RIDE_NOT_FOUND" } });

  const patch = await app.inject({
    method: "PATCH",
    url,
    headers: { ...OWNERSHIP_CSRF, cookie: intruder.cookie },
    payload: { visibility: "public" },
  });
  expect(patch.statusCode).toBe(403);
  expect(patch.json()).toMatchObject({ error: { code: "FORBIDDEN" } });

  const remove = await app.inject({
    method: "DELETE",
    url,
    headers: { ...OWNERSHIP_CSRF, cookie: intruder.cookie },
  });
  expect(remove.statusCode).toBe(403);

  const list = await app.inject({ method: "GET", url: "/v1/rides", headers: { cookie: intruder.cookie } });
  const listed = (list.json() as { items: Array<{ id: string }> }).items.map((r) => r.id);
  expect(listed).not.toContain(rideId);

  const ownerRead = await app.inject({ method: "GET", url, headers: { cookie: owner.cookie } });
  expect(ownerRead.statusCode).toBe(200);
  expect((ownerRead.json() as { ride: { visibility: string } }).ride.visibility).toBe("private");
}
