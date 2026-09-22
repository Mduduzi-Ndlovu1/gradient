/**
 * Auth HTTP layer (PLAN.md §9.2). Zod validates at the boundary; AuthError
 * codes map 1:1 to the §9.1 envelope. Sessions travel as httpOnly cookies
 * AND response bodies (non-browser clients); mutating routes additionally
 * require the CSRF header enforced in server.ts (§14.2).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { envelope } from "../../http/errors.js";
import { AuthError, AuthService } from "./service.js";
import type { AuthStore } from "./store.js";
import { verifyAccessToken } from "./tokens.js";

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;

const registerSchema = z.object({
  username: z.string().regex(USERNAME_RE, "3–30 chars: letters, digits, _ . -"),
  displayName: z.string().max(60).optional(),
  email: z.string().email().max(254).nullish(),
  password: z.string().min(8).max(200),
});

const loginSchema = z.object({
  usernameOrEmail: z.string().min(1).max(254),
  password: z.string().min(1).max(200),
});

export interface AuthRouteOptions {
  store: AuthStore;
  jwtSecret: string;
  isProd: boolean;
}

function zodFields(err: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "body";
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}

function sessionCookies(
  reply: FastifyReply,
  session: { accessToken: string; refreshToken: string },
  isProd: boolean,
): void {
  reply.setCookie("grad_at", session.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 15 * 60,
  });
  reply.setCookie("grad_rt", session.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/v1/auth",
    maxAge: 14 * 24 * 3600,
  });
}

export async function authRoutes(app: FastifyInstance, opts: AuthRouteOptions): Promise<void> {
  const service = new AuthService(opts.store, opts.jwtSecret);
  const authLimit = { max: 30, timeWindow: "1 minute" };

  async function requireUserId(req: FastifyRequest): Promise<string> {
    const token = req.cookies["grad_at"];
    if (!token) throw new AuthError("INVALID_TOKEN", 401, "Log in first.");
    try {
      return await verifyAccessToken(token, opts.jwtSecret);
    } catch {
      throw new AuthError("INVALID_TOKEN", 401, "Session expired. Log in again.");
    }
  }

  app.post("/v1/auth/register", { config: { rateLimit: authLimit } }, async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
    }
    try {
      const session = await service.register(parsed.data);
      sessionCookies(reply, session, opts.isProd);
      return reply.code(201).send({ user: session.user, accessToken: session.accessToken, refreshToken: session.refreshToken });
    } catch (err) {
      if (err instanceof AuthError) return reply.code(err.status).send(envelope(err.code, err.message));
      throw err;
    }
  });

  app.post("/v1/auth/login", { config: { rateLimit: authLimit } }, async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
    }
    try {
      const session = await service.login(parsed.data);
      sessionCookies(reply, session, opts.isProd);
      return reply.send({ user: session.user, accessToken: session.accessToken, refreshToken: session.refreshToken });
    } catch (err) {
      if (err instanceof AuthError) return reply.code(err.status).send(envelope(err.code, err.message));
      throw err;
    }
  });

  app.post("/v1/auth/refresh", { config: { rateLimit: authLimit } }, async (req, reply) => {
    const presented: unknown = req.cookies["grad_rt"];
    if (typeof presented !== "string" || !presented) {
      return reply.code(401).send(envelope("INVALID_TOKEN", "Session expired. Log in again."));
    }
    try {
      const session = await service.refresh(presented);
      sessionCookies(reply, session, opts.isProd);
      return reply.send({ user: session.user, accessToken: session.accessToken, refreshToken: session.refreshToken });
    } catch (err) {
      if (err instanceof AuthError) return reply.code(err.status).send(envelope(err.code, err.message));
      throw err;
    }
  });

  app.post("/v1/auth/logout", async (req, reply) => {
    const presented: unknown = req.cookies["grad_rt"];
    if (typeof presented === "string" && presented) await service.logout(presented);
    reply.clearCookie("grad_at", { path: "/" });
    reply.clearCookie("grad_rt", { path: "/v1/auth" });
    return reply.send({ ok: true });
  });

  app.get("/v1/me", async (req, reply) => {
    try {
      const userId = await requireUserId(req);
      const user = await service.me(userId);
      if (!user) return reply.code(401).send(envelope("INVALID_TOKEN", "Log in first."));
      return reply.send({ user });
    } catch (err) {
      if (err instanceof AuthError) return reply.code(err.status).send(envelope(err.code, err.message));
      throw err;
    }
  });
}
