/**
 * In-memory AuthStore. Mirrors citext case-insensitivity so tests exercise
 * the same semantics as Postgres.
 */
import { randomUUID } from "node:crypto";
import type { AuthStore, RefreshTokenRow, UserRow } from "../src/modules/auth/store.js";

export function createFakeStore(): AuthStore & { users: Map<string, UserRow> } {
  const users = new Map<string, UserRow>();
  const tokens = new Map<string, RefreshTokenRow>(); // by tokenHash

  return {
    users,
    async createUser(input) {
      const now = new Date();
      const row: UserRow = {
        id: randomUUID(),
        username: input.username,
        displayName: input.displayName,
        email: input.email,
        passwordHash: input.passwordHash,
        avatarKey: null,
        privacyDefault: "private",
        hideStartEnd: true,
        createdAt: now,
        updatedAt: now,
      };
      users.set(row.id, row);
      return row;
    },
    async findUserByUsername(username) {
      const lower = username.toLowerCase();
      for (const u of users.values()) if (u.username.toLowerCase() === lower) return u;
      return null;
    },
    async findUserByEmail(email) {
      const lower = email.toLowerCase();
      for (const u of users.values()) if (u.email?.toLowerCase() === lower) return u;
      return null;
    },
    async findUserById(id) {
      return users.get(id) ?? null;
    },
    async createRefreshToken(input) {
      const row: RefreshTokenRow = { id: randomUUID(), revokedAt: null, createdAt: new Date(), ...input };
      tokens.set(row.tokenHash, row);
      return row;
    },
    async findRefreshTokenByHash(tokenHash) {
      return tokens.get(tokenHash) ?? null;
    },
    async revokeRefreshToken(id, at) {
      for (const t of tokens.values()) if (t.id === id && !t.revokedAt) t.revokedAt = at;
    },
    async revokeFamily(familyId, at) {
      for (const t of tokens.values()) if (t.familyId === familyId && !t.revokedAt) t.revokedAt = at;
    },
  };
}
