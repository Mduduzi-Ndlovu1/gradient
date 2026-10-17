# P2 Independent Sign-off — plan + offline (wave 4)

**Author:** builder subagent (P2 plan + offline) · **Coordinator:** primary agent `opencode/big-pickle` · **Independent verifier:** separate-family subagent (`opencode/mimo-v2.6-flash-free`) · **Repo:** `C:\Users\mdudu\Projects\gradient` · **HEAD under review:** `cae4b09f5c3a903cc6c43cb2f74a45cd5da62052` · **Date:** 2026-10-17

Commits under review (nothing pushed):

| Commit | Slice |
|---|---|
| `d78c596` | feat(api): P2 geo proxy endpoints with stub provider and per-route budgets |
| `d1147df` | feat(web): P2 route-planning UI port with draw mode and engine verdict |
| `7079080` | feat(web): P2 offline ride op-queue with background sync on reconnect |
| `9a13a3a` | test(e2e): P2 plan-a-route and offline-record-then-sync flows |
| `cae4b09` | test(p2): provider/502/backends coverage, gitignore coverage/, p2 tdd evidence |

## Acceptance and evidence

| Row | Exact command(s) / evidence surface | Observed result | Status | Evidence |
|---|---|---|---|---|
| P2 (a): a route can be planned and scored end to end (geocode → route → elevation → engine score → verdict) | `e2e/plan-route.spec.ts` via `pnpm exec playwright test`; manual authenticated calls to `GET /v1/geo/geocode`, `POST /v1/geo/route`, `POST /v1/geo/elevation` against the self-started E2E api | Spec `ok … plan-route.spec.ts … (746ms)`; `4 passed (30.0s)` exit 0. Manual: geocode `200 {"items":[{"displayName":"Sea Point Promenade, Cape Town",…}]}`; route `200 {"track":[16 points],"distance_m":1444.899…}`; elevation `200 {"elev_m":[15.5,12.1],"source":"stub"}`. | **PASS** | Search flow (Sea Point → Camps Bay → Plan route) and draw-a-route flow (3 canvas clicks → Score) both render `plan-score`, `plan-distance`, `plan-energy`, and a `plan-verdict` badge. Client chain confirmed in `apps/web/src/plan/client.ts` (`geocodePlace` → `fetchRoute` → `fetchElevation`, same-origin `credentials:"include"`). |
| P2 (b): a ride recorded offline queues and syncs on reconnect with **zero manual steps** | `e2e/offline-sync.spec.ts` via Playwright; independent Node probe of the real `flushQueue`/`makeRidePoster`; source read of `apps/web/src/offline/*` + `RecordScreen.tsx` | Spec `ok … offline-sync.spec.ts … (4.0s)`: `setOffline(true)` → Save → `"Queued offline — will sync automatically."` → `setOffline(false)` → `record-sync-result` `Synced — ride <uuid>` with **no click in between** → `GET /v1/rides` lists exactly 1. Probe: `5xx → kept 2`, `throw → kept 2`, `4xx → dropped`, `fifo postOrder ["first","second"] remaining ["second","third"]`. | **PASS** | Flush is driven by the browser `online` event (`apps/web/src/offline/use-offline-sync.ts`); disposition is correct (2xx removes, 4xx drops with error recorded, 5xx/network keeps-and-stops to preserve order). |
| P1 gates stay green — typecheck | `pnpm -r typecheck` | engine / api / web all `Done` | **PASS** | exit 0 |
| P1 gates stay green — unit/API tests | `pnpm -r test` | engine 28 passed; web 83 passed (15 files); api 103 passed + 4 skipped (107) | **PASS** | exit 0. The 4 skips are the env-gated live-Postgres integrations (`GRAD_RUN_DB_TESTS` unset) — unchanged, not verified here |
| P1 gates stay green — build | `pnpm build` | api tsup build success; web `✓ built in 977ms` | **PASS** | exit 0 |
| P1 gates stay green — Playwright E2E | `pnpm exec playwright test` | `4 passed (29.9s)` (2 P1 + 2 P2) | **PASS** | exit 0; config `retries: 0`, `workers: 1` |
| P1 gates stay green — flake check | `pnpm exec playwright test --repeat-each=3` | `12 passed (1.4m)`, no flake | **PASS** | exit 0 |
| Probe: geo routes are session-guarded (401, not 404) | `curl.exe` against the self-started E2E api, no cookie | `GET /v1/geo/geocode`, `POST /v1/geo/route`, `POST /v1/geo/elevation` → all `401 INVALID_TOKEN`; `GET /v1/geo/bogus` → `404` (proves 401 ≠ 404, i.e. the routes exist and are guarded) | **PASS** | `sessionUserId(req, reply, opts.jwtSecret)` is the first line of all three handlers (`apps/api/src/modules/geo/routes.ts:41,63,85`); server log records `401/401/401/403/403/404` |
| Probe: CSRF on POST geo routes; no key/URL leakage; hermetic stub default | `curl.exe` without `X-Requested-With`; source + built-bundle grep | POST without header → `403 CSRF_REQUIRED`; success bodies contain only `displayName/lat/lon`, `track/distance_m`, `elev_m/source`; grep of `apps/web/src` and `dist/assets/*.js` for `nominatim|osrm|GRAD_GEO|Authorization.*Bearer` → no matches; `providerFromEnv()` → stub unless `GEO_PROVIDER=http` | **PASS** | CSRF hook at `apps/api/src/server.ts:63-70` (exempt set only `/v1/auth/register`, `/v1/auth/login`); keys/User-Agent live only in the server-side `httpProvider` (`apps/api/src/modules/geo/providers.ts`) |
| Probe: verdict physics vs the SPEC anchor | independent script importing `packages/engine/src/index.ts` | `segWh(1000 m, 0 grade, 116.8 kg, 25 km/h) = 14.4875 Wh/km` = **0.086% off** the SPEC anchor 14.5 (±5%); 1 km flat → `badge=OK`; 100 km flat (over capacity) → `badge=Stop` | **PASS** | `packages/engine/src/verdict.ts:37-45` returns `Stop` when `totalWh > usableWh`; line 64 returns `OK` (never `Go`) |

