# P1 Independent Sign-off — WO-P1-D3

**Verifier:** independent final gate, 2026-10-17 · **Repo:** `C:\Users\mdudu\Projects\gradient`

## Acceptance and work-order checklist

| Row | Exact command(s) / evidence surface | Observed result | Status | Evidence |
|---|---|---|---|---|
| P1 acceptance: record → persist → history, with SPEC physics within 5% | `pnpm exec playwright test`; `pnpm exec playwright test --repeat-each=3`; `apps/api/test/rides-routes.test.ts`; `e2e/record-save.spec.ts`; `e2e/record-history.spec.ts` | `2 passed (15.7s)`; repeated: `6 passed (40.5s)`; API has three route-level SPEC anchors. | **FAIL** | There is no single test carrying the browser-recorded ride into history: `record-save.spec.ts` records and reads the API, while `record-history.spec.ts` seeds a different ride directly through the API. The record test only asserts Wh `> 0`; the history test checks a separate ride's parity marker, not an independent SPEC oracle value. The combined gate therefore does not prove the stated continuous acceptance row. See detailed notes below. |
| C1 migration + Drizzle mirror + typecheck | `apps/api/migrations/0002_rides.sql`; `apps/api/src/db/schema.ts`; `pnpm -r typecheck` | SQL has `rides`, `geometry(LineString, 4326)`, `(user_id, started_at DESC)` and GiST track indexes; Drizzle mirrors geometry and both indexes. Typecheck: all three workspaces `Done`. | **PASS** | `apps/api/src/routes/rides.ts` is a thin export/wiring file to the module implementation, as documented in that file. |
| C2 routes, Zod, authorization, recompute and ENGINE_MISMATCH | `apps/api/src/modules/rides/{routes,schema,recompute}.ts`; `apps/api/src/routes/rides.ts`; `pnpm --filter api exec tsx 'C:\Users\mdudu\AppData\Local\Temp\opencode\p1-api-verifier.mts'`; `pnpm -r test` | Actual Fastify injection: create `201`, reread `200`, wrong metric `422 ENGINE_MISMATCH`, user B read `404 RIDE_NOT_FOUND`, user B write `403 FORBIDDEN`. | **PASS** | POST/GET/GET:id/PATCH/DELETE are mounted; request schemas are Zod; writes recompute and store server metrics. Plausible ride: 1,900.00000000003 m, 60 m ascent, 274 s, 24.9635 km/h; independent engine `51.349175286844485 Wh`, persisted/reread `51.349175286844485 Wh`, deviation `0%`. Wrong client value was independent Wh + 1,000 and was rejected. Ownership was exercised against real routes via Fastify `inject` with two registered users and in-memory stores—not live Postgres. |
| D1 test breadth and 429-not-500 fix | `pnpm -r test`; `apps/api/src/server.ts`; `apps/api/test/rides-routes-edges.test.ts` | API: `Test Files 10 passed | 2 skipped (12)`; `Tests 84 passed | 4 skipped (88)`. The edge suite's 61st-upload case passed; route response logged `429`. | **PASS** | Error handler maps `RATE_LIMITED` to `429` with the API envelope; edge test asserts first 60 uploads are 201 and upload 61 is 429. The skipped files are the live-Postgres auth and rides integrations (1 + 3 tests). |
| A1 three tracker gates and §8.2 save downsampling | `apps/web/src/record/tracker.ts`; `apps/web/src/record/save.ts`; `apps/web/src/record/tracker.test.ts`; `pnpm -r test`; `pnpm --filter api exec tsx 'C:\Users\mdudu\AppData\Local\Temp\opencode\p1-downsample-check.mts'` | Tracker unit tests passed, but an accepted irregular sequence produced 25 saved points with a 79.9999999996 m adjacent gap. | **FAIL** | Stale (`dt <= 0`), jump (`>100 m`), and fast (`>60 km/h`) gates exist. Downsampling is a separate stride-based implementation, not `resample`. Its regular 10 m unit fixture passes, but it does not enforce a per-gap 10–25 m band for irregular inputs. Falsification input was accepted in full: 25 fixes; `rejectedJump=0`, `rejectedFast=0`; a 80 m leg over 6 s (48 km/h) is within tracker limits. Output: `accepted=25`, `downsampledPoints=25`, `minGapM≈10`, `maxGapM≈80`. |
| A2 history DOM cap, verdict parity, JSON/GPX export | `apps/web/src/rides/{HistoryScreen,virtual-window,RideDetail,verdict,export}.ts*`; `apps/web/src/rides/list-dom.test.tsx`; `apps/web/src/rides/parity.test.ts`; `apps/web/src/rides/export.test.ts`; `pnpm -r test` | Web: `Test Files 9 passed (9)`; `Tests 60 passed (60)`. | **PASS** | Production `HistoryScreen` gets its range from `virtualWindow`; `MAX_DOM_ROWS=20` and the function clamps `end-start` to 20 before the row-render loop. Detail recomputes and compares the saved metrics, judges the verdict on those engine metrics, and has JSON/GPX download handlers. SSR DOM tests cover 150/1,000 rides and multiple scroll positions. |
| A3 legal footer on route-detail surface and safe copy | `apps/web/src/legal/LegalFooter.tsx`; `apps/web/src/rides/RideDetail.tsx`; `e2e/record-history.spec.ts`; `pnpm -r test`; Playwright commands above | Footer is wired into `RideDetail`; the history E2E checks `#gradient-legal-v1` and the expanded National Road Traffic Act copy. Legal unit tests: 5 passed. | **PASS** | Copy says e-skateboards cannot legally be ridden on public roads or pavements in South Africa and frames use as private property; it does not authorize public-road riding. Scope note: the component defines the key/id but does not persist the collapsed state to `localStorage`; persistence behavior was not part of the specific A3 acceptance quoted for this gate. |
| D2 parity gate + negative control + CI | `packages/engine/test/engine-parity.test.ts`; `apps/api/test/engine-parity-gate.test.ts`; `.github/workflows/ci.yml`; `pnpm -r test` | Engine: `25 passed`; API parity gate: `6 passed`; corrupt fixture remains a negative control. CI has named engine and API parity test steps. | **PASS** | `spec-flat-25-corrupt` pins 5.8 Wh versus fresh ~14.4875 Wh; assertions require parity/SPEC checks to reject it and explicitly prove strict parity assertion throws. The API parity helper persists the fixture Wh to the fake store and rereads it; it is not itself a POST-route/Postgres persistence test. C2 route tests and the independent HTTP-injection experiment separately exercise server recomputation/storage. |
| Required command: typecheck | `$env:NO_COLOR=1; pnpm -r typecheck` | `packages/engine`, `apps/api`, and `apps/web` typecheck scripts all `Done`. | **PASS** | Exact command completed with exit 0. |
| Required command: all unit/API tests | `$env:NO_COLOR=1; pnpm -r test` | Engine 25 passed; web 60 passed; API 84 passed, 4 skipped. | **PASS** | 169 passed, 4 skipped. The skips are live-Postgres tests; they are not verified by this run. |
| Required command: build | `$env:NO_COLOR=1; pnpm build` | API tsup build success; Vite transformed 55 modules and built; both workspace scripts `Done`. | **PASS** | Exact command completed with exit 0. |
| Required command: Playwright E2E | `$env:NO_COLOR=1; pnpm exec playwright test` | `2 passed (15.7s)`. | **PASS** | Playwright starts API on 8081 with in-memory fakes and Vite on 5173; no Postgres. This is a green test command, but does not close the continuous record→history gap above. |
| Required command: Playwright repeat/flakiness | `$env:NO_COLOR=1; pnpm exec playwright test --repeat-each=3` | `6 passed (40.5s)`. | **PASS** | No flake observed across three repetitions; Playwright config sets retries to 0. |

