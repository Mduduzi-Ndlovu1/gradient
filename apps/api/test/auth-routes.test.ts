import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { createFakeStore } from "./fake-store.js";

const SECRET = "test-secret-for-route-tests";
const CSRF = { "x-requested-with": "gradient" };

async function register(app: FastifyInstance, body: Record<string, string>) {
  return app.inject({ method: "POST", url: "/v1/auth/register", payload: body });
}

describe("auth routes", () => {
  it("register → me → refresh → logout flows with cookies and envelope errors", async () => {
    const app = buildServer({ authStore: createFakeStore(), jwtSecret: SECRET });

    const reg = await register(app, { username: "rider1", password: "eight-chars" });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json() as { user: { id: string }; accessToken: string; refreshToken: string };
    expect(regBody.user).not.toHaveProperty("passwordHash");
    const atCookie = reg.cookies.find((c) => c.name === "grad_at");
    const rtCookie = reg.cookies.find((c) => c.name === "grad_rt");
    expect(atCookie?.httpOnly).toBe(true);
    expect(rtCookie?.httpOnly).toBe(true);

    const me = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { cookie: `grad_at=${atCookie?.value ?? ""}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ user: { username: "rider1" } });

    const meAnon = await app.inject({ method: "GET", url: "/v1/me" });
    expect(meAnon.statusCode).toBe(401);
    expect(meAnon.json()).toMatchObject({ error: { code: "INVALID_TOKEN" } });

    // Refresh is a cookie-authenticated mutation: CSRF header required.
    const noCsrf = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { cookie: `grad_rt=${rtCookie?.value ?? ""}` },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toMatchObject({ error: { code: "CSRF_REQUIRED" } });

    const ref = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { ...CSRF, cookie: `grad_rt=${rtCookie?.value ?? ""}` },
    });
    expect(ref.statusCode).toBe(200);
    const newRt = ref.cookies.find((c) => c.name === "grad_rt")?.value ?? "";

    const out = await app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { ...CSRF, cookie: `grad_rt=${newRt}` },
    });
    expect(out.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      headers: { ...CSRF, cookie: `grad_rt=${newRt}` },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it("rejects bad bodies with the §9.1 envelope", async () => {
    const app = buildServer({ authStore: createFakeStore(), jwtSecret: SECRET });
    const res = await register(app, { username: "x", password: "short" });
    expect(res.statusCode).toBe(400);
    const body = res.json() as { error: { code: string; fields: Record<string, string[]> } };
    expect(body.error.code).toBe("INVALID_BODY");
    expect(body.error.fields["username"]).toBeTruthy();
  });

  it("409s duplicate usernames", async () => {
    const app = buildServer({ authStore: createFakeStore(), jwtSecret: SECRET });
    await register(app, { username: "dup", password: "eight-chars" });
    const again = await register(app, { username: "dup", password: "eight-chars" });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: "USERNAME_TAKEN" } });
  });

  it("401s bad logins without distinguishing cause", async () => {
    const app = buildServer({ authStore: createFakeStore(), jwtSecret: SECRET });
    await register(app, { username: "rider2", password: "eight-chars" });
    const bad = await app.inject({
      method: "POST",
      url: "/v1/auth/login",
      payload: { usernameOrEmail: "rider2", password: "wrong-wrong" },
    });
    expect(bad.statusCode).toBe(401);
    expect(bad.json()).toMatchObject({ error: { code: "INVALID_CREDENTIALS" } });
  });
});
