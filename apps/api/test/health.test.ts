import { describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";

describe("GET /v1/health", () => {
  it("returns ok", async () => {
    const app = buildServer();
    const res = await app.inject({ method: "GET", url: "/v1/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, service: "gradient-api" });
  });
});
