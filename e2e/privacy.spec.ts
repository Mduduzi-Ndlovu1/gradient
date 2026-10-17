/**
 * P5 privacy E2E: during the critical flows (record → save → history, and
 * plan a route), the browser must contact NO third-party host. All traffic
 * stays on the app/API origin. This is the privacy-first-defaults assertion.
 */
import { expect, test } from "@playwright/test";
import { ANCHOR_GPS_STUB, installGpsStub } from "./helpers/gps.js";

function uniqueUsername(): string {
  return `priv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isLocalhostish(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return true; // data:/blob:/about: etc. are not network hosts
  }
  const scheme = u.protocol;
  if (scheme === "data:" || scheme === "blob:" || scheme === "about:" || scheme === "chrome-extension:") {
    return true;
  }
  const host = u.hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "";
}

test.describe("P5 privacy: no third-party requests", () => {
  test("record→save→history and plan contact only the app/API origin", async ({ page, context }) => {
    const requests: string[] = [];
    page.on("request", (req) => requests.push(req.url()));

    const registered = await context.request.post("/v1/auth/register", {
      data: {
        username: uniqueUsername(),
        displayName: "P5 Privacy",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);

    // --- Record → save.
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
    await screen.getByRole("button", { name: "Save ride", exact: true }).click();
    await expect(page.getByTestId("record-save-result")).toHaveText(/^Saved — ride [0-9a-f-]{36}$/);

    // --- History.
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(page.getByTestId("rides-list")).toBeVisible();

    // --- Plan a route.
    await page.getByTestId("tab-plan").click();
    await page.getByTestId("plan-search-from").click();
    await page.getByTestId("plan-from-result-0").click();
    await page.getByTestId("plan-search-to").click();
    await page.getByTestId("plan-to-result-0").click();
    await page.getByTestId("plan-plan-button").click();
    await expect(page.getByTestId("plan-score")).toBeVisible();

    const offenders = requests.filter((u) => !isLocalhostish(u));
    expect(
      offenders,
      `third-party requests detected: ${offenders.join(", ")}`,
    ).toEqual([]);
    // Sanity: we actually captured traffic (not a no-op pass).
    expect(requests.length).toBeGreaterThan(5);
  });
});
