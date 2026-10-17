# Gradient — Engineering Handbook (Source of Truth)

> **Gradient** is a Strava-class activity-tracking and social app for electric
> skateboards (and the wider micromobility family: e-bike, e-scooter, EUC, push
> skate). Its differentiator is **battery-physics-on-route**: where Strava tells you
> how fast, Gradient tells you whether the board gets you home.

This document is the **single source of truth** for how Gradient is built, shipped,
and operated. Every other document, code comment, PR description, and issue references
a section here by number — never the other way around.

---

## Contents

- §1 Purpose, status, and how to use this document
- §2 Document map (who owns which fact)
- §3 Product scope and non-goals
- §4 System architecture
- §5 Repository structure and service catalog
- §6 Technology stack and rationale
- §7 Conventions and invariants
- §8 Data model
- §9 API contracts
- §10 Real-time events
- §11 The physics engine (immutable contract)
- §12 Self-hosted data services (maps, routing, geocoding, elevation)
- §13 Offline and sync design
- §14 Security and privacy
- §15 Testing and quality gates
- §16 Operations and runbook
- §17 Delivery plan (phases, dependencies, acceptance criteria)
- §18 Decision log (ADRs)
- §19 Risk register
- §20 Open questions

---

## §1 Purpose, status, and how to use this document

**Status:** Adopted — this document is authoritative. Where it conflicts with any
other file, **this document wins** (and the other file must be corrected to link here).

**Last updated:** 2026-09-22 · **Version:** 2.0 (self-hosted, full control)

### 1.1 How to reference it

- Every section has a stable number (`§8.3`, `§17.2`). References take the form
  `PLAN.md §8.3`. Section numbers do not get reused after deletion.
- Code comments, commit bodies, PR descriptions, and issue titles cite the governing
  section: e.g. `feat(api): rides upload (PLAN.md §9.2)`.
- A decision is a link to `§18` ADR number: `per ADR-004`.

### 1.2 The "link, don't copy" rule

Every fact has **exactly one home**. A fact is stated in full in one document and
referenced everywhere else by anchor. If the same fact appears in two places, **one of
them is wrong**; fix it to a link. This is what "referenced consistently" means in
practice.

### 1.3 Change control

- Structural changes (new section, renumbering, a decision reversal) require a change
  to §1.3's revision log and a matching ADR in §18 where a decision is involved.
- Text changes to a stable section update "Last updated" and the revision log only.

**Revision log**

| Version | Date | Change |
|---|---|---|
| 2.4 | 2026-10-17 | Wave-1 reconciliation: PRODUCT.md supersedes product-framing in §3 (scope/non-goals) and §17 (delivery plan). v1 = solo core (record+history+plan); social/segments/clubs/challenges deferred post-v1. PROGRAM.md owns delivery sequencing; PLAN.md §4–§16 remain the architecture handbook. |
| 2.2 | 2026-09-22 | Phase 0 slice 2: apps/web (Vite + React 19, engine-check shell) and apps/api (Fastify, /v1/health, tsup bundle, Dockerfile.api) scaffolded; CI covers all three workspaces |
| 2.1 | 2026-09-22 | Phase 0 slice 1: engine extracted as shared package (adds modes/geometry/scoring modules to the §5.1 tree); monorepo, infra compose (core services), CI, README |
| 2.0 | 2026-09-22 | Rewrite as self-hosted, full-control handbook; expanded into 20 sections; supersedes v1 |
| 1.0 | 2026-09-22 | Initial plan (managed Supabase variant) — superseded |

---

## §2 Document map (who owns which fact)

Single-ownership table. Facts in the "Owned by" column live only there.

| Topic | Owned by | Anchor |
|---|---|---|
| Architecture, stack, delivery, risks | **PLAN.md** (this doc) | §4–§20 |
| Physics model, constants, regression values | `SPEC.md` | "The physics model" |
| Asymmetric gradient band rationale | `SPEC.md` | "Gradient bands are deliberately asymmetric" |
| Prototype external-services notes (deprecated) | `SPEC.md` | "External services" |
| Legal note (full text) | `SPEC.md` | "Legal note" |
| Prototype limitations history | `SPEC.md` | "Known limitations" |
| Quickstart / run commands | `README.md` | — |
| Live schema | `apps/api/migrations/` (SQL) | §8 |
| Engine code | `packages/engine/src/` | §11 |

**Explicit supersession:** `SPEC.md` "Roadmap" is **superseded** by §17 here. SPEC's
physics, bands, and legal note remain canonical.

---

## §3 Product scope and non-goals

### 3.1 In scope (v1 horizon = §17 Phases 0–2, then 3–4)

- Ride recording with live metrics and battery projection.
- Ride history, detail, elevation profile, splits.
- Offline recording with background sync.
- Gradient-aware route planning (battery/range verdict per route).
- Profiles, follows, home feed, kudos, comments.
- Segments + leaderboards (Phase 3).
- Clubs and challenges (Phase 4).

### 3.2 Non-goals (explicitly out, until a decision says otherwise)

- Full Strava feature parity (Beacon, Live Segments on external devices, training
  plans, heatmaps, route recommender, weather overlays, third-party device sync).
