# Gradient

Strava-class activity tracking for electric skateboards — with
battery-physics-on-route instead of just speed. See **PLAN.md** (source of
truth: architecture, stack, delivery plan, risks) and **SPEC.md** (physics
model, gradient bands, legal note).

## Quickstart

```bash
pnpm install
pnpm --filter @gradient/engine test       # regression oracle — must stay green
pnpm --filter @gradient/engine typecheck
```

Infra (needs `infra/.env` — copy from `infra/.env.example` first):

```bash
cd infra
docker compose up -d postgres redis minio
```

The prototype (`index.html`) still runs standalone via `python3 -m http.server`
until the `apps/web` port lands (PLAN.md §17 Phase 0). It is retired, not
deleted, once the port is verified.
