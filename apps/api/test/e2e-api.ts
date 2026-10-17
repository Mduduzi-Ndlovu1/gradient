/**
 * E2E API entry (wave-3b). Boots the REAL Fastify server on 127.0.0.1:8081
 * backed by the in-memory stores — the E2E host has no Docker/Postgres, so no
 * migrations ever run here.
 *
 * The file name is load-bearing: `src/server.ts` self-boots (and migrates)
 * whenever `process.argv[1]` ends with "server.ts"/"server.js". A name like
 * "e2e-server.ts" would have matched that guard and crashed on `migrate()`.
 * "e2e-api.ts" does not match, so importing `buildServer` is side-effect-free.
 */
import { createFakeRideStore } from "./fake-ride-store.js";
import { createFakeStore } from "./fake-store.js";
import { buildServer } from "../src/server.js";

export const E2E_JWT_SECRET = "e2e-only-fixed-secret-never-deploy";
// Some code paths read the env directly; keep it consistent too.
process.env["GRAD_JWT_SECRET"] = E2E_JWT_SECRET;

const HOST = "127.0.0.1";
const PORT = Number(process.env["E2E_API_PORT"] ?? 8081);

const app = buildServer({
  authStore: createFakeStore(),
  rideStore: createFakeRideStore(),
  jwtSecret: E2E_JWT_SECRET,
});

await app.listen({ port: PORT, host: HOST });
console.log(
  `[e2e-api] READY http://${HOST}:${PORT} — in-memory auth+ride stores, jwt fixed, no migrate()`,
);

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) process.exit(0);
  closing = true;
  console.log(`[e2e-api] ${signal} received — closing Fastify`);
  try {
    await app.close();
    console.log("[e2e-api] closed cleanly");
  } catch (err) {
    console.error("[e2e-api] close error", err);
    process.exitCode = 1;
  } finally {
    process.exit(0);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (err) => {
  console.error("[e2e-api] unhandled rejection", err);
});
process.on("uncaughtException", (err) => {
  console.error("[e2e-api] uncaught exception", err);
});