- Native mobile apps (§20: Phase 5 candidate only, for BLE board telemetry).
- A public-roads use case. **The legally safe social product is private property —
  estates, campuses, malls, trails, shops.** See §14.5 and `SPEC.md` legal note.

Anything requested that matches a non-goal is parked in §20, not silently absorbed.

---

## §4 System architecture

```
                        ┌──────────────────────────────────────────────┐
                        │  Homelab host  (Docker Compose)              │
                        │                                              │
  phone / browser ──────▶  caddy (TLS 443, reverse proxy, static web/) │
                        │        │                                     │
                        │        ├──▶ api (Fastify, port 8080)         │
                        │        │        ├──▶ postgres (PostGIS)      │
                        │        │        ├──▶ redis (queue+cache+pub) │
                        │        │        ├──▶ minio (photos)          │
                        │        │        └──▶ graphhopper (routing)   │
                        │        │                                     │
                        │        ├──▶ tileserver-gl (vector tiles)     │
                        │        ├──▶ photon (autocomplete/geocode)    │
                        │        └──▶ elevation (SRTM tiles)           │
                        │                                              │
                        │  uptime-kuma (monitoring)                    │
                        └──────────────────────────────────────────────┘
```

### 4.1 Monorepo modules

| Module | Runs where | Responsibility |
|---|---|---|
| `packages/engine` | web **and** api | Pure physics + gradient math. No DOM, no I/O, no side effects |
| `apps/web` | browser (built, served by caddy) | PWA: recording, history, planning, social UI |
| `apps/api` | homelab | REST + realtime gateway; owns auth, authz, persistence, segment matching |

### 4.2 Runtime topology

One physical host (or a small set) running the §5.2 compose stack. The API is the
**only** component that talks to Postgres, Redis, and MinIO directly. Web talks only to
`api` (REST + WebSocket) and the read-only tile/routing/geocoder/elevation services.

### 4.3 Scaling posture

- **Vertical-first.** This stack comfortably serves thousands of active riders on one
  decent box. The map/routing services are the RAM hogs, not the API.
- Horizontal moves (Postgres replica, API replicas, Redis sentinel) are documented as
  later options, not required now. k3s is a §20 option, not a §17 task.

---

## §5 Repository structure and service catalog

### 5.1 Directory tree (target)

```
gradient/
├── PLAN.md                  # this document — source of truth
├── SPEC.md                  # physics + legal note (canonical)
├── README.md                # quickstart (thin; links here)
├── .gitignore
├── pnpm-workspace.yaml
├── turbo.json
├── package.json             # root scripts: dev, build, test, lint, typecheck
├── packages/
│   └── engine/
│       ├── src/
│       │   ├── physics.ts      # segWh, forces, constants (port from SPEC)
│       │   ├── modes.ts        # MODES, RIDER_KIT_KG, parseBoardValue
│       │   ├── bands.ts        # asymmetric gradient bands
│       │   ├── geometry.ts     # haversine, resample, cumulative, gradeAt, routeSegments
│       │   ├── elevation.ts    # 3-point moving average (sm)
│       │   ├── scoring.ts      # scoreRoute energy integration (from buildPlan)
│       │   ├── verdict.ts      # verdictFor (pure; applyResult stays in web)
│       │   └── index.ts        # public surface (tree-shakeable, side-effect-free)
│       ├── test/
│       │   └── regression.test.ts   # THE oracle (§11.3)
│       └── package.json
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── record/      # live tracking + live stats
│   │   │   ├── rides/       # history + detail
│   │   │   ├── plan/        # route planning UI (ported from index.html)
│   │   │   ├── social/      # feed, profiles
│   │   │   ├── segments/    # create/match UI (Phase 3)
│   │   │   ├── sync/        # IndexedDB op-queue + background sync
│   │   │   ├── lib/         # api client, auth, geolocation helpers
│   │   │   └── main.tsx
│   │   ├── public/          # manifest.webmanifest, sw.ts, icons
│   │   └── vite.config.ts
│   └── api/
│       ├── src/
│       │   ├── modules/
│       │   │   ├── auth/
│       │   │   ├── rides/
│       │   │   ├── social/
│       │   │   └── segments/
│       │   ├── db/          # drizzle client, schema
│       │   ├── realtime/    # socket.io gateway + redis pub/sub
│       │   └── server.ts
│       ├── migrations/      # SQL migrations (single source of schema truth)
│       └── package.json
├── infra/
│   ├── docker-compose.yml
│   ├── .env.example         # committed; secrets live in .env (gitignored)
│   ├── caddy/Caddyfile
│   ├── graphhopper/         # config.yml + custom_model.json (§12.3)
│   ├── backups/             # dump.sh, restore.sh, prune.sh
│   └── data/                # persisted volumes (gitignored)
└── .github/workflows/ci.yml
```

The prototype's `index.html`, `sw.js`, and `manifest.webmanifest` are **retired** once
their behaviour is ported; they are not deleted until the port is verified (Phase 0).

### 5.2 Service catalog

