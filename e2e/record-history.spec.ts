/**
 * P1 continuous acceptance flow (wave-3c remediation of docs/P1-SIGNOFF.md
 * FAIL #1): ONE spec that records a ride in the browser, stops, saves it through
 * the real POST /v1/rides, and then proves the Rides tab shows *that* ride with
 * physics matching an INDEPENDENT SPEC.md regression value.
 *
 * The earlier suite split this: record-save stopped at the API (asserting only
 * Wh > 0) and the history spec seeded a *different* ride straight through the
 * API and checked a parity marker. Neither carried the browser-recorded ride
 * into history, and neither compared physics to a SPEC oracle.
 *
 * The oracle here is the SPEC.md anchor itself — "flat, 25 km/h, 1 km → 14.5 Wh".
 * `segWh` is `f(grade, mass, speed) · distance / eff / 3600` (linear in
 * distance), so at a fixed 25 km/h a flat ride costs 14.5 Wh per km at ANY
 * distance. The scripted feed (ANCHOR_GPS_STUB) is a straight, flat line at
 * exactly 25 km/h, so the ride the browser records must satisfy that anchor
 * within the SPEC 5 % band — checked against the constant, not against the app.
 */
import { expect, test } from "@playwright/test";
import { ANCHOR_GPS_STUB, installGpsStub } from "./helpers/gps.js";

/** SPEC.md regression anchor: flat, 25 km/h, 1 km → 14.5 Wh (⇒ 14.5 Wh/km). */
const SPEC_ANCHOR_WH_PER_KM = 14.5;
/** SPEC.md §11.3 oracle tolerance. */
const SPEC_BAND = 0.05;

interface RideView {
  id: string;
  mode: string;
  duration_s: number;
  distance_m: number;
  avg_speed_kmh: number;
  battery_wh_used: number;
}

test.describe("P1 continuous record → persist → history", () => {
  test("history shows the browser-recorded ride with SPEC-anchor physics", async ({
    page,
    context,
  }) => {
    // --- Owner session through the shared cookie context.
    const username = `flow_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const registered = await context.request.post("/v1/auth/register", {
      data: {
        username,
        displayName: "Continuous Flow",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);
    expect((await context.cookies()).map((c) => c.name)).toContain("grad_at");

    // --- Scripted 25 km/h flat feed (no jump: all real movement).
    await installGpsStub(page, ANCHOR_GPS_STUB);
    await page.goto("/");
    await page.getByRole("button", { name: "Record", exact: true }).click(); // the tab
    await expect(page.getByTestId("record-phase")).toHaveText("idle");
    await expect(page.getByTestId("record-gps-error")).toHaveCount(0);

    const screen = page.locator("main");
    await screen.getByRole("button", { name: "Record", exact: true }).click(); // start
    await expect(page.getByTestId("record-phase")).toHaveText("recording");
    await expect(page.getByTestId("record-rejects")).toHaveText(/^0 \/ 0 \/ 0$/);
    // Record ~8 s of fixes at 1 Hz (≈ 55 m at 25 km/h). Deterministic: the
    // on-screen clock is wall-clock seconds since the first accepted fix.
    await expect(page.getByTestId("record-elapsed")).toHaveText(/^(?:[89]|[1-9]\d+) s$/, {
      timeout: 20_000,
    });

    // --- Stop, then save through the app (same-origin POST via the dev proxy).
    await screen.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("stopped");
    await screen.getByRole("button", { name: "Save ride", exact: true }).click();
    const receipt = page.getByTestId("record-save-result");
    await expect(receipt).toHaveText(/^Saved — ride [0-9a-f-]{36}$/);
    // The id the app itself saved — the link that must survive into history.
    const rideId = (await receipt.innerText()).replace("Saved — ride ", "").trim();

    // --- The saved ride exactly as the server recomputed it.
    const listed = await context.request.get("/v1/rides");
    expect(listed.status()).toBe(200);
    const body = (await listed.json()) as { items: RideView[] };
    const ride = body.items.find((r) => r.id === rideId);
    expect(ride, "the ride the browser saved must be listed").toBeTruthy();
    const saved = ride!;
    expect(saved.mode).toBe("eskate");
    expect(saved.distance_m).toBeGreaterThan(20);

    // --- INDEPENDENT SPEC oracle: 14.5 Wh/km at 25 km/h, within the 5% band.
    // Premise first: the feed is a 25 km/h flat line, so the measured average
    // must land on the anchor's speed (this is what makes the anchor apply).
    expect(Math.abs(saved.avg_speed_kmh - 25) / 25).toBeLessThan(SPEC_BAND);
    const whPerKm = saved.battery_wh_used / (saved.distance_m / 1000);
    expect(
      Math.abs(whPerKm - SPEC_ANCHOR_WH_PER_KM) / SPEC_ANCHOR_WH_PER_KM,
      `engine stored ${saved.battery_wh_used.toFixed(3)} Wh over ${saved.distance_m.toFixed(1)} m ` +
        `(= ${whPerKm.toFixed(2)} Wh/km) but the SPEC anchor is ${SPEC_ANCHOR_WH_PER_KM} Wh/km`,
    ).toBeLessThan(SPEC_BAND);

    // --- History must show THAT ride (not the seeded demo), with the server's
    // numbers rendered from the API response.
    await page.getByTestId("tab-rides").click();
    await expect(page.getByTestId("ride-list-window")).toBeVisible();
    await expect(page.getByTestId("history-title")).toHaveText("Ride history");

    const row = page.locator(`[data-ride-id="${rideId}"]`);
    await expect(row).toHaveCount(1);
    await expect(row).toBeVisible();
    const kmLabel = `${(saved.distance_m / 1000).toFixed(2)} km`;
    await expect(row.locator("[data-ride-distance]")).toHaveText(kmLabel);
    await expect(row.locator("[data-ride-wh]")).toContainText(/Wh/i);

    // --- Detail: same ride, client parity agrees, legal footer present (A3).
    await row.click();
    await expect(page.getByTestId("detail-distance")).toHaveText(kmLabel);
    await expect(page.getByTestId("detail-wh")).toContainText(/Wh/i);
    await expect(page.getByTestId("detail-parity")).toHaveAttribute("data-parity", "match");

    const footer = page.locator("#gradient-legal-v1");
    await expect(footer).toBeVisible();
    await expect(footer).toHaveCount(1);
  });
});
