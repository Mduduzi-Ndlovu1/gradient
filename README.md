# Gradient

**Live app (working prototype):** [mduduzi-ndlovu1.github.io/gradient](https://mduduzi-ndlovu1.github.io/gradient/) — hosted on GitHub Pages from the `gh-pages` branch (`index.html`, `manifest.webmanifest`, `sw.js`).

Strava-class activity tracking for electric skateboards — with
battery-physics-on-route instead of just speed. See **PLAN.md** (source of
truth: architecture, stack, delivery plan, risks) and **SPEC.md** (physics
model, gradient bands, legal note).

## Quickstart

```bash
pnpm install
pnpm --filter @gradient/engine test       # regression oracle — must stay green
pnpm -r --if-present typecheck
pnpm --filter web dev                     # PWA shell on :5173
pnpm --filter api dev                     # API on :8080 (/v1/health)
```

Infra (needs `infra/.env` — copy from `infra/.env.example` first):

```bash
cd infra
docker compose up -d postgres redis minio
```

API database setup (Postgres must be up; server also migrates on startup):

```bash
pnpm --filter api migrate
```

Auth endpoints (`POST /v1/auth/register|login|refresh|logout`, `GET /v1/me`)
are live; cookie-authenticated mutations require the
`X-Requested-With: gradient` header (PLAN.md §14.2).

The prototype (`index.html`) still runs standalone via `python3 -m http.server`
until the `apps/web` port lands (PLAN.md §17 Phase 0). It is retired, not
deleted, once the port is verified.