| Service | Compose name | Port (host) | Image / runtime | Purpose |
|---|---|---|---|---|
| caddy | `caddy` | 80, 443 | `caddy:2` | TLS, static `web/`, reverse proxy to `api` |
| api | `api` | 8080 | node (built) | REST + WebSocket gateway |
| postgres | `postgres` | 5432 | `postgis/postgis:17-3.5` | primary store |
| redis | `redis` | 6379 | `redis:7` | cache, BullMQ queues, pub/sub |
| minio | `minio` | 9000 / 9001 | `minio/minio` | photo object storage |
| tileserver-gl | `tileserver-gl` | 8081 | `maptiler/tileserver-gl` | vector tiles (SA MBtiles) |
| graphhopper | `graphhopper` | 8989 | `graphhopper/graphhopper` | gradient-aware routing + inline elevation |
| photon | `photon` | 2322 | `photon` (with ES) | geocoding / autocomplete |
| elevation | `elevation` | 8082 | open-elevation (SRTM) | arbitrary-track elevation |
| uptime-kuma | `uptime-kuma` | 3001 | `louislam/uptime-kuma` | health monitoring |

### 5.3 Configuration and secrets

- Environment prefix: `GRAD_`. Example: `GRAD_DATABASE_URL`, `GRAD_JWT_SECRET`,
  `GRAD_MINIO_ACCESS_KEY`, `GRAD_GRAPHOPPER_URL`.
- `.env.example` in `infra/` is committed and documents every variable. Real secrets
  live in `infra/.env` (gitignored). **No secret in code, no secret in the repo.**
- All secret-bearing config is injected at container runtime; images contain no keys.

---

## §6 Technology stack and rationale

| Layer | Choice | Rationale (ADR ref) |
|---|---|---|
| Frontend | React 19 + TypeScript + Vite + `vite-plugin-pwa` | Multi-screen app needs a framework; Vite keeps builds fast; TS keeps the engine honest (ADR-001) |
| Backend | Node LTS + TypeScript, Fastify | **One language everywhere** so the physics engine is shared verbatim between web and api — the engine can never drift (ADR-002, ADR-003) |
| ORM | Drizzle ORM | Type-safe, SQL-first, light; migrations are plain SQL (owns schema) |
| Validation | Zod | Runtime schema at the API boundary |
| Database | PostgreSQL + PostGIS | PostGIS geometry is required for segment matching; Postgres is the only store (ADR-004) |
| Queue / cache / pubsub | Redis + BullMQ | Background segment matching, rate limiting, realtime fan-out (ADR-005) |
| Realtime | Socket.IO + Redis pub/sub | Feeds, kudos/comments, live efforts; swappable, still fully owned (ADR-005) |
| Object storage | MinIO (S3 API) | Photos; self-hosted, no vendor (ADR-006) |
| Auth | Own module (argon2id + httpOnly cookies + refresh rotation) | No auth vendor; full control (ADR-007) |
| Reverse proxy / TLS | Caddy | Automatic Let's Encrypt, house pattern (ADR-008) |
| Vector tiles | OpenMapTiles + tileserver-gl | Self-hosted OSM-derived tiles (ADR-009) |
| Routing | GraphHopper (elevation + custom-model DSL) | Only self-hosted router with first-class slope costing; fulfils SPEC Task 1 (ADR-010) |
| Geocoding | Photon (Elasticsearch) | Self-hosted, real prefix matching (ADR-009) |
| Elevation | GraphHopper inline + open-elevation (SRTM) | Covers routed and arbitrary recorded tracks (ADR-009) |
| Monorepo | pnpm workspaces + turbo | One repo, shared engine package |
| Deployment | Docker Compose on homelab | Full control, portable to VPS/any box (ADR-011) |
| Offline | IndexedDB op-queue + Background Sync → own API | Local-first recording (ADR-012) |

**Retired:** single-file vanilla-JS prototype (`index.html`), Vercel deploy
(ADR-013), managed Supabase/Firebase (ADR-011).

---

## §7 Conventions and invariants

These are hard rules. Violations are caught in review/CI.

1. **The engine is immutable.** `packages/engine` never gains DOM, network, storage, or
   framework imports. It is pure functions on plain data. (§11)
2. **Schema lives in migrations.** `apps/api/migrations/*.sql` is the only schema
   source; Drizzle schema mirrors it, it does not own it. (§8.1)
3. **Authz is explicit.** Every mutating endpoint names its ownership check; there is
   no inherited "RLS magic" to lean on. (§14.3)
4. **Privacy-first by default.** New rides default to private map visibility; start/end
   hidden. Opt-in to share. (§14.4)
5. **The legal note is one tap away at all times.** It may be collapsed, never removed.
   (§14.5, `SPEC.md`)
6. **No secrets in the repo.** `.env` only. (§5.3)
7. **Link, don't copy.** One home per fact. (§1.2)
8. **Git:** conventional commits (§7.1). Branch naming `feat/`, `fix/`, `chore/`.
9. **TypeScript strict** everywhere; no `any` at the API boundary.
10. **Accessibility & reduced motion.** Visible focus, responsive mobile, and
    `prefers-reduced-motion` support carry over from the prototype and are not
    regressed. No emoji icons — inline SVG.

### 7.1 Commit format

