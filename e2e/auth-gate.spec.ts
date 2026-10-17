/**
 * P5 auth-gate E2E: session-guarded API routes reject an unauthenticated
 * request with 401 (not 404 — the route exists and is guarded, not missing).
 * This is the security floor for every `/v1/*` endpoint that touches a rider's
 * data or the map proxy.
 */
import { expect, test } from "@playwright/test";

test.describe("P5 auth gate", () => {
  test("unauthenticated requests to session-guarded routes return 401, not 404", async ({
    request,
  }) => {
    const geo = await request.get("/v1/geo/geocode?q=Sea+Point");
    expect(geo.status()).toBe(401);

    const route = await request.post("/v1/geo/route", {
      data: { from: { lat: -33.9, lon: 18.4 }, to: { lat: -33.95, lon: 18.38 } },
    });
    expect(route.status()).toBe(401);

    const rides = await request.get("/v1/rides");
    expect(rides.status()).toBe(401);

    // Sanity: a genuinely unknown route is still 404, proving 401 above is a guard.
    const bogus = await request.get("/v1/this-route-does-not-exist");
    expect(bogus.status()).toBe(404);
  });
});