## E2E assertion quality

The assertions are not generally tautological: `record-save.spec.ts` registers a session, installs a scripted GPS source, checks a rejected jump, stops and saves through the app, checks a UUID receipt, then queries the API and compares distance to the fixture's expected distance with a bounded tolerance and checks speed bounds. `record-history.spec.ts` separately creates a ride through the API, opens history/detail in the browser, checks rendered distance, `data-parity="match"`, and the legal footer. These catch substantial failures. However, the record spec's Wh assertion is only `> 0`, its history spec tests a separately seeded ride rather than the ride just recorded, and its UI Wh assertions only require text containing “Wh”. A broken app could therefore still satisfy both specs while the recorded ride never appears in history or while the record-screen physics are merely positive but wrong. This is why green Playwright results do not prove the full P1 acceptance row.

## Not verified / outside this gate

- Live-Postgres/PostGIS migrations, persistence, WKT behavior, integration authorization, and the live coverage threshold: 2 integration files / 4 tests were skipped because `GRAD_RUN_DB_TESTS=1` and `GRAD_DATABASE_URL` were not supplied. CI's Postgres job was inspected, not executed here.
- Physical GPS hardware, real-world GPS accuracy, and terrain/DEM sampling: this gate used scripted/synthetic coordinates, not a device or live GPS.
- API ownership was verified through real Fastify routes with in-memory stores, not the PgRideStore.
- No product code, tests, configuration, SPEC/PRODUCT/PROGRAM docs, or prohibited paths were changed/read/run. No commit was made. The pre-existing untracked `capetown-wine-tours-seo-pack.md` was left untouched.

