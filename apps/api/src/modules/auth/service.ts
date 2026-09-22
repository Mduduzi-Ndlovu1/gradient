/**
 * Auth business logic (PLAN.md §14.1–§14.3). Pure against the AuthStore
 * interface — no HTTP, no SQL here. Throws AuthError with stable codes that
 * routes translate 1:1 into the §9.1 envelope.
 */
import { hashPassword, verifyPassword } from "./password.js";
import type { AuthStore, UserRow } from "./store.js";
import {
  REFRESH_TTL_MS,
  hashToken,
  newFamilyId,
  newRefreshToken,
  signAccessToken,
} from "./tokens.js";

export class AuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarKey: string | null;
  privacyDefault: UserRow["privacyDefault"];
}

export interface Session {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatarKey: row.avatarKey,
    privacyDefault: row.privacyDefault,
  };
}

export class AuthService {
  private readonly store: AuthStore;
  private readonly jwtSecret: string;

  constructor(store: AuthStore, jwtSecret: string) {
    this.store = store;
    this.jwtSecret = jwtSecret;
  }

  async register(input: {
    username: string;
    displayName?: string | undefined;
    email?: string | null | undefined;
    password: string;
  }): Promise<Session> {
    if (await this.store.findUserByUsername(input.username)) {
      throw new AuthError("USERNAME_TAKEN", 409, "That username is taken.");
    }
    if (input.email && (await this.store.findUserByEmail(input.email))) {
      throw new AuthError("EMAIL_TAKEN", 409, "That email is already registered.");
    }
    const user = await this.store.createUser({
      username: input.username,
      displayName: input.displayName?.trim() || input.username,
      email: input.email?.trim() || null,
      passwordHash: await hashPassword(input.password),
    });
    return this.issueSession(user);
  }

  async login(input: { usernameOrEmail: string; password: string }): Promise<Session> {
    const user =
      (await this.store.findUserByUsername(input.usernameOrEmail)) ??
      (await this.store.findUserByEmail(input.usernameOrEmail));
    if (!user || !(await verifyPassword(user.passwordHash, input.password))) {
      // Same code either way — no oracle for account enumeration.
      throw new AuthError("INVALID_CREDENTIALS", 401, "Wrong username or password.");
    }
    return this.issueSession(user);
  }

  async refresh(presented: string): Promise<Session> {
    const row = await this.store.findRefreshTokenByHash(hashToken(presented));
    const now = new Date();
    if (!row) throw new AuthError("INVALID_TOKEN", 401, "Session expired. Log in again.");
    if (row.revokedAt) {
      // A rotated-out token came back: possible theft — burn the whole family.
      await this.store.revokeFamily(row.familyId, now);
      throw new AuthError("INVALID_TOKEN", 401, "Session expired. Log in again.");
    }
    if (row.expiresAt <= now) {
      throw new AuthError("INVALID_TOKEN", 401, "Session expired. Log in again.");
    }
    const user = await this.store.findUserById(row.userId);
    if (!user) throw new AuthError("INVALID_TOKEN", 401, "Session expired. Log in again.");
    await this.store.revokeRefreshToken(row.id, now);
    const refreshToken = newRefreshToken();
    const refreshExpiresAt = new Date(now.getTime() + REFRESH_TTL_MS);
    await this.store.createRefreshToken({
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      familyId: row.familyId,
      expiresAt: refreshExpiresAt,
    });
    return {
      user: toPublicUser(user),
      accessToken: await signAccessToken(user.id, this.jwtSecret),
      refreshToken,
      refreshExpiresAt,
    };
  }

  /** Idempotent — unknown tokens are a no-op so double-logout never errors. */
  async logout(presented: string): Promise<void> {
    const row = await this.store.findRefreshTokenByHash(hashToken(presented));
    if (row) await this.store.revokeFamily(row.familyId, new Date());
  }

  async me(userId: string): Promise<PublicUser | null> {
    const user = await this.store.findUserById(userId);
    return user ? toPublicUser(user) : null;
  }

  private async issueSession(user: UserRow): Promise<Session> {
    const now = new Date();
    const refreshToken = newRefreshToken();
    const refreshExpiresAt = new Date(now.getTime() + REFRESH_TTL_MS);
    await this.store.createRefreshToken({
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      familyId: newFamilyId(),
      expiresAt: refreshExpiresAt,
    });
    return {
      user: toPublicUser(user),
      accessToken: await signAccessToken(user.id, this.jwtSecret),
      refreshToken,
      refreshExpiresAt,
    };
  }
}
