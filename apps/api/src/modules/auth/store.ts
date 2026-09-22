/**
 * Auth persistence boundary. The service owns the logic; this interface owns
 * the SQL. Tests inject a fake; production uses PgAuthStore (drizzle).
 */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db.js";
import { refreshTokens, users } from "../../db/schema.js";

export type Visibility = "public" | "followers" | "private";

export interface UserRow {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  passwordHash: string;
  avatarKey: string | null;
  privacyDefault: Visibility;
  hideStartEnd: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshTokenRow {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface AuthStore {
  createUser(input: {
    username: string;
    displayName: string;
    email: string | null;
    passwordHash: string;
  }): Promise<UserRow>;
  findUserByUsername(username: string): Promise<UserRow | null>;
  findUserByEmail(email: string): Promise<UserRow | null>;
  findUserById(id: string): Promise<UserRow | null>;
  createRefreshToken(input: {
    userId: string;
    tokenHash: string;
    familyId: string;
    expiresAt: Date;
  }): Promise<RefreshTokenRow>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRow | null>;
  revokeRefreshToken(id: string, at: Date): Promise<void>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
}

function toUserRow(r: typeof users.$inferSelect): UserRow {
  return {
    id: r.id,
    username: r.username,
    displayName: r.displayName,
    email: r.email,
    passwordHash: r.passwordHash,
    avatarKey: r.avatarKey,
    privacyDefault: r.privacyDefault,
    hideStartEnd: r.hideStartEnd,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class PgAuthStore implements AuthStore {
  async createUser(input: {
    username: string;
    displayName: string;
    email: string | null;
    passwordHash: string;
  }): Promise<UserRow> {
    const [row] = await db.insert(users).values(input).returning();
    if (!row) throw new Error("insert users returned nothing");
    return toUserRow(row);
  }

  async findUserByUsername(username: string): Promise<UserRow | null> {
    // citext equality is case-insensitive in Postgres, matching the schema.
    const [row] = await db.select().from(users).where(eq(users.username, username)).limit(1);
    return row ? toUserRow(row) : null;
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    return row ? toUserRow(row) : null;
  }

  async findUserById(id: string): Promise<UserRow | null> {
    const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ? toUserRow(row) : null;
  }

  async createRefreshToken(input: {
    userId: string;
    tokenHash: string;
    familyId: string;
    expiresAt: Date;
  }): Promise<RefreshTokenRow> {
    const [row] = await db.insert(refreshTokens).values(input).returning();
    if (!row) throw new Error("insert refresh_tokens returned nothing");
    return row;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRow | null> {
    const [row] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  async revokeRefreshToken(id: string, at: Date): Promise<void> {
    await db
      .update(refreshTokens)
      .set({ revokedAt: at })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.revokedAt)));
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    await db
      .update(refreshTokens)
      .set({ revokedAt: at })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  }
}
