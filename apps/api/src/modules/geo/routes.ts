/**
 * P2 geo-proxy routes (PLAN.md §5 P2 row): geocode → route → elevation behind
 * the session guard, so this is never an open third-party relay. Keys and
 * rate etiquette live in the provider (server-side); per-route budgets sit
 * here: geocode/route are the expensive third-party calls, elevation is the
 * cheap local one. All failures speak the §9.1 envelope.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { envelope, zodFields } from "../../http/errors.js";
import { requireUserId } from "../../http/session.js";
import { SessionError } from "../../http/session.js";
import type { GeoProvider } from "./providers.js";
import { elevationBodySchema, geocodeQuerySchema, routeBodySchema } from "./schema.js";

export interface GeoRouteOptions {
  jwtSecret: string;
  provider: GeoProvider;
}

async function sessionUserId(
  req: FastifyRequest,
  reply: FastifyReply,
  jwtSecret: string,
): Promise<string | null> {
  try {
    return await requireUserId(req, jwtSecret);
  } catch (err) {
    if (err instanceof SessionError) {
      await reply.code(err.status).send(envelope(err.code, err.message));
      return null;
    }
    throw err;
  }
}

export async function geoRoutes(app: FastifyInstance, opts: GeoRouteOptions): Promise<void> {
  app.get(
    "/v1/geo/geocode",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const userId = await sessionUserId(req, reply, opts.jwtSecret);
      if (!userId) return reply;
      const parsed = geocodeQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
      }
      try {
        const items = await opts.provider.geocode(parsed.data.q, parsed.data.limit);
        return reply.send({ items });
      } catch (err) {
        app.log.error(err);
        return reply.code(502).send(envelope("GEO_PROVIDER_ERROR", "The map service failed. Try again."));
      }
    },
  );

  app.post(
    "/v1/geo/route",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const userId = await sessionUserId(req, reply, opts.jwtSecret);
      if (!userId) return reply;
      const parsed = routeBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
      }
      try {
        const result = await opts.provider.route(parsed.data.waypoints);
        return reply.send({ track: result.track, distance_m: result.distanceM });
      } catch (err) {
        app.log.error(err);
        return reply.code(502).send(envelope("GEO_PROVIDER_ERROR", "The map service failed. Try again."));
      }
    },
  );

  app.post(
    "/v1/geo/elevation",
    { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const userId = await sessionUserId(req, reply, opts.jwtSecret);
      if (!userId) return reply;
      const parsed = elevationBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(envelope("INVALID_BODY", "Check the fields and try again.", zodFields(parsed.error)));
      }
      try {
        const result = await opts.provider.elevation(parsed.data.track);
        return reply.send({ elev_m: result.elevM, source: result.source });
      } catch (err) {
        app.log.error(err);
        return reply.code(502).send(envelope("GEO_PROVIDER_ERROR", "The map service failed. Try again."));
      }
    },
  );
}
