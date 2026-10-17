/**
 * P1 history flow (wave-3b): seed a ride straight through the API (so the
 * numbers on screen are the server engine's own), then prove the app lists it,
 * opens its detail, reproduces the save-time verdict, and carries the mandatory
 * `gradient-legal-v1` footer on that route-showing surface (WO-P1-A3).
 *
 * Locators were reconciled with the shipped WO-P1-A2 markup (data-ride-* on the
 * rows, detail-* on the detail view) and with WO-P1-A3's footer id.
 */
import { expect, test, type APIResponse } from "@playwright/test";

const RUN_ID = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

test.describe("P1 ride history", () => {
  test("history lists the saved ride and its detail reproduces the save-time verdict", async ({
    page,
    context,
  }) => {
    // --- Owner session + one seeded ride: a straight 10 m/s line, 200 s of
    // 1 Hz fixes ≈ 2.0 km, recomputed server-side at save time.
    const registered = await context.request.post("/v1/auth/register", {
      data: {
        username: `hist_${RUN_ID()}`,
        displayName: "History E2E",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);
    expect((await context.cookies()).map((c) => c.name)).toContain("grad_at");

    const ticks = 200;
    const PER_DEG_LAT = 111_320;
    const COS = Math.cos((-33.9249 * Math.PI) / 180);

    const trueTrack: [number, number][] = [];
    const rawTrack: [number, number, number][] = [];
    for (let n = 0; n < ticks; n++) {
      const lonDeg = 18.4241 + (n * 10) / (COS * PER_DEG_LAT);
      trueTrack.push([-33.9249, lonDeg]);
      rawTrack.push([-33.9249, lonDeg, n]);
    }

    const startedIso = new Date(Date.now() - (ticks + 5) * 1000).toISOString();
    const finishedIso = new Date(Date.now() - 5 * 1000).toISOString();
    const created: APIResponse = await context.request.post("/v1/rides", {
      headers: { "X-Requested-With": "gradient" },
      data: {
        device_id: `hist-device-${RUN_ID()}`,
        mode: "eskate",
        started_at: startedIso,
        finished_at: finishedIso,
        board_config: {},
        track: trueTrack,
        raw_track: rawTrack,
      },
    });
    expect(created.status()).toBe(201);
    const createdBody = (await created.json()) as {
      ride: { id: string; distance_m: number; battery_wh_used: number };
    };
    const rideId = createdBody.ride.id;
    expect(createdBody.ride.distance_m).toBeGreaterThanOrEqual(1_900); // ~2.0 km, engine-derived
    expect(createdBody.ride.battery_wh_used).toBeGreaterThan(0);

    // --- The app must show it, sourced from the API (not the seeded demo).
    await page.goto("/");
    await page.getByTestId("tab-rides").click();

    await expect(page.getByTestId("ride-list-window")).toBeVisible();
    await expect(page.getByTestId("history-title")).toHaveText("Ride history");

    const row = page.locator(`[data-ride-id="${rideId}"]`);
    await expect(row).toBeVisible();
    // Distance + Wh rendered from the server's engine values. Derive the label
    // from the value the API returned instead of hardcoding it (1990 m → 1.99 km).
    const kmLabel = `${(createdBody.ride.distance_m / 1000).toFixed(2)} km`;
    await expect(row.locator("[data-ride-distance]")).toHaveText(kmLabel);
    await expect(row.locator("[data-ride-wh]")).toContainText(/Wh/i);

    // --- Detail: same ride, engine verdict reproduced, footer present.
    await row.click();
    await expect(page.getByTestId("detail-distance")).toHaveText(kmLabel);
    await expect(page.getByTestId("detail-wh")).toContainText(/Wh/i);
    await expect(page.getByTestId("detail-verdict")).toBeVisible();

    // Flat seeded ride: the client recompute must agree with what the server
    // stored at save time. A mismatch here is a real parity failure, not noise.
    await expect(page.getByTestId("detail-parity")).toHaveAttribute("data-parity", "match");

    // WO-P1-A3 acceptance: the legal footer is on the route-showing surface,
    // collapsed by default and one tap from the full text.
    const footer = page.locator("#gradient-legal-v1");
    await expect(footer).toBeVisible();
    await expect(footer).toHaveCount(1);
    await footer.getByRole("button", { name: /legal note/i }).click();
    await expect(footer).toContainText(/National Road Traffic Act 93 of 1996/);

    // The server's own rows agree with what is on screen.
    const listed = await context.request.get("/v1/rides");
    expect(listed.status()).toBe(200);
    const body = (await listed.json()) as {
      items: Array<{ id: string; distance_m: number; battery_wh_used: number }>;
    };
    expect(body.items.some((r) => r.id === rideId && r.distance_m >= 1_900)).toBe(true);
  });
});
