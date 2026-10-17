/**
 * P2 offline record-then-sync E2E (TDD slice 4): record against the scripted
 * GPS feed, go offline, save (must queue instead of failing), come back
 * online, and the queued ride syncs with zero manual steps — the sync receipt
 * appears on its own and the server lists the ride.
 */
import { expect, test } from "@playwright/test";
import { ANCHOR_GPS_STUB, installGpsStub } from "./helpers/gps.js";

function uniqueUsername(): string {
  return `off_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

test.describe("P2 offline record then auto-sync", () => {
  test("a ride recorded offline syncs on reconnect with zero manual steps", async ({
    page,
    context,
  }) => {
    const registered = await context.request.post("/v1/auth/register", {
      data: {
        username: uniqueUsername(),
        displayName: "P2 Offline",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);

    await installGpsStub(page, ANCHOR_GPS_STUB);
    await page.goto("/");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    const screen = page.locator("main");
    await expect(page.getByTestId("record-phase")).toHaveText("idle");

    await screen.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("recording");
    await expect(page.getByTestId("record-elapsed")).toHaveText(/^(?:[2-9]|[1-9]\d+) s$/, {
      timeout: 20_000,
    });
    await screen.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(page.getByTestId("record-phase")).toHaveText("stopped");

    // --- Offline: the save must queue, not fail.
    await context.setOffline(true);
    await screen.getByRole("button", { name: "Save ride", exact: true }).click();
    await expect(page.getByTestId("record-save-result")).toHaveText(
      "Queued offline — will sync automatically.",
    );
    await expect(page.getByTestId("record-offline-pending")).toContainText("1 ride waiting to sync");

    // --- Reconnect: zero manual steps — the `online` event flushes the queue.
    await context.setOffline(false);
    await expect(page.getByTestId("record-sync-result")).toHaveText(
      /^Synced — ride [0-9a-f-]{36}$/,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId("record-offline-pending")).toHaveCount(0);

    const listed = await context.request.get("/v1/rides");
    expect(listed.status()).toBe(200);
    const body = (await listed.json()) as { items: { id: string }[] };
    expect(body.items).toHaveLength(1);
  });
});
