/**
 * Gradient API gateway (PLAN.md §4–§5). Auth, rides, social, and segments
 * modules mount here as Phase 0–2 land. Only health ships in this slice.
 */
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";

export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: true });

  app.get("/v1/health", async () => ({
    ok: true,
    service: "gradient-api",
    version: "0.1.0",
  }));

  return app;
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("server.ts") || entry.endsWith("server.js")) {
  const app = buildServer();
  const port = Number(process.env["PORT"] ?? 8080);
  try {
    await app.listen({ port, host: "0.0.0.0" });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}
