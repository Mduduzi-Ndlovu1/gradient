/**
 * Drizzle mirror of apps/api/migrations/*.sql (PLAN.md §8.1).
 * The SQL is authoritative; this file must match it column for column.
 */
import { boolean, customType, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const visibilityEnum = pgEnum("visibility", ["public", "followers", "private"]);

// citext has no drizzle builtin — a custom type keeps the mirror exact so
// username/email equality stays case-insensitive like the SQL schema.
const citext = customType<{ data: string }>({ dataType: () => "citext" });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: citext("username").unique().notNull(),
  displayName: text("display_name").notNull().default(""),
  email: citext("email").unique(),
  passwordHash: text("password_hash").notNull(),
  avatarKey: text("avatar_key"),
  privacyDefault: visibilityEnum("privacy_default").notNull().default("private"),
  hideStartEnd: boolean("hide_start_end").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

export const refreshTokens = pgTable("refresh_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").unique().notNull(),
  familyId: uuid("family_id").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});