```
feat(api): rides upload endpoint (PLAN.md §9.2)
fix(engine): clamp f_grav at zero (PLAN.md §11.2, SPEC.md physics model)
docs(plan): add ADR-014 (PLAN.md §18)
```

---

## §8 Data model

### 8.1 Ownership

Schema is defined in `apps/api/migrations/`. Each entity below lists its Postgres table,
columns, constraints, and indexes. PostGIS types used: `geometry(Point,4326)`,
`geometry(LineString,4326)`.

### 8.2 Entities

**users** (extended auth principal)

| column | type | notes |
|---|---|---|
| id | uuid pk default gen_random_uuid() | |
| username | text unique not null | citext, case-insensitive |
| display_name | text | |
| email | text unique | for password reset |
| password_hash | text | argon2id encoded |
| avatar_key | text null | MinIO object key |
| privacy_default | enum('public','followers','private') | default 'private' |
| hide_start_end | boolean | default true |
| created_at, updated_at | timestamptz | |

**refresh_tokens**

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| user_id | uuid fk → users | cascade delete |
| token_hash | text | sha256 of token |
| family_id | uuid | rotation lineage |
| expires_at | timestamptz | |
| revoked_at | timestamptz null | |
| created_at | timestamptz | |

Index: `(user_id)`, unique `(token_hash)`.

**rides**

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| user_id | uuid fk → users | |
| device_id | text | stable per install |
| mode | enum('eskate','ebike','escooter','euc','push','pedal','kick') | from `MODES` |
| started_at, finished_at | timestamptz | |
| duration_s | int | |
| distance_m | real | |
| elev_gain_m | real | |
| max_speed_kmh, avg_speed_kmh | real | |
| battery_wh_used | real | from engine |
| board_config | jsonb | Wh, climb/brake limits, mass, etc. |
| track | geometry(LineString,4326) | downsampled ~10–25 m |
| raw_track | jsonb | 1 Hz `[[lat,lon,t]]` for fidelity |
| visibility | enum('public','followers','private') | default user's default |
| sync_status | enum('local','uploaded','failed') | |
| created_at, updated_at | timestamptz | |

Indexes: `(user_id, started_at desc)`, GIST `(track)`.

**follows**

| column | type |
|---|---|
| follower_id | uuid fk → users |
| followee_id | uuid fk → users |
| created_at | timestamptz |

PK `(follower_id, followee_id)`; check `follower_id <> followee_id`.

**kudos** — `(id uuid, ride_id fk, user_id fk, created_at)`, unique `(ride_id, user_id)`.

**comments** — `(id uuid, ride_id fk, user_id fk, body text, created_at, updated_at)`, index `(ride_id, created_at)`.

**photos** — `(id uuid, ride_id fk, user_id fk, object_key text, thumb_key text, position geometry(Point,4326) null, created_at)`.

**segments**

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| name | text | |
| track | geometry(LineString,4326) | GIST index |
| distance_m | real | |
| elev_gain_m | real | |
| created_by | uuid fk → users | |
| verified | boolean | default false |
| created_at | timestamptz | |

**segment_efforts**

| column | type | notes |
|---|---|---|
| id | uuid pk | |
| segment_id | uuid fk → segments | |
| ride_id | uuid fk → rides | |
| user_id | uuid fk → users | |
| elapsed_s | real | |
| dist_covered_m | real | |
| is_pr | boolean | |
| snapped_start | geometry(Point,4326) | |
| snapped_end | geometry(Point,4326) | |
| created_at | timestamptz | |

Indexes: `(segment_id, elapsed_s asc)` for leaderboards; `(user_id, segment_id)` for
PR lookup; unique `(ride_id, segment_id)` (one effort per ride per segment).

**clubs** (Phase 4) — `(id, name, slug, owner_id, private, description, avatar_key, created_at)`.

**club_members** (Phase 4) — `(club_id, user_id, role enum('owner','admin','member'), joined_at)`.

**challenges** (Phase 4) — `(id, club_id null, name, goal enum('distance','rides','battery'), target, window, starts_at, ends_at)`.

**challenge_progress** (Phase 4) — `(challenge_id, user_id, value, updated_at)`.

### 8.3 Retention

- `raw_track` (1 Hz): retained 365 days, then pruned by a scheduled job; `track`
  (downsampled) is kept indefinitely.
- `refresh_tokens`: revoked/expired rows pruned daily.

---

## §9 API contracts

Base path `/v1`. Content type JSON. Auth via httpOnly cookie (§14.1); mutations also
require the `X-Requested-With: gradient` header (CSRF defence, §14.2).

### 9.1 Conventions

- **Errors** — one envelope:
  ```json
  { "error": { "code": "RIDE_NOT_FOUND", "message": "human-readable", "fields": {} } }
  ```
  Codes are stable strings; HTTP status carries the class (400/401/403/404/409/422/429/500).
- **Pagination** — cursor-based: `?limit=20&cursor=<opaque>` → `{ "items": [], "next_cursor": "..." }`.
- **Ids** — UUIDs, opaque.
- **Idempotency** — uploads accept `Idempotency-Key` to make retry safe.

