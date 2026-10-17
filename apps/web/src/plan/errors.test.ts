/**
 * Plan-surface error classification (P5 TDD slice 2, RED first).
 *
 * The geo proxy is the only thing between the rider and a map service, so its
 * failures are the ones a rider actually hits: the upstream provider is down
 * (502 GEO_PROVIDER_ERROR), the network is gone, the session expired (401), or
 * the rider made a mistake and needs a different instruction ("pick a start
 * first"). Collapsing all four into one red string hides the only case where
 * retrying is the right advice, so the screen classifies them and marks the
 * provider case with its own testid (`plan-provider-error`).
 */
import { describe, expect, it } from "vitest";
import { GeoApiError } from "./client.js";
import { classifyPlanError } from "./errors.js";

describe("classifyPlanError", () => {
  it("marks an upstream 502 from the geo proxy as a provider failure", () => {
    const err = new GeoApiError(502, "GEO_PROVIDER_ERROR", "The map service failed. Try again.");
    const out = classifyPlanError(err);
    expect(out.kind).toBe("provider");
    expect(out.text).toMatch(/map service/i);
    expect(out.text).toMatch(/try again/i);
  });

  it("marks any 5xx as a provider failure (proxy may speak a different code)", () => {
    expect(classifyPlanError(new GeoApiError(503, "UNKNOWN", "nope")).kind).toBe("provider");
  });

  it("marks a dead network as a provider failure", () => {
    const out = classifyPlanError(new TypeError("Failed to fetch"));
    expect(out.kind).toBe("provider");
    expect(out.text).toMatch(/connection|reach/i);
  });

  it("keeps a 429 (rate limited) on the input side so the rider waits, not the app", () => {
    const err = new GeoApiError(429, "RATE_LIMITED", "Too many requests. Slow down.");
    const out = classifyPlanError(err);
    expect(out.kind).toBe("input");
    expect(out.text).toMatch(/slow down|wait/i);
  });

  it("keeps a 401 on the input side: the session must be re-established", () => {
    const err = new GeoApiError(401, "INVALID_TOKEN", "Log in first.");
    const out = classifyPlanError(err);
    expect(out.kind).toBe("input");
    expect(out.text).toMatch(/log in/i);
  });

  it("never leaks a raw exception string for an unknown failure", () => {
    const out = classifyPlanError(new Error("ECONNRESET at 10.0.0.7:5432"));
    expect(out.kind).toBe("provider");
    expect(out.text).not.toContain("10.0.0.7");
  });

  it("handles a non-Error rejection value", () => {
    expect(classifyPlanError("boom").kind).toBe("provider");
  });
});