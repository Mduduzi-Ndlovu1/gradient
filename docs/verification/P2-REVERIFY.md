# P2 Re-verification (independent, adversarial)

**Verifier:** independent subagent · **Repo:** `C:\Users\mdudu\Projects\gradient` · **HEAD:** `cae4b09f5c3a903cc6c43cb2f74a45cd5da62052` (matches required `cae4b09`) · **Host:** Windows / PowerShell 5.1

**Verdict: ALL 6 ROWS PASS. No row failed; no minimal reproduction is required.**

Read-only discipline: no source/test/config/lock file was created, modified, or deleted; no git
command other than `rev-parse`/`log`/`status` was run; the prohibited `*-dead-employee*`/`rehire*`
scripts were never opened or run. Scratch probe scripts were written **outside the repo** in the
approved temp dir (`C:\Users\mdudu\AppData\Local\Temp\opencode\`). The only repo file created is
this report. `git status --porcelain` before and after the run shows exactly one pre-existing
untracked file (`capetown-wine-tours-seo-pack.md`) plus this report — `playwright-report/` and
`test-results/` are gitignored (`.gitignore:7-8`).

## Results

| # | Row | Verdict | Command(s) run | Raw observed output (trimmed) |
|---|-----|---------|----------------|-------------------------------|
| 1 | (a) Plan planned+scored end-to-end (geocode→route→elevation→engine score→verdict) | **PASS** | `pnpm exec playwright test` (spec `e2e/plan-route.spec.ts`); manual authenticated geo calls via `curl.exe` against `pnpm --filter api exec tsx test/e2e-api.ts` | `ok 2 [chromium] › e2e\plan-route.spec.ts:15:7 › P2 plan a route and score it › search → plan → score → verdict, then draw-a-route scores (746ms)` … `4 passed (30.0s)` `EXIT=0`. Manual calls (session + `X-Requested-With: gradient`): `GET /v1/geo/geocode?q=sea&limit=3` → `HTTPCODE=200 {"items":[{"displayName":"Sea Point Promenade, Cape Town","lat":-33.9148,"lon":18.3897}]}`; `POST /v1/geo/route` → `HTTPCODE=200 {"track":[[16 points]],"distance_m":1444.899…}`; `POST /v1/geo/elevation` → `HTTPCODE=200 {"elev_m":[15.5,12.1],"source":"stub"}`. Client chain confirmed in `apps/web/src/plan/client.ts` (`geocodePlace` → `fetchRoute` → `fetchElevation`, all same-origin `credentials:"include"`). |
| 2 | (b) Offline ride queues in IndexedDB and auto-syncs with zero manual steps | **PASS** | `pnpm exec playwright test` (spec `e2e/offline-sync.spec.ts`); independent probe script `Temp\opencode\p2_offline_check.ts` exercising the real `flushQueue`/`makeRidePoster`; source read of `apps/web/src/offline/{queue,poster,backends,use-offline-sync}.ts`, `apps/web/src/record/RecordScreen.tsx` | `ok 1 [chromium] › e2e\offline-sync.spec.ts:15:7 › a ride recorded offline syncs on reconnect with zero manual steps (4.0s)` — spec does `context.setOffline(true)` → Save → `"Queued offline — will sync automatically."` → `setOffline(false)` → auto receipt `/^Synced — ride [0-9a-f-]{36}$/` with **no click in between**, then `GET /v1/rides` → `items` length 1. Probe output: `5xx: {"sent":0,"kept":2,"dropped":0,…} queueCount = 2` · `4xx: {"sent":0,"kept":0,"dropped":2,…} queueCount = 0 posts = 2` · `throw: {"sent":0,"kept":2…} queueCount = 2` · `fifo: postOrder = ["first","second"] remaining = ["second","third"]` · `adapter/dead: kept:2 queueCount = 2` (real `saveRide` network error) · `adapter/live-401: dropped:1 "HTTP 401 — INVALID_TOKEN…"` |
| 3 | (c) P1 gates stay green | **PASS** | `pnpm -r typecheck` · `pnpm -r test` · `pnpm build` (each with `$LASTEXITCODE` captured before piping) | `typecheck … EXIT=0`; `tests: packages/engine Tests 28 passed (28)` / `apps/web Tests 83 passed (83)` / `apps/api Tests 103 passed \| 4 skipped (107)` … `EXIT=0`; `build … apps/api ESM Build success … apps/web ✓ built in 894ms` `EXIT=0` |
| 4 | Probe 1 — geo routes behind session guard; 401 not 404 | **PASS** | `curl.exe` against self-started E2E api (`pnpm --filter api exec tsx test/e2e-api.ts`, then stopped) | No cookie: `GET /v1/geo/geocode` → `401 {"error":{"code":"INVALID_TOKEN","message":"Log in first."}}`; `POST /v1/geo/route` (CSRF hdr) → `401 INVALID_TOKEN`; `POST /v1/geo/elevation` (CSRF hdr) → `401 INVALID_TOKEN`. Contrast: `GET /v1/geo/bogus` → `404 Route GET:/v1/geo/bogus not found` — proves 401 ≠ 404, i.e. the routes exist and are guarded. Server log independently records `statusCode:401` for req-1/2/3 and `404` for req-6. Guard is in every handler: `sessionUserId(req, reply, opts.jwtSecret)` first line of all three (`apps/api/src/modules/geo/routes.ts:41,63,85`). |
| 5 | Probe 2 — POST geo routes require `X-Requested-With: gradient`; missing header = 403; keys/URLs server-side; stub default | **PASS** | `curl.exe` without the header; source read of `apps/api/src/server.ts`, `modules/geo/{routes,providers,schema}.ts`; `Select-String` over `apps/web/dist/assets/*.js` | `POST /v1/geo/route` no hdr → `403 {"error":{"code":"CSRF_REQUIRED",…}}`; `POST /v1/geo/elevation` no hdr → `403 CSRF_REQUIRED` (hook `server.ts:63-70`, exempt set contains only `/v1/auth/register`, `/v1/auth/login`). Leakage: successful geo bodies contain only `displayName/lat/lon`, `track/distance_m`, `elev_m/source` — no base URL, key, or User-Agent; `apps/web` grep for `nominatim\|osrm\|GRAD_GEO\|Authorization.*Bearer` → no matches in `src` nor in built `dist/assets/*.js`. Default provider: `providerFromEnv()` → stub unless `GEO_PROVIDER=http` (`providers.ts:170-172`), and the live response says `"source":"stub"`. |
| 6 | Probe 3 — plan verdict: 1 km @ 25 km/h ≈ 14.5 Wh/km (±5%); over-capacity → badge `Stop`; all-clear badge is `OK` | **PASS** | Independent script `Temp\opencode\p2_verdict_check.ts` importing `packages/engine/src/index.ts` directly (not the repo's own tests) | `segWh(1000m, 0 grade, 116.8kg, 25km/h) = 14.4875 Wh/km` → `vs SPEC anchor 14.5 -> 0.086% off` (limit 5%). `board: 336\|30\|12 usableWh: 292.32`. `1km flat plan: totalWh=14.5 badge=OK level=ok`. `100km flat plan (over capacity): totalWh=1447.1 usableWh=292.3 badge=Stop level=stop`. `packages/engine/src/verdict.ts:37-45` returns `badge:"Stop"` when `totalWh > usableWh`; line 64 returns `badge:"OK"` (never `Go`). |

## Residual uncertainty (things NOT verified on this host)

- The **live** third-party path (`GEO_PROVIDER=http`, Nominatim/OSRM) was never exercised — only the
  hermetic stub (by design; no external calls were made). Real-provider correctness is untested here.
- The offline probe exercised the real `flushQueue` + `makeRidePoster` in Node with the memory
  backend; the **IndexedDB backend itself** was verified by source read and by the Playwright E2E
  (`record-offline-pending` → 0 after reconnect), not by a standalone Node probe (Node has no IDB).
- Playwright E2E used `reuseExistingServer:true` webServers; no DB/Postgres path was exercised
  (`e2e-api.ts` uses in-memory stores) — the Postgres-backed API build is covered only by unit tests.
- Adversarial POST-with-session-but-invalid-body (400) and rate-limit (429) geo paths were read in
  source but not re-fired manually; the api suite's `geo-routes.test.ts (12 tests)` covers them.