### 9.2 Auth

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/v1/auth/register` | no | create account → sets cookies |
| POST | `/v1/auth/login` | no | password login → sets cookies |
| POST | `/v1/auth/logout` | cookie | revoke refresh family |
| POST | `/v1/auth/refresh` | refresh cookie | rotate refresh, issue access |
| GET | `/v1/me` | access | current profile |

### 9.3 Rides

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/rides` | upload a finished ride (track + summary + engine outputs) |
| GET | `/v1/rides` | own rides, cursor-paginated |
| GET | `/v1/rides/:id` | ride detail (respects visibility) |
| PATCH | `/v1/rides/:id` | edit metadata (visibility, title) |
| DELETE | `/v1/rides/:id` | delete own ride |
| POST | `/v1/rides/:id/photos` | upload photo (multipart → MinIO) |

Upload body: `{ started_at, finished_at, mode, board_config, track: [[lat,lon],...],
raw_track, distance_m, elev_gain_m, max_speed_kmh, avg_speed_kmh, battery_wh_used,
visibility }`. The API **recomputes** engine outputs server-side (§11.4) and rejects on
mismatch beyond tolerance.

### 9.4 Social

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/feed` | home feed (rides of followees + own) |
| POST | `/v1/users/:id/follow` | follow |
| DELETE | `/v1/users/:id/follow` | unfollow |
| GET | `/v1/users/:id` | profile + aggregate stats |
| POST | `/v1/rides/:id/kudos` | kudos (idempotent) |
| DELETE | `/v1/rides/:id/kudos` | remove kudos |
| GET | `/v1/rides/:id/comments` | list |
| POST | `/v1/rides/:id/comments` | create |

### 9.5 Segments (Phase 3)

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/segments` | create from a subset of a ride's track |
| GET | `/v1/segments` | search by name / proximity |
| GET | `/v1/segments/:id` | detail + leaderboard |
| GET | `/v1/segments/:id/efforts` | efforts (cursor) |
| POST | `/v1/segments/:id/match` | manual re-match (debug) |