## Verdict

P1 is **not genuinely done** against the stated acceptance row. Most implementation claims and all required local commands pass, including real-route physics/ownership checks and both E2E specs. Two material gaps remain: the save downsampler can emit a valid accepted track with an 80 m spacing gap despite the claimed 10–25 m band, and the E2E suite never carries the browser-recorded ride into history or checks the history physics against a SPEC regression oracle. Live Postgres remains unverified. The phase should not be signed off until the downsampling guarantee is corrected and the continuous record→persist→history acceptance is exercised.

---

# Re-verification (wave 3c)

**Verifier:** independent adversarial re-check of the two rows the prior verdict failed, 2026-10-17. I did not write the code under review. Nothing was committed. One throwaway script (`apps/api/tmp-verify-wave3c.mts`) was created, run with `pnpm --filter api exec tsx`, and deleted; `git status --porcelain` afterwards shows only the pre-existing untracked `capetown-wine-tours-seo-pack.md` and this report.

## Row 1 — P1 acceptance: record → persist → history, with SPEC physics within 5% (prior: FAIL) → **PASS**

Claimed fix: `359d5f9 test(e2e): carry the browser-recorded ride into history`.

Read-of-the-spec checks requested:

- **(a) Records in the browser, not seeded via the API.** `e2e/record-history.spec.ts:54` installs `ANCHOR_GPS_STUB` (`e2e/helpers/gps.ts:55`, `addInitScript` over `navigator.geolocation`, 25 km/h due east, `jumpFixIndex: 0`), then drives the DOM: Record tab → Record → wait `record-elapsed` → Stop → "Save ride". The only direct HTTP calls left in the file are `context.request.post("/v1/auth/register")` (line 43) and `context.request.get("/v1/rides")` (line 80) — **there is no `POST /v1/rides` seeding left**; the ride is created by the app's own save path.
- **(b) Same ride id carried into history.** `rideId` is parsed out of the app's own save receipt (line 77: `receipt.innerText().replace("Saved — ride ", "")`), then used to find the ride in the API list (line 83 `items.find((r) => r.id === rideId)`), to locate exactly one history row (lines 106–108 `[data-ride-id="${rideId}"]` + `toHaveCount(1)` + `toBeVisible`), and again in the detail assertions (lines 115–117). The seeded-demo path and the old "some ride matches" check are gone.
- **(c) The oracle is independent, not the app echoing itself.** `SPEC_ANCHOR_WH_PER_KM = 14.5` is a literal transcribed from `SPEC.md:129` ("Flat, 25 km/h, 1 km | 14.5 Wh"), and the assertion compares `saved.battery_wh_used / (saved.distance_m / 1000)` against it inside a 5% band. I verified the constant independently of the app: `segWh(1000, 0, 116.8, 25) = 14.4875 Wh` (−0.086% vs the SPEC table), which is exactly the pinned `PERSISTED_FLAT_25 = 14.48751054527136` in `packages/engine/test/fixtures/parity-fixtures.ts:101`. Sensitivity of the oracle (my own runs): drivetrain `eff 0.9` → 12.878 Wh/km (−11.2%, fails); `cda +10%` → 15.141 (+4.4%, inside); mass +5% → 14.885 (+2.7%, inside). So it is a genuine independent oracle that fails on any energy error ≥ ~5% — the SPEC's own tolerance — but it does not catch sub-5% parameter drift. That is the band SPEC §11.3 defines, not a defect of the fix.

Commands run and observed output:

| Command | Result |
|---|---|
| `$env:NO_COLOR=1; pnpm exec playwright test` | `ok 1 [chromium] › e2e\record-history.spec.ts:37:7 › …SPEC-anchor physics (10.0s)`; `ok 2 [chromium] › e2e\record-save.spec.ts:29:5 (11.0s)`; `2 passed (24.9s)`; **exit 0** |
| `$env:NO_COLOR=1; pnpm exec playwright test --repeat-each=3` | 6 runs, all `ok` (history spec 10.0s / 10.0s / 10.4s); `6 passed (1.1m)`; **exit 0** (config `retries: 0`, `workers: 1`) |

Counterexamples / caveats I could not turn into a FAIL:

1. `expect(saved.distance_m).toBeGreaterThan(20)` and the on-screen `data-ride-wh` / `detail-wh` assertions (`toContainText(/Wh/i)`) are still loose; the physics is pinned at the API level instead of the DOM. The recorded leg is short (~55 m ⇒ ~0.8 Wh), so only the Wh/km *ratio* is meaningful — valid because `scoreRoute` is linear in distance on a flat line (which is why the per-km form of the anchor is legitimate).
2. The premise guard (`|avg_speed_kmh − 25| / 25 < 5%`) is what licenses applying the anchor; it is asserted first, so a mis-shaped feed cannot silently make the oracle vacuous.

## Row 2 — Saved track spacing bounded (prior: FAIL) → **PASS** (with one precision caveat)

Claimed fix: `bf7682d fix(engine): carry the remainder correctly in resample` + `3674192 fix(web): guarantee the saved track spacing`.

Mechanism re-read: `packages/engine/src/geometry.ts:28-55` now emits while a full step still fits between the last emitted point and the end of each segment (`while (sinceLast + (segLen - along) >= step)`), carrying the remainder across vertices, and always keeps the exact endpoint. `apps/web/src/record/save.ts:93-101` `downsampleTrack` is now `resample(fixes.map(asLatLon), TRACK_DOWNSAMPLE_M /* 20 */)` with 7-dp quantisation.

My own experiment (throwaway script, since deleted) — not the repo's tests:

| Input to `resample` (step 20) | out points | max adjacent gap | final gap |
|---|---|---|---|
| 20 × 10 m fixes | 11 | 20.000 | 10.000 |
| one 80 m leg | 5 | 20.000 | 20.000 |
| 10 × 10 m + one 80 m leg | 10 | 20.000 | 20.000 |
| 40 × 5 m fixes | 11 | 20.000 | 15.000 |
| duplicate / zero-length points | 4 | 20.000 | 5.000 |
| line shorter than the step, 1 point, 0 points | 2 / 1 / 1 | 20 / 0 / 0 | — (no NaN, no infinite loop) |
| **400 randomised lines** (mixed 0–3 m short segments, 10–22 m, 40–160 m legs) | — | **worst gap 20.00000000000022 m** | — |

Real `downsampleTrack` on the exact input that broke the prior gate (10 m fixes ×10 → one **accepted** 80 m leg over 6 s, 48 km/h → 10 m fixes ×10): **15 points, max gap 20.00397 m, min non-final gap 19.99 m, every coordinate q7-quantised**. Replaying the *pre-fix* stride algorithm on the same input still produces **max gap 79.91 m** — the original counterexample reproduces exactly, and the new code removes it.

Precision caveat (the only inaccuracy I found): the commit message says "no adjacent `track` gap may exceed 20 m". The measured worst case is **20.00397 m** — 7-dp quantisation adds up to ~4 mm, and float error ~1e-13. The tests assert `maxGap <= TRACK_DOWNSAMPLE_M + 0.5`, so the real guarantee is ≤ 20 m + ~5 mm, not ≤ 20 m. Immaterial against SPEC §8.2's 10–25 m band, but the claim as written is off by ~0.02%.

`resample` is not on the scoring/elevation/physics path — verified by grep over every `.ts/.tsx` outside `node_modules`/`dist`: the only production caller is `apps/web/src/record/save.ts:98`; `physics.ts`, `scoring.ts`, `elevation.ts`, `verdict.ts` and all of `apps/api` never reference it. `git diff --name-only 3a43335 HEAD` touches only 8 files (engine geometry + its tests, web save/tracker tests/seed, the two e2e files) — no engine physics file, no `packages/engine/test/fixtures/parity-fixtures.ts`. The parity fixtures build 2-point straight tracks that never pass through `resample`.

