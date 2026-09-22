import { describe, expect, it } from "vitest";
import { AuthError, AuthService } from "../src/modules/auth/service.js";
import { createFakeStore } from "./fake-store.js";

const SECRET = "test-secret-for-service-tests";

async function registered() {
  const store = createFakeStore();
  const service = new AuthService(store, SECRET);
  const session = await service.register({
    username: "eskater",
    email: "eskater@example.com",
    password: "battery-stays-home",
  });
  return { store, service, session };
}

describe("register", () => {
  it("creates a private-by-default user and issues a session", async () => {
    const { session } = await registered();
    expect(session.user.username).toBe("eskater");
    expect(session.user.privacyDefault).toBe("private");
    expect(session.accessToken).toBeTruthy();
    expect(session.refreshToken).toBeTruthy();
    expect(session.user).not.toHaveProperty("passwordHash");
  });

  it("rejects duplicate usernames (case-insensitive, like citext)", async () => {
    const { service } = await registered();
    await expect(service.register({ username: "ESKATER", password: "another-pass-1" })).rejects.toMatchObject({
      code: "USERNAME_TAKEN",
      status: 409,
    });
  });

  it("rejects duplicate emails", async () => {
    const { service } = await registered();
    await expect(
      service.register({ username: "other", email: "ESKATER@example.com", password: "another-pass-1" }),
    ).rejects.toMatchObject({ code: "EMAIL_TAKEN", status: 409 });
  });
});

describe("login", () => {
  it("accepts username or email", async () => {
    const { service } = await registered();
    await expect(service.login({ usernameOrEmail: "eskater", password: "battery-stays-home" })).resolves.toBeTruthy();
    await expect(
      service.login({ usernameOrEmail: "eskater@example.com", password: "battery-stays-home" }),
    ).resolves.toBeTruthy();
  });

  it("rejects wrong passwords and unknown users identically", async () => {
    const { service } = await registered();
    await expect(service.login({ usernameOrEmail: "eskater", password: "nope-nope-nope" })).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
      status: 401,
    });
    await expect(service.login({ usernameOrEmail: "ghost", password: "nope-nope-nope" })).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
      status: 401,
    });
  });
});

describe("refresh rotation", () => {
  it("rotates and the old token dies", async () => {
    const { service, session } = await registered();
    const next = await service.refresh(session.refreshToken);
    expect(next.refreshToken).not.toBe(session.refreshToken);
    await expect(service.refresh(session.refreshToken)).rejects.toMatchObject({ status: 401 });
  });

  it("reusing a rotated token burns the whole family", async () => {
    const { service, session } = await registered();
    const next = await service.refresh(session.refreshToken);
    // Attacker replays the already-rotated token:
    await expect(service.refresh(session.refreshToken)).rejects.toBeInstanceOf(AuthError);
    // The legitimate new token is dead too — user must log in again.
    await expect(service.refresh(next.refreshToken)).rejects.toMatchObject({ status: 401 });
  });

  it("rejects unknown tokens", async () => {
    const { service } = await registered();
    await expect(service.refresh("garbage")).rejects.toMatchObject({ status: 401 });
  });
});

describe("logout", () => {
  it("kills the family; unknown tokens are a no-op", async () => {
    const { service, session } = await registered();
    await service.logout(session.refreshToken);
    await expect(service.refresh(session.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(service.logout("garbage")).resolves.toBeUndefined();
  });
});
