/**
 * P2 plan-a-route E2E (TDD slice 4): search Sea Point → Camps Bay, pick the
 * first results, plan through the real geo proxy (same-origin → vite /v1
 * proxy → api stub provider), and assert the engine score + verdict render.
 * Then draw-a-route mode: three canvas clicks score the same pipeline.
 * No sleeps; all waits are assertion polls on stable testids.
 */
import { expect, test } from "@playwright/test";

function uniqueUsername(): string {
  return `plan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

test.describe("P2 plan a route and score it", () => {
  test("search → plan → score → verdict, then draw-a-route scores", async ({
    page,
    context,
  }) => {
    const registree = uniqueUsername();
    const registered = await context.request.post("/v1/auth/register", {
      data: {
        username: registree,
        displayName: "P2 Planner",
        password: "correct-horse-battery-staple",
      },
    });
    expect(registered.status()).toBe(201);

    await page.goto("/");
    await page.getByTestId("tab-plan").click();

    // --- Search flow: the stub provider knows both Cape Town fixtures.
    await page.getByTestId("plan-search-from").click();
    await page.getByTestId("plan-from-result-0").click();
    await expect(page.getByTestId("plan-waypoints")).toContainText("From: Sea Point");
    await page.getByTestId("plan-search-to").click();
    await page.getByTestId("plan-to-result-0").click();
    await expect(page.getByTestId("plan-waypoints")).toContainText("To: Camps Bay");

    await page.getByTestId("plan-plan-button").click();
    await expect(page.getByTestId("plan-score")).toBeVisible();
    await expect(page.getByTestId("plan-distance")).toHaveText(/^\d+\.\d\d km$/);
    await expect(page.getByTestId("plan-energy")).toContainText(/Wh/);
    const verdict = await page.getByTestId("plan-verdict").innerText();
    expect(verdict).toMatch(/^(OK|Caution|Stop) — /);

    const footer = page.locator("#gradient-legal-v1");
    await expect(footer).toBeVisible();

    // --- Draw-a-route mode: three canvas clicks, then the same pipeline.
    await page.getByTestId("plan-draw-toggle").click();
    const canvas = page.getByTestId("plan-draw-canvas");
    await expect(canvas).toBeVisible();
    await canvas.click({ position: { x: 120, y: 120 } });
    await canvas.click({ position: { x: 200, y: 180 } });
    await canvas.click({ position: { x: 300, y: 140 } });
    await expect(page.getByTestId("plan-draw-count")).toHaveText("3 waypoints");
    await page.getByTestId("plan-draw-score").click();
    await expect(page.getByTestId("plan-score")).toBeVisible();
    await expect(page.getByTestId("plan-distance")).toHaveText(/^\d+\.\d\d km$/);
    await expect(page.getByTestId("plan-verdict")).toContainText(/^(OK|Caution|Stop)/);
  });
});
