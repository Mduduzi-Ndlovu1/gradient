import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/modules/auth/password.js";

describe("argon2id passwords", () => {
  it("round-trips", async () => {
    const hash = await hashPassword("correct-horse-123");
    expect(await verifyPassword(hash, "correct-horse-123")).toBe(true);
  });

  it("rejects the wrong password", async () => {
    const hash = await hashPassword("correct-horse-123");
    expect(await verifyPassword(hash, "wrong")).toBe(false);
  });

  it("rejects garbage hashes without throwing", async () => {
    expect(await verifyPassword("not-a-hash", "whatever")).toBe(false);
  });
});