### 9.6 Clubs / challenges (Phase 4)

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/clubs` | create club |
| POST | `/v1/clubs/:id/join` | join |
| GET | `/v1/clubs/:id` | detail + members + rides |
| POST | `/v1/challenges` | create challenge (club scope) |
| GET | `/v1/challenges/:id/leaderboard` | progress ranking |

---

## §10 Real-time events

Transport: Socket.IO, authenticated via the session cookie. All events fan out through
Redis pub/sub so multiple API replicas can coexist.

| Event | Payload | When |
|---|---|---|
| `ride.created` | `{ rideId, userId }` | ride upload completes |
| `ride.updated` | `{ rideId, visibility }` | visibility/metadata change |
| `kudos.created` | `{ rideId, userId }` | kudos added |
| `comment.created` | `{ rideId, comment }` | comment added |
| `follow.created` | `{ followerId, followeeId }` | follow added |
| `segment_effort.created` | `{ effortId, segmentId, userId, isPr }` | effort written (Phase 3) |

Clients subscribe to scoped rooms (own feed, a ride's detail) — never a global channel.

---

## §11 The physics engine (immutable contract)

### 11.1 Where the physics lives

The canonical physics text, constants, and validated numbers live in `SPEC.md`
("The physics model" and "Gradient bands are deliberately asymmetric"). Do **not**
restate them here; link. `packages/engine/src/physics.ts` is the code expression of
that text.

Constants (from SPEC): `G=9.81, RHO=1.2, CDA=0.65, CRR=0.02, EFF=0.80, USABLE=0.87`,
modes' `vehicleKg`, and the muscular-efficiency branch for human-powered modes.

### 11.2 Invariants (do not "simplify")

1. `f = max(0, f_roll + f_air + f_grav)` — the zero clamp is deliberate; descents draw
   nothing, no regen credited unless a measured, capped toggle is added (SPEC).
2. Gradient bands are **asymmetric**: a −10% descent is one band more severe than a
   +10% climb. Never symmetrise. A grade past the braking limit returns `stop`.
3. `mass` = rider + kit + mode's `vehicleKg`.
4. Human-powered modes use muscular efficiency (~24%) and report kcal (×0.86).

### 11.3 The regression oracle

`packages/engine/test/regression.test.ts` asserts the SPEC "Regression values" table
exactly. The three anchor cases and their expected values live in `SPEC.md` (14.5 /
24.7 / 51.4 Wh, plus the human-powered kcal spots). **If any case moves >5%, the
change is wrong.** This test is the gate for every engine PR (CI, §15.2).

### 11.4 Where it runs

- **Client (web):** live battery projection during recording; route scoring at plan
  time. The engine is bundled for the browser.
- **Server (api):** authoritative recomputation on ride upload (§9.3) and on route
  scoring for segments/alternatives. Because it is the same module, the two can never
  disagree.

---

## §12 Self-hosted data services

All OSM-derived services start from the **South Africa extract** (not planet), sourced
from Geofabrik (`south-africa-latest.osm.pbf`). See §19 (Risk: map pipeline size).

### 12.1 Vector tiles — `tileserver-gl`

- Build: OpenMapTiles generator → MBtiles for the SA extract, served by
  `maptiler/tileserver-gl`.
- Style: a dark MapLibre style matching the current visual language (replaces the
  prototype's CSS `invert()` hack — `filter:invert(1) hue-rotate(180deg)`).
- Rebuild cadence: quarterly (§12.5).

### 12.2 Geocoding / autocomplete — `photon`

- Photon index built from the same extract; replaces Nominatim (1 req/s limit) and the
  prototype's Photon public endpoint.
- Autocomplete semantics (prefix match) match the prototype's behaviour.

### 12.3 Routing — `graphhopper`

- `graphhopper/graphhopper` with `elevation: true` and the custom-model DSL from
  `SPEC.md` Task 1 (`average_slope` / `max_slope` / `surface` costing). This is the
  fulfilment of the SPEC's #1 limitation (gradient-aware routing).
- Returns elevation inline, removing the Open-Meteo round trip for routed paths.
- Config lives in `infra/graphhopper/` (`config.yml` + `custom_model.json`).

### 12.4 Elevation for arbitrary tracks — `elevation`

- open-elevation (SRTM) serves point/batch elevation for **recorded** ride tracks,
  which don't pass through the router. 30 m DEM resolution (see `SPEC.md` Limitation 2).

### 12.5 Refresh cadence

| Asset | Rebuild | Cost |
|---|---|---|
| Tiles (MBtiles) | quarterly | hours, disk-bound |
| Photon index | quarterly | ~tens of minutes |
| GraphHopper graph | quarterly (or on demand) | minutes–an hour + RAM |
| SRTM elevation | rarely (terrain static) | one-time |

Tiles/geocoder/routing graphs are **rebuildable**; backups (§16.3) do not include them,
only their config.

---

## §13 Offline and sync design

### 13.1 Goal

Recording a ride must never depend on connectivity. The user records local-first; the
app syncs when it can.

### 13.2 Mechanism

1. **Write path:** every mutation (ride upload, metadata edit, kudos/comment) is
   written to an IndexedDB op-queue (Dexie) **first**, then flushed to the API.
2. **Flush:** on `online` event + on an interval, the queue drains in FIFO order. Each
   op is idempotent via `Idempotency-Key` (§9.1) so retries are safe.
3. **Background Sync:** the service worker's Background Sync API triggers a flush even
   after the app is closed.
4. **Read path:** ride history reads the server when online; a local cache renders the
   most recent rides instantly and serves offline.

### 13.3 Conflict policy

- Rides are **append-only** → effectively conflict-free.
- Social metadata (visibility, title) is last-write-wins on `updated_at`.
- Kudus/comments are idempotent inserts; no destructive conflict.

### 13.4 Local storage migration

`gradient-trips-v1` (and related keys) from the prototype are migrated into `rides`
on first authenticated launch, then the legacy key is cleared.

---

## §14 Security and privacy

### 14.1 Authentication

- **Passwords:** argon2id (`m=19*1024, t=2, p=1` minimum).
- **Sessions:** short-lived access JWT (15 min) in memory + httpOnly, Secure, SameSite
  refresh cookie (14 days) with **rotation on every use** and family revocation on
  reuse (§8.2 `refresh_tokens.family_id`).
- **Recovery:** email-based reset with single-use, expiring tokens.

### 14.2 CSRF

Mutations require `X-Requested-With: gradient` (custom header, not sent cross-origin) in
addition to the cookie. WebSocket handshake validates the session.

### 14.3 Authorization

No framework-level RLS. Every endpoint names its ownership/visibility check. Defaults:

- Owned resources (ride, photo): owner or admin.
- Social reads: respect `visibility` (`public` / `followers` / `private`).
- `hide_start_end`: strip/obfuscate start & end coordinates from any non-owner read.

### 14.4 Privacy-first defaults

- New users: `privacy_default = 'private'`, `hide_start_end = true`.
- A ride is private until the owner changes it. Sharing is explicit, per ride or by
  changing their default.

### 14.5 Legal note

The full legal position (e-skates are unregistrable motor vehicles on SA public roads;
pavements included; the exposure is liability/insurance, not a fine) lives in
`SPEC.md` "Legal note". Hard rules:

- The note is **one tap away at all times**. It may be collapsed, never removed.
- Product copy never encourages public-road riding; the social product is framed
  around **private property** (estates, campuses, malls, trails, shops).

### 14.6 Rate limiting & abuse

Redis-backed rate limits on auth (login/register/refresh), uploads, and comment/kudos.
Account lockout after repeated failed logins.

---

## §15 Testing and quality gates

### 15.1 Test pyramid

| Layer | Tool | Scope | Gate |
|---|---|---|---|
| Engine regression | Vitest | `packages/engine` — the §11.3 oracle | CI, always |
| Unit | Vitest | engine + api modules | CI |
| Integration | Vitest + test Postgres/PostGIS | API against real DB | CI |
| E2E | Playwright | critical flows (record, upload, offline sync, feed) | CI (staging) |
| Segment matcher fixtures | synthetic + jittery GPS traces | §17 Phase 3 | pre-launch, mandatory |

### 15.2 CI gates

`.github/workflows/ci.yml`: lint → typecheck → engine oracle → unit → integration →
build `web`/`api`. A PR cannot merge unless the engine oracle passes — the physics is
the product.

---

## §16 Operations and runbook

### 16.1 Deploy

`infra/docker-compose.yml` is the deploy unit.

```bash
cd infra
docker compose pull && docker compose up -d --build api
```

The `web` static build is served by caddy (built in CI or on the box). Rollback =
redeploy the previous image tag; DB migrations are forward-only (see 16.4).

### 16.2 Monitoring

- **Uptime Kuma** checks each service endpoint + a synthetic auth/upload probe.
- Alerts to a house channel. Optional later: Prometheus + Grafana + Loki.

### 16.3 Backups

| Target | Tool | Cadence | Retention |
|---|---|---|---|
| Postgres | `pg_dump` (custom format) | nightly | 30 days |
| MinIO objects | restic / rclone | nightly | 30 days |
| Config (compose, env, caddy, graphhopper) | git + restic | on change | permanent |
| Tiles / indexes | not backed up (rebuildable, §12.5) | — | — |

A **restore drill** runs monthly: restore last dump to a scratch DB and verify the
engine regression suite against a known ride.

### 16.4 Migrations

Forward-only SQL. No down migrations in prod; changes are `CREATE`/`ALTER` behind
expand-contract for any column rewrite. Migrations run automatically at `api` startup
(or via a one-shot step).

### 16.5 Sizing guidance (homelab)

| Resource | Floor for SA extract | Headroom |
|---|---|---|
| RAM | 16 GB | 32 GB comfortable (GraphHopper + Postgres + ES) |
| Disk (SSD) | 250 GB | 500 GB+ if retaining raw 1 Hz tracks + photos |
| CPU | 4 cores | 8 cores for import/rebuild jobs |

---

## §17 Delivery plan

Phases are sequential and gated. "Done when" is a hard exit criterion — the next phase
does not start until the current phase's criteria are objectively met.

### Phase 0 — Foundations + infra bring-up

**Goal:** the new stack runs on your hardware with behaviour identical to today's
prototype, and the engine is extracted and locked by tests.

**Deliverables:**
1. pnpm monorepo (`engine`, `web`, `api`) with strict TS, turbo, CI.
2. `engine` extracted from `index.html`, regression suite green (§11.3).
3. `web` port of route planning + record UI against `api`.
4. `infra/`: postgres(+postgis), redis, minio, caddy, uptime-kuma + backups.
5. Own auth module (§14.1) with sessions working end to end.
6. Map pipeline: Photon index + tiles MBtiles + tileserver-gl, SA extract; GraphHopper
   online with SRTM + custom model.

**Depends on:** nothing (greenfield).

**Done when:** the app runs over HTTPS from the homelab, a user can register/login, and
planning a route produces the same map + verdict as the prototype, with the engine suite
green in CI.

**Out of scope:** social, segments, clubs, native.

### Phase 1 — Record + Rides (the solo Strava core)

**Deliverables:** live recording with battery projection; ride history + detail
(map replay, elevation profile, per-km splits, engine verdict); offline record +
background sync; migration of `gradient-trips-v1`; privacy defaults; **GraphHopper
gradient-aware routing** (SPEC Task 1).

**Depends on:** Phase 0.

**Done when:** a rider records a full ride offline, sees correct physics numbers in
history, the queue syncs it to the homelab after reconnect with zero manual steps, and
route search returns flatter paths around a ridge.

### Phase 2 — Social v1

**Deliverables:** profiles + aggregate stats; follows + home feed (Socket.IO/Redis);
kudos + comments; ride visibility controls; photo upload to MinIO.

**Depends on:** Phase 1.

**Done when:** two accounts follow, ride, and see each other's rides with kudos in real
time, all inside your network.

### Phase 3 — Segments & leaderboards

**Deliverables:** segment creation from ride subsets; PostGIS matching (BullMQ jobs);
efforts, PR detection, leaderboards; "why didn't I match?" analysis UI.

**Depends on:** Phase 2.

**Done when:** a ride down a known segment creates the correct effort, and a ride
passing *near* the segment does **not** create a false effort (verified against
synthetic + jittery trace fixtures, §15.1).

### Phase 4 — Clubs, challenges, polish

**Deliverables:** clubs + membership + club rides; challenges (distance/rides/battery);
achievements + yearly recap; performance pass (downsampling, pagination, cache).

**Depends on:** Phase 3.

**Done when:** an estate runs a private club with a weekly challenge end to end on your
hardware.

---

## §18 Decision log (ADRs)

| ID | Decision | Status | Date | Rationale |
|---|---|---|---|---|
| ADR-001 | React + TS + Vite PWA frontend | Adopted | 2026-09-22 | Multi-screen app outgrew single-file vanilla JS; Vite keeps builds fast |
| ADR-002 | TypeScript across the stack | Adopted | 2026-09-22 | One language so the physics engine is shared verbatim web↔api |
| ADR-003 | Fastify for the API | Adopted | 2026-09-22 | Light, fast, schema-first; enough for solo build |
| ADR-004 | PostgreSQL + PostGIS as the only store | Adopted | 2026-09-22 | PostGIS required for segment matching; avoid polyglot persistence |
| ADR-005 | Redis (BullMQ + pub/sub) + Socket.IO | Adopted | 2026-09-22 | Background matching, rate limits, realtime fan-out; all self-hosted |
| ADR-006 | MinIO for object storage | Adopted | 2026-09-22 | Photos; S3 API, no vendor |
| ADR-007 | Own auth module (argon2id + cookies + rotation) | Adopted | 2026-09-22 | Full control, no auth vendor; standard primitives only |
| ADR-008 | Caddy reverse proxy + TLS | Adopted | 2026-09-22 | Automatic LE, house pattern |
| ADR-009 | Self-host OSM data pipeline (tiles/routing/geocoding/elevation) | Adopted | 2026-09-22 | "Full control" extends to map data; SA extract keeps it cheap |
| ADR-010 | GraphHopper for gradient-aware routing | Adopted | 2026-09-22 | Only self-hosted router with first-class slope costing (SPEC Task 1) |
| ADR-011 | Self-host on homelab; retire managed Supabase/Firebase | Adopted | 2026-09-22 | Owner requires full control; compose is portable to VPS |
| ADR-012 | Local-first offline (IndexedDB queue + Background Sync) | Adopted | 2026-09-22 | Rides happen where coverage is bad |
| ADR-013 | Retire Vercel deploy for this app | Adopted | 2026-09-22 | Static build served by Caddy from the homelab |

New decisions append here with the next ID; reversals supersede and link the old row.

---

## §19 Risk register

Severity = Likelihood × Impact. Review cadence: weekly during active phases.

| ID | Risk | L | I | Sev | Owner | Trigger | Mitigation | Contingency |
|---|---|---|---|---|---|---|---|---|
| R-01 | Scope creep — "replica" = everything Strava has | H | H | **Critical** | Product | "Strava does X" requests | §17 phase gates; §3.2 non-goals | Cut to solo core + segments only |
| R-02 | Legal: e-skates illegal on SA public roads | H | H | **Critical** | Product | Marketing/copy implying road use | §14.4–14.5; private-property framing | Pivot to estate/campus product only |
| R-03 | Segment matching correctness (false/missing matches) | H | H | **Critical** | Eng | Leaderboard distrust | Conservative thresholds; analysis UI; trace fixtures (§15.1) | Ship without public leaderboards |
| R-04 | GPS accuracy on a skateboard | M | H | High | Eng | Drift/dropouts | 1 Hz, 5 m cull, smoothing; matcher tolerances tuned on real board | Require manual match confirmation |
| R-05 | Homelab uptime (power/ISP/hardware) | M | H | High | Ops | Outage during a ride sync | UPS/NAS-grade disk; Uptime Kuma; compose portable | Warm VPS standby (same compose) |
| R-06 | TLS reachability for phones on the road | M | M | Med | Ops | `watchPosition` blocked without secure origin | Domain → Caddy; else WireGuard/Tailscale or tunnel | Cloudflare tunnel |
| R-07 | Map pipeline size/RAM | M | M | Med | Ops | OOM / disk full | SA extract not planet; §16.5 sizing | Drop GraphHopper first, fall back to OSRM |
| R-08 | OSM data freshness | M | M | Med | Ops | Stale roads in new estates | Quarterly rebuild (§12.5) | Rider-derived corrections (SPEC Task 5) |
| R-09 | Self-hosting ops burden (patches, disk, upgrades) | M | M | Med | Ops | Unpatched service | Frozen versions; weekly update window; nightly backups | Migrate to managed only as last resort |
| R-10 | Auth correctness / account takeover | M | H | High | Eng | Reuse of leaked refresh tokens | argon2id; rotation + family revocation; rate limits (§14) | Disable password auth, SSO-only |
| R-11 | Offline sync conflicts / storage growth | L/M | M | Med | Eng | Raw-track bloat | Append-only rides; downsample; §8.3 retention | Archive cold raw tracks |
| R-12 | iOS background tracking limits | M | M | Med | Product | Recording throttled in background | Record with screen on (MVP) | Native app (BLE telemetry), Phase 5 |

---

## §20 Open questions

Items to resolve; each is parked with an owner and a trigger to decide.

| ID | Question | Owner | Decide when |
|---|---|---|---|
| Q-01 | Public IP + domain, or WireGuard/Tailscale/Cloudflare tunnel for HTTPS (R-06) | Ops | Phase 0 |
| Q-02 | Homelab exact RAM/disk (confirms §16.5) | Ops | Phase 0 |
| Q-03 | Keep OSRM/Open-Meteo as dev fallbacks during transition, or cut over fully? | Eng | Phase 0 |
| Q-04 | OAuth provider logins (Google/Apple) — bolt onto same user table? | Product | Phase 2 |
| Q-05 | Native app timeline for BLE board telemetry (live % battery from ESC) | Product | After Phase 2 |
| Q-06 | Crowdsourced gradient corrections (SPEC Task 5) scope | Product | After Phase 3 |
| Q-07 | Do we move to k3s, or stay Compose long-term? | Ops | When scaling needs it |

Any new non-goal or "should we…?" also lands here before becoming work.
