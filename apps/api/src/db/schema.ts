/**
 * Drizzle mirror of apps/api/migrations/*.sql (PLAN.md §8.1).
 * The SQL is authoritative; this file must match it column for column.
 */
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { desc, sql } from "drizzle-orm";

export const visibilityEnum = pgEnum("visibility", ["public", "followers", "private"]);

export const rideModeEnum = pgEnum("ride_mode", [
  "eskate",
  "ebike",
  "escooter",
  "euc",
  "push",
  "pedal",
  "kick",
]);

export const syncStatusEnum = pgEnum("sync_status", ["local", "uploaded", "failed"]);

// citext has no drizzle builtin — a custom type keeps the mirror exact so
// username/email equality stays case-insensitive like the SQL schema.
const citext = customType<{ data: string }>({ dataType: () => "citext" });

// drizzle-orm 0.38's builtin `geometry` is point-only; a custom type keeps the
// mirror exact for LineString. Data is WKT text at the app boundary; inserts
// wrap it with ST_GeomFromText (the SQL schema, not drizzle, owns the DDL).
const geometryLineString = customType<{ data: string }>({
  dataType: () => "geometry(LineString, 4326)",
});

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

// Mirrors 0002_rides.sql. raw_track is nullable on purpose (pruned after 365
// days, PLAN.md §8.3); visibility/sync_status defaults match the SQL.
export const rides = pgTable(
  "rides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    mode: rideModeEnum("mode").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
    durationS: integer("duration_s").notNull(),
    distanceM: real("distance_m").notNull(),
    elevGainM: real("elev_gain_m").notNull(),
    maxSpeedKmh: real("max_speed_kmh").notNull(),
    avgSpeedKmh: real("avg_speed_kmh").notNull(),
    batteryWhUsed: real("battery_wh_used").notNull(),
    boardConfig: jsonb("board_config").notNull(),
    track: geometryLineString("track").notNull(),
    rawTrack: jsonb("raw_track"),
    visibility: visibilityEnum("visibility").notNull().default("private"),
    syncStatus: syncStatusEnum("sync_status").notNull().default("uploaded"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("rides_user_id_started_at_idx").on(t.userId, desc(t.startedAt)),
    index("rides_track_gist_idx").using("gist", t.track),
  ],
);