## Independent verification

Full adversarial report (live probes, raw output, residual uncertainty): `docs/verification/P2-REVERIFY.md`. Verifier ran on a different model family from the author, read-only, at `cae4b09`; it created only that report. **Verdict: all 6 rows PASS.** Its strongest single piece of evidence is the live geo-guard probe against a server it started itself: no cookie → `401 INVALID_TOKEN` on all three routes versus `404` on a bogus route, then `403 CSRF_REQUIRED` without the header, then `200 {"elev_m":[…],"source":"stub"}` with zero key/URL leakage — with the Fastify log independently recording `401/401/401/403/403/404`.

## Coordinator's own independent re-run (at `cae4b09`, clean tree)

| Command | Exit | Observed |
|---|---|---|
| `pnpm -r typecheck` | **0** | engine / api / web `Done` |
| `pnpm -r test` | **0** | engine 28 / web 83 / api 103 (+4 skipped) |
| `pnpm build` | **0** | api tsup; web `✓ built in 977ms` |
| `pnpm exec playwright test` | **0** | `4 passed (29.9s)` |
| `pnpm exec playwright test --repeat-each=3` | **0** | `12 passed (1.4m)` |

## Assertion integrity (anti-pattern check)

- **The only test edit forced by this phase was a spec correction, not an app change.** The initial `e2e/plan-route.spec.ts` expected the all-clear badge to be `Go`; the engine's canonical all-clear badge is `OK` (ported verbatim from the prototype `index.html:1209`, north of `verdict.ts:64`). The regex was corrected to `^(OK|Caution|Stop)` — the app was already right and was not modified to make the test pass.
- New tests strengthened coverage rather than loosening it: `apps/api/test/geo-providers.test.ts` (8), `apps/api/test/geo-routes.test.ts` (12), `apps/web/src/offline/backends.test.ts` (3, via `fake-indexeddb`). No existing P1 assertion was weakened.
- Coverage on new code: api `src/modules/geo` **96.11% lines / 88.23% branches / 100% funcs**; web pure modules `plan/*` 95–100%, `offline/*` 91–100%. Screen components are covered by the E2E flows, not unit tests.

## Not verified / outside this gate

- **Live third-party map path never exercised.** `GEO_PROVIDER=http` (Nominatim geocode / OSRM route) is unit-tested with a stub `fetch` only; no real external call was made. The default is the hermetic stub.
- **Elevation is still a stub.** `httpProvider.elevation` returns the synthetic curve labelled `source:"stub-pending-p3"`; there is no real DEM until P3. Planning's climb/grade/verdict therefore use synthetic elevation in this environment.
- **IndexedDB backend** was verified by source read + the browser E2E, not by a standalone Node probe (Node has no IndexedDB).
- **Live Postgres/PostGIS** and the Pg stores: 4 env-gated integration tests skipped; the E2E api uses in-memory stores and cannot persist. Geo `400`/`429` edges are covered by unit tests only, not re-fired manually.
- **Physical GPS hardware** was not used (scripted 25 km/h feed only).
- **P3–P5 are out of scope and not runnable on this host.** Self-hosted tiles/Photon/DEM (P3), gradient-aware GraphHopper (P4), and launch hardening/deploy (P5) need Docker, SA map data, and a live Postgres that this environment does not provide. No attempt was made to fake them.
- Nothing was pushed. The prohibited `*dead-employee*`/`rehire*` scripts and `capetown-wine-tours-seo-pack.md` were left untouched.

## Verdict

Both P2 acceptance rows are **PASS on independent evidence**, and every P1 gate remains green at `cae4b09`. With this, the **v1 solo core is complete end to end**: record → persist → history (P1) **and** plan → score → verdict **and** offline record → auto-sync (P2), each proven by a real-browser Playwright flow and re-derived by a separate-family verifier. Standing caveats: planning runs on a stub elevation provider and a hermetic stub geocoder/router here; the live provider path, live Postgres/PostGIS, and real GPS remain unverified, and P3–P5 are not built.
