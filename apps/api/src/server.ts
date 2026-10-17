/**
 * Gradient API gateway (PLAN.md §4–§5). Modules mount here as phases land.
 * This slice: health + auth (§9.2, §14).
 */
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { migrate } from "./db/migrate.js";
import { db } from "./db.js";
import { envelope } from "./http/errors.js";
import { authRoutes } from "./modules/auth/routes.js";
import { PgAuthStore } from "./modules/auth/store.js";
import type { AuthStore } from "./modules/auth/store.js";
import { geoRoutes } from "./modules/geo/routes.js";
import type { GeoProvider } from "./modules/geo/providers.js";
import { providerFromEnv } from "./modules/geo/providers.js";
import { PgRideStore } from "./modules/rides/store.js";
import type { RideStore } from "./modules/rides/store.js";
import { ridesRoutes } from "./routes/rides.js";

const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);
// Session-less entry points: no ambient authority yet, so no CSRF risk.
const CSRF_EXEMPT = new Set(["/v1/auth/register", "/v1/auth/login"]);

export interface ServerOptions {
  authStore?: AuthStore;
  rideStore?: RideStore;
  geoProvider?: GeoProvider;
  jwtSecret?: string;
  /** Relative tolerance for client-reported engine outputs (default 5%). */
  engineTolerance?: number;
}

function resolveJwtSecret(explicit?: string): string {
  if (explicit) return explicit;
  const fromEnv = process.env["GRAD_JWT_SECRET"];
  if (fromEnv) return fromEnv;
  if (process.env["NODE_ENV"] === "production") {
    throw new Error("GRAD_JWT_SECRET is required in production (PLAN.md §5.3).");
  }
  console.warn("GRAD_JWT_SECRET unset — using an insecure dev secret. Never deploy like this.");
  return "dev-only-insecure-secret-change-me";
}

export function buildServer(opts?: ServerOptions): FastifyInstance {
  const app = Fastify({ logger: true });
  const isProd = process.env["NODE_ENV"] === "production";
  const jwtSecret = resolveJwtSecret(opts?.jwtSecret);

  void app.register(cookie);
  // In-memory store is correct for a single replica; move to Redis when the
  // api scales horizontally (PLAN.md §14.6).
  void app.register(rateLimit, {
    max: 200,
    timeWindow: "1 minute",
    errorResponseBuilder: () =>
      Object.assign(new Error("Too many requests. Slow down and try again."), { code: "RATE_LIMITED" }),
  });

  // CSRF: cookie-authenticated mutations must carry the custom header, which
  // browsers only send on same-origin explicit fetch (§14.2).
  app.addHook("onRequest", async (req, reply) => {
    if (!MUTATING.has(req.method)) return;
    const path = (req.raw.url ?? "").split("?")[0] ?? "";
    if (!path.startsWith("/v1/") || CSRF_EXEMPT.has(path)) return;
    if (req.headers["x-requested-with"] !== "gradient") {
      return reply.code(403).send(envelope("CSRF_REQUIRED", "Missing X-Requested-With header."));
    }
  });

  app.get("/v1/health", async () => ({
    ok: true,
    service: "gradient-api",
    version: "0.1.0",
  }));

  // Unknown failures still speak the §9.1 envelope — never leak internals.
  app.setErrorHandler((err, _req, reply) => {
    const failure = err as Error & { code?: unknown };
    if (failure.code === "RATE_LIMITED") {
      return reply.code(429).send(envelope("RATE_LIMITED", failure.message));
    }
    app.log.error(err);
    if (reply.sent) return;
    return reply.code(500).send(envelope("INTERNAL", "Something went wrong. Try again."));
  });

  const store = opts?.authStore ?? new PgAuthStore();
  void app.register(authRoutes, { store, jwtSecret, isProd });

  // Geo proxy (P2): session-guarded, server-side keys, per-route budgets.
  // The stub keeps dev/E2E hermetic; GEO_PROVIDER=http selects the live
  // pass-through, and P3 replaces the provider with the self-hosted stack.
  void app.register(geoRoutes, { jwtSecret, provider: opts?.geoProvider ?? providerFromEnv() });

  // Rides (PLAN.md §9.3): ownership checks + server-side engine recomputation.
  // A missing tolerance means 5% — the SPEC oracle's own band (§11.3).
  void app.register(ridesRoutes, {
    store: opts?.rideStore ?? new PgRideStore(),
    authStore: store,
    jwtSecret,
    ...(opts?.engineTolerance !== undefined && { engineTolerance: opts.engineTolerance }),
  });

  return app;
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("server.ts") || entry.endsWith("server.js")) {
  try {
    await migrate();
  } catch (err) {
    console.error("Migration failed. Is Postgres up? See GRAD_DATABASE_URL.");
    console.error(err);
    process.exit(1);
  }
  const app = buildServer();
  const port = Number(process.env["PORT"] ?? 8080);
  try {
    await app.listen({ port, host: "0.0.0.0" });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
