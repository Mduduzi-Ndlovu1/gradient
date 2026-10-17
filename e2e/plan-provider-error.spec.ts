/**
 * P5 plan-surface provider failure E2E (TDD slice 2): the map service behind
 * `/v1/geo/*` fails, and the rider gets a *classified, visible* error instead of
 * a blank screen or a crashed tab.
 *
 * The failure is forced at the network edge with `page.route(...).fulfill(502)`,
 * so the whole real path runs — client → same-origin fetch → vite /v1 proxy —
 * and only the upstream response is replaced. What is asserted:
 *   - the provider-failure surface (`plan-provider-error`) is visible and says
 *     the map service failed (retryable advice, not a stack trace);
 *   - no score panel is rendered (a stale/half score is worse than none);
 *   - the button is usable again and NO unhandled page error was raised;
 *   - a retry after the provider recovers scores normally — the screen is not
 *     wedged, which is the difference between "did not crash" and "recovers".
 */
import { expect, test } from "@playwright/test";
import type { APIContext, Page } from "@playwright/test";

const GEO_502 = {
  status: 502,
  contentType: "application/json",
  body: JSON.stringify({
    error: { code: "GEO_PROVIDER_ERROR", message: "The map service failed. Try again." },
  }),
};

function uniqueUsername(): string {
  return `p5err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function register(context: APIContext): Promise<void> {
  const registered = await context.request.post("/v1/auth/register", {
    data: {
      username: uniqueUsername(),
      displayName: "P5 Provider Error",
      password: "correct-horse-battery-staple",
    },
  });
  expect(registered.status()).toBe(201);
}

/** Pick start+destination from the stub provider's search results. */
async function pickRoute(page: Page): Promise<void> {
  await page.getByTestId("plan-search-from").click();
  await page.getByTestId("plan-from-result-0").click();
  await page.getByTestId("plan-search-to").click();
  await page.getByTestId("plan-to-result-0").click();
  await expect(page.getByTestId("plan-waypoints")).toContainText("From: Sea Point");
}

test.describe("P5 plan surface: map provider failure", () => {
  test("a 502 from /v1/geo/route shows a provider error, keeps the tab alive and recovers", async ({
    page,
    context,
  }) => {
    await register(context);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await page.getByTestId("tab-plan").click();
    await pickRoute(page);

    // --- The upstream map service is down.
    await page.route("**/v1/geo/route", (route) => route.fulfill(GEO_502));
    await page.getByTestId("plan-plan-button").click();

    const providerError = page.getByTestId("plan-provider-error");
    await expect(providerError).toBeVisible();
    await expect(providerError).toContainText(/map service/i);
    // The alert container still carries the generic surface + role.
    await expect(providerError.locator("xpath=..")).toHaveAttribute("data-testid", "plan-error");
    await expect(page.getByRole("alert")).toHaveCount(1);
    // No half-built score: a failed plan must not leave numbers on screen.
    await expect(page.getByTestId("plan-score")).toHaveCount(0);
    // The tab is usable, not wedged on "Planning…".
    await expect(page.getByTestId("plan-plan-button")).toBeEnabled();
    await expect(page.getByTestId("plan-plan-button")).toHaveText("Plan route");
    expect(pageErrors, "a provider 502 must not raise an unhandled page error").toEqual([]);

    // --- The provider recovers; a retry scores, with no manual reload.
    await page.unroute("**/v1/geo/route");
    await page.getByTestId("plan-plan-button").click();
    await expect(page.getByTestId("plan-score")).toBeVisible();
    await expect(page.getByTestId("plan-provider-error")).toHaveCount(0);
    await expect(page.getByTestId("plan-verdict")).toContainText(/^(OK|Caution|Stop)/);
    expect(pageErrors).toEqual([]);
  });

  test("a 502 from /v1/geo/geocode shows the same provider surface on search", async ({
    page,
    context,
  }) => {
    await register(context);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.route("**/v1/geo/geocode*", (route) => route.fulfill(GEO_502));
    await page.goto("/");
    await page.getByTestId("tab-plan").click();
    await page.getByTestId("plan-search-from").click();

    await expect(page.getByTestId("plan-provider-error")).toBeVisible();
    await expect(page.getByTestId("plan-provider-error")).toContainText(/map service/i);
    // No stale hit list from the failed search.
    await expect(page.getByTestId("plan-from-result-0")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});