/**
 * Database client. Lazy — importing this module opens no connections;
 * queries connect on first use. Schema tables land with the auth module
 * (PLAN.md §17 Phase 0); migrations own the schema (§8.1).
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const connectionString =
  process.env["GRAD_DATABASE_URL"] ?? "postgres://gradient:gradient@localhost:5432/gradient";

const client = postgres(connectionString, { max: 10 });

export const db = drizzle(client);
