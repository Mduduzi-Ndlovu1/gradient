/**
 * P5 restore-drill (testable half). A live `pg_dump`/Postgres restore is NOT
 * runnable on this host (no Docker, no Postgres, no map toolchain — see
 * docs/testing/p5.tdd.md "Not verified here"). The testable half of the P5
 * acceptance row "restore drill reproduces the engine oracle against a known
 * ride" is: seed a known ride through the same in-memory API the E2E host uses,
 * then re-derive the engine output from the ride's own input and assert the
 * persisted Wh matches the engine oracle within 0.1%. If a future restore drill
 * against a real Postgres DB does not reproduce these numbers, that drill fails.
 */
import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { MODES, RIDER_KIT_KG, haversine, segWh } from "@gradient/engine";
import { buildServer } from "../src/server.js";
import { ENGINE_MODE_KEY } from "../src/modules/rides/recompute.js";
import type { LatLon, RideMode } from "../src/modules/rides/schema.js";
import { createFakeStore } from "./fake-store.js";
import { createFakeRideStore } from "./fake-ride-store.js";

const SECRET = "restore-drill-secret";
const CSRF = { "x-requested-with": "gradient" };
const METRES_PER_DEG_LAT = (Math.PI / 180) * 6_371_000;
const START = new Date("2026-10-01T06:00:00.000Z");

function build(): FastifyInstance {
  return buildServer({ authStore: createFakeStore(), rideStore: createFakeRideStore(), jwtSecret: SECRET });
}

async function register(app: FastifyInstance, username: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { username, password: "eight-chars" },
  });
  expect(res.statusCode).toBe(201);
  const at = res.cookies.find((c) => c.name === "grad_at")?.value ?? "";
  return `grad_at=${at}`;
}

describe("P5 restore drill — engine oracle reproducibility (in-memory half)", () => {
  it("a known ride's persisted Wh reproduces the engine oracle within 0.1%", async () => {
    const app = build();
    const cookie = await register(app, "restore_drill_rider");

    // Known ride: flat 25 km/h, 1 km — the SPEC.md anchor (14.5 Wh).
    const mode: RideMode = "eskate";
    const metres = 1000;
    const rise = 0;
    const speedKmh = 25;
    const track: LatLon[] = [
      [-33.9, 18.4],
      [-33.9 + metres / METRES_PER_DEG_LAT, 18.4],
    ];
    const origin = track[0]!;
    const end = track[1]!;
    const distanceM = haversine(origin, end);
    const durationS = Math.max(1, Math.round(distanceM / (speedKmh / 3.6)));
    const startedAt = START;
    const finishedAt = new Date(startedAt.getTime() + durationS * 1000);
    const engineSpeedKmh = (distanceM / durationS) * 3.6;
    const phys = MODES[ENGINE_MODE_KEY[mode]]?.phys;
    if (!phys) throw new Error("no engine params");
    const oracleWh = segWh(distanceM, rise / Math.max(1, distanceM), RIDER_KIT_KG + phys.vehicleKg, engineSpeedKmh, phys);

    const res = await app.inject({
      method: "POST",
      url: "/v1/rides",
      headers: { ...CSRF, cookie },
      payload: {
        device_id: "restore-drill-board",
        mode,
        started_at: startedAt.toISOString(),
        finished_at: finishedAt.toISOString(),
        board_config: { capWh: 336, climbLimit: 30, brakeLimit: 12 },
        track,
        track_elev_m: [0, rise],
      },
    });
    expect(res.statusCode).toBe(201);
    const ride = (res.json() as { ride: { battery_wh_used: number; id: string } }).ride;

    // Persisted Wh must reproduce the engine oracle within 0.1% — the exact
    // property a real restore drill must also satisfy against a known ride.
    expect(Math.abs(ride.battery_wh_used - oracleWh) / oracleWh).toBeLessThan(0.001);
    // And the SPEC anchor band (5%).
    expect(Math.abs(ride.battery_wh_used - 14.5) / 14.5).toBeLessThan(0.05);
  });
});
