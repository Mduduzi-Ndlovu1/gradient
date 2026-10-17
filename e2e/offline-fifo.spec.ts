/**
 * P5 offline FIFO E2E: two rides recorded while offline queue in order, then
 * both sync on reconnect with zero manual steps. FIFO ordering of the queue
 * itself is proven at unit level (see docs/verification/P2-REVERIFY.md and
 * apps/web/src/offline/queue.ts); this spec proves the end-to-end two-ride
 * behaviour and the zero-click reconnect.
 */
import { expect, test } from "@playwright/test";
import { ANCHOR_GPS_STUB, installGpsStub } from "./helpers/gps.js";

function uniqueUsername(): string {
  return `offfifo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

test.describe("P5 offline FIFO two-ride sync", () => {
  test("two offline rides sync on reconnect with zero manual steps", async ({ page, context }) => {
    const registered = await context.request.post("/v1/auth/register", {
      data: {
        username: uniqueUsername(),
        displayName: "P5 Offline FIFO",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);

    await installGpsStub(page, ANCHOR_GPS_STUB);
    await page.goto("/");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    const screen = page.locator("main");
    await expect(page.getByTestId("record-phase")).toHaveText("idle");

    // --- Ride 1.
    await screen.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("recording");
    await expect(page.getByTestId("record-elapsed")).toHaveText(/^(?:[2-9]|[1-9]\d+) s$/, {
      timeout: 20_000,
    });
    await screen.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("stopped");

    await context.setOffline(true);
    await screen.getByRole("button", { name: "Save ride", exact: true }).click();
    await expect(page.getByTestId("record-save-result")).toHaveText(
      "Queued offline — will sync automatically.",
    );
    await expect(page.getByTestId("record-offline-pending")).toContainText("1 ride waiting to sync");

    // --- Ride 2 (no reload; "Record new ride" starts a fresh ride).
    await screen.getByRole("button", { name: "Record new ride", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("recording");
    await expect(page.getByTestId("record-elapsed")).toHaveText(/^(?:[2-9]|[1-9]\d+) s$/, {
      timeout: 20_000,
    });
    await screen.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("stopped");

    await screen.getByRole("button", { name: "Save ride", exact: true }).click();
    await expect(page.getByTestId("record-save-result")).toHaveText(
      "Queued offline — will sync automatically.",
    );
    await expect(page.getByTestId("record-offline-pending")).toContainText("2 rides waiting to sync");

    // --- Reconnect: zero manual steps.
    await context.setOffline(false);
    await expect(page.getByTestId("record-offline-pending")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("record-sync-result")).toHaveText(/^Synced — ride [0-9a-f-]{36}$/, {
      timeout: 30_000,
    });

    const listed = await context.request.get("/v1/rides");
    expect(listed.status()).toBe(200);
    const body = (await listed.json()) as { items: { id: string }[] };
    expect(body.items).toHaveLength(2);
  });
});
