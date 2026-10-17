import { defineConfig } from "vitest/config";

// The 80% gate applies where the Postgres store is exercised (CI `api-integration`,
// GRAD_RUN_DB_TESTS=1). Without a database the PgRideStore methods cannot run, so
// the gate would fail for a reason that is expected rather than a regression.
const liveDb = process.env["GRAD_RUN_DB_TESTS"] === "1";
const gate = { lines: 80, functions: 80, branches: 80, statements: 80 };

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/modules/rides/**/*.ts", "src/routes/rides.ts", "src/modules/geo/**/*.ts"],
      reporter: ["text", "json-summary"],
      ...(liveDb && { thresholds: gate }),
    },
  },
});
