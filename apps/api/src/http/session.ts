/**
 * Shared session guard (PLAN.md §14.1). Extracted from modules/auth/routes.ts so
 * every guarded module reuses one cookie/JWT check instead of copying it.
 * Throws SessionError with the §9.1 envelope codes the routes already speak.
 */
import type { FastifyRequest } from "fastify";
import { verifyAccessToken } from "../modules/auth/tokens.js";

/** Access-token cookie name (set by modules/auth/routes.ts). */
export const ACCESS_COOKIE = "grad_at";

/** 401 with the auth module's stable code/message pair. */
export class SessionError extends Error {
  readonly code = "INVALID_TOKEN";
  readonly status = 401;

  constructor(message: string) {
    super(message);
  }
}

/** Resolve the caller's user id, or throw SessionError (never returns null). */
export async function requireUserId(req: FastifyRequest, jwtSecret: string): Promise<string> {
  const token: unknown = req.cookies[ACCESS_COOKIE];
  if (typeof token !== "string" || !token) throw new SessionError("Log in first.");
  try {
    return await verifyAccessToken(token, jwtSecret);
  } catch {
    throw new SessionError("Session expired. Log in again.");
  }
}
