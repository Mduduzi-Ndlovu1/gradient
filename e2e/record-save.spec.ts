/**
 * P1 record flow (wave-3b): register in the browser context, record a ride
 * against the scripted GPS feed, stop, save through the REAL POST /v1/rides
 * (same-origin → vite /v1 proxy → API), then verify the server recomputed the
 * ride from the stub's ground truth.
 */
import { expect, test, type APIResponse } from "@playwright/test";
import {
  RECORD_GPS_STUB,
  expectedDistanceM,
  installGpsStub,
} from "./helpers/gps.js";

interface RideView {
  id: string;
  mode: string;
  duration_s: number;
  distance_m: number;
  max_speed_kmh: number;
  avg_speed_kmh: number;
  battery_wh_used: number;
  raw_track: [number, number, number][] | null;
}

function uniqueUsername(): string {
  return `e2e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

test(
  "record a ride from the scripted GPS feed and save it end-to-end",
  async ({ page, context }) => {
    // --- Authenticate through the shared cookie context. The register route is
    // CSRF-exempt and sets grad_at in the context's cookie jar, so the page's
    // same-origin fetches carry the session.
    const registree = uniqueUsername();
    const registered: APIResponse = await context.request.post("/v1/auth/register", {
      data: {
        username: registree,
        displayName: "Wave-3b Rider",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);
    const cookies = await context.cookies();
    expect(cookies.map((c) => c.name)).toContain("grad_at");

    // --- Scripted GPS + app.
    const stub = RECORD_GPS_STUB;
    await installGpsStub(page, stub);
    await page.goto("/");
    await page.getByRole("button", { name: "Record", exact: true }).click(); // the tab (only "Record" button while the Plan check tab is up)
    const screen = page.locator("main");
    await expect(page.getByTestId("record-phase")).toHaveText("idle");
    await expect(page.getByTestId("record-gps-error")).toHaveCount(0);

    // --- Record: fixes accrue at 1 Hz; the jump fix must be seen and rejected.
    await screen.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("recording");
    // jumpFixIndex 8 → nine seconds in, the feed delivers the 500 m jump and
    // the tracker adds exactly one jump rejection, zero fast rejections.
    await expect(page.getByTestId("record-rejects")).toHaveText(/^1 \/ 0 \/ 0$/);
    // A little more steady driving so the ride window is comfortably past the
    // jump (accepted fixes continue after the rejected one).
    await page.waitForTimeout(2_000);

    // --- Stop.
    await screen.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("stopped");
    // Real movement was folded (never zero, never inflated by the 500 m jump):
    await expect(page.getByTestId("record-distance")).not.toHaveText(/^0\.0/);
    await expect(page.getByTestId("record-rejects")).toHaveText(/^1 \/ 0 \/ 0$/);
    await expect(page.getByTestId("record-max-speed")).not.toHaveText(/^0\.0/);

    // --- Save through the app (same-origin POST /v1/rides via the dev proxy).
    await screen.getByRole("button", { name: "Save ride", exact: true }).click();
    await expect(page.getByTestId("record-save-result")).toHaveText(
      /^Saved — ride [0-9a-f-]{36}$/,
    );

    // --- The ride exists server-side, derived by the engine from the stub's
    // ground truth: a straight 10 m/s line, so distance ≈ 10 m/s × duration and
    // no leg ever implied a ≥ 40 km/h speed (the 500 m jump would imply 1800).
    const listed = await context.request.get("/v1/rides");
    expect(listed.status()).toBe(200);
    const body = (await listed.json()) as { items: RideView[]; next_cursor: string | null };
    expect(body.items).toHaveLength(1);
    const ride = body.items[0]!;
    expect(ride.mode).toBe("eskate");
    expect(ride.raw_track?.length ?? 0).toBeGreaterThanOrEqual(9);

    const expected = expectedDistanceM(stub, ride.duration_s);
    const slack = Math.max(30, 0.1 * expected); // 30 m / 10 % — sane vs a 500 m jump leg
    expect(Math.abs(ride.distance_m - expected)).toBeLessThan(slack);
    expect(ride.max_speed_kmh).toBeGreaterThan(20); // real 10 m/s legs ≈ 36 km/h
    expect(ride.max_speed_kmh).toBeLessThan(40); // no jump-as-movement spike
    expect(ride.battery_wh_used).toBeGreaterThan(0);
  },
);
