/**
 * Session tokens (PLAN.md §14.1). Access = short-lived HS256 JWT (15 min);
 * refresh = opaque 256-bit token, sha256-hashed at rest, rotated on every use
 * with family revocation on reuse.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import * as jose from "jose";

export const ACCESS_TTL = "15m";
export const REFRESH_TTL_MS = 14 * 24 * 3600 * 1000;

export async function signAccessToken(userId: string, secret: string): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new jose.SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TTL)
    .sign(key);
}

/** Returns the user id (sub), or throws on invalid/expired token. */
export async function verifyAccessToken(token: string, secret: string): Promise<string> {
  const key = new TextEncoder().encode(secret);
  const { payload } = await jose.jwtVerify(token, key);
  if (typeof payload.sub !== "string" || !payload.sub) throw new Error("missing sub");
  return payload.sub;
}

export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newFamilyId(): string {
  return randomUUID();
}