Parity gate re-run inside `pnpm -r test`: `packages/engine` → `test/engine-parity.test.ts (8 tests)` ok, `Test Files 2 passed (2) / Tests 28 passed (28)`; `apps/api` → `test/engine-parity-gate.test.ts (6 tests)` ok. Fresh recompute still equals the pinned 14.4875 / 24.6751 / 51.3492 Wh, and the corrupt `spec-flat-25-corrupt` (5.8 Wh) negative control is still rejected.

Counterexample to the commit's wording, measured not assumed: `recomputeRide` *does* take its geometry from `track` (`distanceM = cumulative(input.track)`, `scoreRoute(input.track, elev, …)`), so a different `track` can in principle move a stored Wh. Old stride vs new resample on realistic 1 Hz lines: Wh delta **−0.00035 %** (straight 25 km/h, 120 s), **−0.00009 %** (curved 25 km/h, 600 s), **+0.00098 %** (3 km/h, 600 s). Non-zero, but three orders of magnitude inside the 5% SPEC band, and exactly zero for every pinned parity fixture. So "no stored energy value can have moved" is true for the existing fixtures and true-in-practice (≤0.001%) for newly web-saved rides; it is not literally zero for new saves.

## Required commands (re-run)

| Command | Exit | Observed |
|---|---|---|
| `$env:NO_COLOR=1; pnpm -r typecheck` | **0** | `packages/engine typecheck: Done`, `apps/api typecheck: Done`, `apps/web typecheck: Done` |
| `$env:NO_COLOR=1; pnpm -r test` | **0** | engine `Test Files 2 passed (2)` / `Tests 28 passed (28)`; web `Test Files 9 passed (9)` / `Tests 61 passed (61)` (was 60 — the new dropout regression test); api `Test Files 10 passed | 2 skipped (12)` / `Tests 84 passed | 4 skipped (88)`. The 4 skips are the env-gated live-Postgres integrations (`auth.integration.test.ts` 1, `rides.integration.test.ts` 3) — expected, not a failure |
| `$env:NO_COLOR=1; pnpm build` | **0** | api tsup build; web `✓ 55 modules transformed`, `✓ built in 901ms`, `dist/assets/index-g3gr4BFD.js 268.20 kB` |
| `$env:NO_COLOR=1; pnpm exec playwright test` | **0** | `2 passed (24.9s)` |
| `$env:NO_COLOR=1; pnpm exec playwright test --repeat-each=3` | **0** | `6 passed (1.1m)`, no flake |

## Anti-pattern check: was any assertion loosened?

**Net strengthened.** Two E2E assertions were *deleted* from `e2e/record-history.spec.ts` and are **not** reinstated there, so I am recording them rather than glossing them:

1. `await expect(page.getByTestId("detail-verdict")).toBeVisible()` — removed. Still asserted at unit level by `apps/web/src/rides/detail-dom.test.tsx:43,45` (`detail-verdict-badge`, `detail-verdict-text`).
2. The legal footer's expanded-copy check (`click legal note` → `toContainText(/National Road Traffic Act 93 of 1996/)`) — removed. Footer presence on the route-showing surface is still asserted E2E (`#gradient-legal-v1` visible, `toHaveCount(1)`), and the copy itself is still asserted by `apps/web/src/legal/LegalFooter.test.tsx:30,39`.

Coverage therefore *moved* from E2E to unit for those two; no assertion was weakened in order to make a row go green. Everything else got tighter: `seed.test.ts` `expect(maxLeg).toBeLessThan(100)` → `toBeLessThanOrEqual(TRACK_DOWNSAMPLE_M + 0.5)`; a new dropout regression test in `tracker.test.ts`; three new multi-segment `resample` regressions in `regression.test.ts` (the old test used one long segment, where the carry bug is invisible); the parity *marker* check was replaced by a real SPEC-number oracle on the ride the browser actually recorded. `e2e/record-save.spec.ts` was not modified by any of the three commits and still asserts the rejected jump fix, the UUID save receipt and distance-vs-ground-truth.

## Re-verification verdict

Both previously failing rows are **PASS** on their own evidence: the continuous record → persist → history acceptance is now exercised end to end in one spec against an independent SPEC.md oracle, and the saved `track` spacing is mechanically bounded (worst measured gap 20.004 m vs the pre-fix 79.9 m on the same input). Standing caveats: the 20 m bound is really 20 m + ~5 mm, the row/detail Wh text assertions remain loose, two E2E assertions moved to unit tests, and live Postgres/PostGIS integration remains unverified (4 env-gated skips, unchanged).