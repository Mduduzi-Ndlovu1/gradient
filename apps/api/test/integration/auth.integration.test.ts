/**
 * Live-Postgres integration (PLAN.md §15.1). Runs ONLY when
 * GRAD_RUN_DB_TESTS=1 with GRAD_DATABASE_URL pointing at a scratch database
 * (CI provides this via a postgres service). Applies the real migrations,
 * then drives the real PgAuthStore end to end.
 */
import { describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate } from "../../src/db/migrate.js";
import { PgAuthStore } from "../../src/modules/auth/store.js";
import { AuthService } from "../../src/modules/auth/service.js";

const LIVE = process.env["GRAD_RUN_DB_TESTS"] === "1" && !!process.env["GRAD_DATABASE_URL"];

describe.skipIf(!LIVE)("postgres-backed auth", () => {
  it("migrates and runs register → refresh → reuse-burns-family", async () => {
    const ran = await migrate();
    expect(Array.isArray(ran)).toBe(true);

    const service = new AuthService(new PgAuthStore(), "integration-secret");
    const tag = Date.now().toString(36);
    const s1 = await service.register({ username: `int_${tag}`, password: "integration-pass" });
    expect(s1.user.username).toBe(`int_${tag}`);

    const s2 = await service.refresh(s1.refreshToken);
    expect(s2.refreshToken).not.toBe(s1.refreshToken);

    // Replay the rotated token: family must burn.
    await expect(service.refresh(s1.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(service.refresh(s2.refreshToken)).rejects.toMatchObject({ status: 401 });

    // Case-insensitive username lookup (citext) still enforced.
    await expect(
      service.register({ username: `INT_${tag.toUpperCase()}`, password: "integration-pass" }),
    ).rejects.toMatchObject({ code: "USERNAME_TAKEN" });

    const sql = postgres(process.env["GRAD_DATABASE_URL"] as string, { max: 1 });
    try {
      // Scope to this test's own user: other integration suites keep their own live sessions,
      // so an unscoped table count would flake depending on test file order.
      const rows = await sql`
        SELECT count(*)::int AS n
        FROM refresh_tokens rt
        JOIN users u ON u.id = rt.user_id
        WHERE rt.revoked_at IS NULL AND u.username = ${`int_${tag}`}
      `;
      expect(rows[0]?.n).toBe(0);
    } finally {
      await sql.end();
    }
  });
});
