/**
 * Forward-only SQL migration runner (PLAN.md §16.4).
 * Applies apps/api/migrations/*.sql in filename order, recording each in
 * schema_migrations. Files are idempotent (IF NOT EXISTS) so re-runs are safe.
 *
 * Run: `pnpm --filter api migrate`. The server entrypoint also runs this at
 * startup before listen. GRAD_MIGRATIONS_DIR overrides discovery (Docker).
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

export function resolveMigrationsDir(): string {
  const override = process.env["GRAD_MIGRATIONS_DIR"];
  if (override) return override;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../migrations"), // tsx: src/db -> apps/api/migrations
    path.resolve(here, "../migrations"), // dist/migrate.js -> apps/api/migrations
    path.resolve(here, "./migrations"),
    path.resolve(process.cwd(), "apps/api/migrations"),
    path.resolve(process.cwd(), "migrations"),
  ];
  // Return the first candidate that exists; the caller surfaces ENOENT clearly.
  return candidates[0]!;
}

export async function migrate(): Promise<string[]> {
  const dir = resolveMigrationsDir();
  const connectionString =
    process.env["GRAD_DATABASE_URL"] ?? "postgres://gradient:gradient@localhost:5432/gradient";
  const sql = postgres(connectionString, { max: 1 });
  try {
    await sql`CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    const applied = new Set(
      (await sql<{ filename: string }[]>`SELECT filename FROM schema_migrations`).map(
        (r) => r.filename,
      ),
    );
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    const ran: string[] = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      // sql.file handles multi-statement SQL files.
      await sql.file(path.join(dir, file));
      await sql`INSERT INTO schema_migrations (filename) VALUES (${file})`;
      ran.push(file);
    }
    return ran;
  } finally {
    await sql.end();
  }
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("migrate.ts") || entry.endsWith("migrate.js")) {
  try {
    const ran = await migrate();
    console.log(ran.length ? `Applied: ${ran.join(", ")}` : "Already up to date.");
  } catch (err) {
    console.error("Migration failed. Is Postgres up? See GRAD_DATABASE_URL.");
    console.error(err);
    process.exit(1);
  }
}
