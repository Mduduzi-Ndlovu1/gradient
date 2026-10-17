# Gradient — End-to-End Delivery Programme (PROGRAM.md)

**Status:** Written by W2-C (Wave 2). Encodes decisions already made by the orchestrating human; not a re-derivation. Evidence for current state: `.opencode/plan/wave-2/state-assessment.md` (repo at git head 6d41343, end of PLAN.md Phase 0 only). Canonical inputs: `PRODUCT.md`, `PLAN.md` §3/§5.2/§16/§17/§19, `SPEC.md` (physics + legal note, untouched here).

## 1. Document ownership (read first)

| Document | Owns | Notes |
|---|---|---|
| `PLAN.md` §4–§16 | Architecture handbook | Stays valid; this document never contradicts it |
| `PRODUCT.md` | Product definition | **Supersedes `PLAN.md` §3 (scope/non-goals) and §17 (delivery plan) framing**, per its Wave-1 status header. Reconciliation of the underlying text is an open decision (OD-02) |
| `SPEC.md` | Physics + legal note | Canonical; unmodified by this programme |
| `PROGRAM.md` (this) | **Delivery sequencing only** | Phases, tracks, work orders, governance, risks |

## 2. North Star
**Primary metric: Weekly Active Riders (WAR)** — riders who record ≥1 ride per week. Success requires >40% 4-week retention on the Cape Town private-terrain wedge. No feature work is allowed to compromise this.

### 2.1 Executive decision
Earn verified usage first; prove (or disprove) the differentiator second. The unverified absence claim is tracked as [ASSUMPTION] (OD-01). If competitors also compute gradient-aware range, Gradient wins on physics correctness, clarity of verdict, and UX. If they do not, we validate from real usage. This decision governs all sequencing in §5.
| Map stack, backups, E2E, offline | MISSING | P2–P5 scope |
| Caddy/TLS | DONE, **one defect**: `//` comment (Caddy wants `#`) likely breaks parse | Fix syntax |
| Monorepo tooling | dev+lint scripts are echo TODOs | Root dev, ESLint flat config (PLAN §15) |
| Unverified | `infra/.env.example` contents unread; compose stack not run; no api code references Redis | Fuel for P0 |

## 3. Delivery strategy — four parallel tracks

| Track | Dept | Owns | Primary repo surface |
|---|---|---|---|
| A — Client/Product | D3 | Ride UX and route-planning UX | `apps/web` |
| B — Platform | D2 | Map data stack and routing | `infra/`, map services |
| C — API/Data | D4 | Persistence, endpoints, migrations | `apps/api` |
| D — Quality | D5 | Tests and gates, continuous across all phases | CI, `apps/api/test`, Playwright |

## 4. Phase plan

| Phase | Depends | Tracks | Deliverables | Acceptance |
|---|---|---|---|---|
| **P0 Foundations** — DONE/PARTIAL | — | all | Remaining: lint config; `infra/.env.example` completeness; Caddy deploy path (fix `//` defect) | `pnpm -r typecheck` and engine oracle green in CI |
| **P1 Ride core** | P0 | A, C, D | `rides` migration + drizzle mirror; rides API (POST/GET/GET:id/PATCH/DELETE) with Zod boundary, ownership checks, server-side engine recomputation; web record screen (GPS `watchPosition`, live stats); web history list + ride detail (map replay, elevation profile, engine verdict) | A rider records a ride, it persists, and history shows physics matching the SPEC regression values within 5%. **Plus the Playwright E2E gate (`pnpm exec playwright test`, chromium) green on record → persist → history.** Out of scope: planning, offline, self-hosted maps |
| **P2 Plan + offline** | P1 | A, C, D | Route-planning UI port (geocode → route → elevation → score → verdict); draw-a-route mode; API proxy endpoints for geocode/route/elevation (third-party rate limits + keys managed server-side); IndexedDB op-queue + background sync | A ride records offline and syncs on reconnect with zero manual steps; a route can be planned and scored |
| **P3 Self-hosted map stack** | P2 | B, D | tileserver-gl (SA MBtiles), Photon geocoder, elevation service, Caddy routes; retire direct third-party calls | Planning works with zero third-party dependencies; Nominatim 1 req/s ceiling gone |
| **P4 Gradient-aware routing** | P3 | B, D | GraphHopper with the custom model from `SPEC.md` Task 1 (average_slope / max_slope / surface costing, inline elevation) | A route separated by a ridge returns a path around it, measurably different from the OSRM path on ≥1 Cape Town test case |
| **P5 Hardening & launch** | P1–P4 | D, B | Extend the P1 Playwright harness to all critical flows; privacy-first defaults; mandatory legal footer; Redis rate limits; nightly `pg_dump`; uptime-kuma monitors; one restore drill | Launch-readiness checklist passes; restore drill reproduces the engine oracle against a known ride |

**Deferred (post-v1, NOT in v1):** social/feeds/kudos/comments; segments/leaderboards; clubs/challenges; native mobile app; BLE telemetry. (Matches `PRODUCT.md` non-goals; `PLAN.md` §3.1 profiles/follows rows are superseded by `PRODUCT.md` until OD-02 resolves.)

## 5. P1 work-order backlog

Dept = track from §3. Acceptance criteria are mechanically checkable. The three MISSING areas in `state-assessment.md` (API rides endpoints, web recording, web history) motivate the **product rows** (C1, C2, A1, A2). Rows D1–D3 and A3 are quality/legal assurance rows that exist regardless of current state.

| WO ID | Dept | Title | Deliverable | Acceptance criteria | Suggested model |
|---|---|---|---|---|---|
| WO-P1-C1 | C | `rides` migration + drizzle mirror | `apps/api/migrations/0002_rides.sql` + drizzle schema addition | CI's live-Postgres integration job applies 0002 on a clean DB without error; `pnpm -r typecheck` green | `opencode-go/qwen3.8-flash` |
| WO-P1-C2 | C | Rides API module | POST/GET/GET:id/PATCH/DELETE under session guard, Zod boundary, ownership checks, server-side engine recomputation on write | Integration test asserts non-owner gets 403/404; stored Wh equals engine output within 0.1% on the 3 SPEC cases | `opencode-go/deepseek-v4.1-flash` |
| WO-P1-A1 | A | Web record screen | `apps/web/src/record/`: `watchPosition` 1 Hz, live stats, save-to-API | Unit test on a synthetic 1 Hz GPS fixture: derived path length within 2% of fixture ground truth; no derived speed exceeds configured `MAX_RIDE_SPEED_KMH` (default 60 — an engineering filter, NOT a sourced spec value); a single >100 m fix jump is rejected rather than converted to a speed spike | `opencode-go/glm-5.3-flash` |
| WO-P1-A2 | A | Web history list + ride detail | `apps/web/src/rides/`: list with date/distance/speeds/Wh; detail with map replay, elevation profile, verdict; JSON/GPX export | List renders >100 seeded rides and virtualizes (DOM row count ≤ 20 regardless of total); detail reproduces the engine verdict shown at save, with identical engine outputs | `opencode-go/mimo-v2.5` |
| WO-P1-D1 | D | Rides API tests | Unit + live-Postgres integration tests for WO-P1-C2 wired into the existing CI job | Coverage of rides module ≥80%; CI red on seeded ownership-violation fixture | `opencode-go/claude-haiku-5-5` |
| WO-P1-D2 | D | Engine-parity gate | CI check asserting persisted ride Wh vs engine recomputation within 5% of SPEC regression values | Explicit failing fixture committed; gate fails before it passes | `opencode/big-pickle` |
| WO-P1-A3 | A | Legal footer on route-showing surfaces | `gradient-legal-v1` collapsible footer on ride detail (the first route-showing surface in v1) | Component test asserts footer id `gradient-legal-v1` is present on every route-showing surface. First step is to INSPECT the prototype's existing footer and port it; do NOT assume it is absent | `opencode-go/longcat-2.5-preview-free` |
| WO-P1-D3 | D | P1 end-to-end gate | Seed → API → history manual-verification script + signoff checklist vs P1 acceptance row | Gate run reproduces: record→persist→history physics within 5%; checklist archived in repo | `opencode-go/gpt-6-luna` (verifier family differs from C1's qwen author) |

## 6. Governance

- **Caps:** every wave declares a **spawn cap** and a **USD cap** before starting and **halts at whichever cap is hit first**. Caps recorded in the wave state file at spawn time.
- **Three-family rule:** author and verifier of each artifact must be different model families. Family map: Anthropic (`claude-haiku-5-5`) · Zhipu (`glm-5.3-flash`) · Meituan (`longcat-2.5-preview-free`) · Alibaba (`qwen3.8-flash`) · DeepSeek (`deepseek-v4.1-flash`) · Xiaomi (`mimo-v2.5`) · OpenAI (`gpt-6-luna`) · OpenCode house (`opencode/big-pickle`). Across any wave, ≥3 distinct families appear.
- **Escalation rule:** two failed attempts at one artifact → halt that artifact and escalate to the human. No third attempt by agents.
- **Prohibited touching (risk G-R02):** no agent may open, run, or modify `resurrect-dead-employees.ps1`, `replace-dead-employee*.ps1`, `auto-rehire-input.ps1`, `rehire-points.json`.
- `PRODUCT.md` caution applies to all copy work: the differentiator is an unverified absence claim; no marketing framing may assert it as established.

## 7. Risk register

Carried from `PLAN.md` §19 (L/I/Sev as assessed there) plus new ones.

| ID | Risk | Source | Trigger | Mitigation |
|---|---|---|---|---|
| G-R01 | Scope creep into full Strava parity (`PLAN.md` R-01, Critical) | §19 | "Strava does X" requests | Phase gates each phase; non-goals list in §4 Deferred |
| G-R02 | Legal: e-skates illegal on SA public roads (`PLAN.md` R-02, Critical) | §19 / `PRODUCT.md` legal framing | Copy implying road use | `PRODUCT.md` framing: never present public-road riding as permissible; sourced venue policies only |
| G-R03 | Segment-matching correctness (`PLAN.md` R-03, Critical) — **deferred out of v1** | §19 | Leaderboard phase arrives | Conservative thresholds, fixtures, §15.1 trace fixtures before any segment work |
| G-R04 | GPS accuracy on a skateboard (`PLAN.md` R-04) | §19 | Drift/dropouts in P1 recording | 1 Hz, cull thresholds, smoothing; tuner on real board data |
| G-R05 | Homelab uptime/power/ISP (`PLAN.md` R-05) | §19 | Outage during ride sync | UPS, Uptime Kuma (P5), portable compose |
| G-R06 | TLS reachability for phones on the road (`PLAN.md` R-06) | §19 | `watchPosition` blocked on insecure origin | Caddy TLS; WireGuard/tunnel fallback |
| G-R07 | Map pipeline RAM/disk (`PLAN.md` R-07) | §19 | OOM/disk full during P3 import | SA extract not planet; `PLAN.md` §16.5 sizing floor 16 GB/250 GB |
| G-R08 | Self-hosting ops burden (`PLAN.md` R-09) | §19 | Unpatched services | Frozen versions, weekly update window, nightly backups (P5) |
| G-R09 | iOS background tracking limits (`PLAN.md` R-12) | §19 | Recording throttled in background | Record with screen on (MVP); native app is deferred |
| G-R10 | **New:** core differentiator is an unverified absence claim | `PRODUCT.md` status header | Competitor ships gradient-based eSkate range | Treat as hypothesis; OD-01 decides validate vs accept |
| G-R11 | **New:** five unexplained `*dead-employee*`/`rehire` PowerShell scripts of unconfirmed ownership in repo | Orchestrator decision | Any agent touches them | Absolute prohibition (§6); never read/run/modify; OD-04 for ownership |
| G-R12 | **New:** `AGENTS.md` and `free-model-rotation.json` list models that do not exist in the live catalog | Orchestrator decision | Implemented config referencing dead models | Do not act on those lists; use live catalog only; OD-03 to clean up |

## 8. Milestones (relative notation only — no calendar dates)

| Milestone | Point | Signal |
|---|---|---|
| M+0 | P0 closure | Lint config, `.env.example`, Caddy path accepted |
| M+2w | P1 work orders WO-P1-C1/C2 + D1 in review | Rides API passes live-Postgres CI |
| M+4w | **M1 "the product exists"** | P1 acceptance row passes end-to-end |
| M+6w | P2 planning UI port complete | Route scored against third-party APIs |
| M+8w | P2 offline acceptance | Offline record → auto-sync |
| M+10w | P3 map stack live | Planning with zero third-party deps |
| M+12w | P4 GraphHopper routing | Ridge test case differentiates from OSRM |
| M+14w | **M2 launch readiness** | P5 checklist + restore drill pass |

## 9. Open decisions (parked, not resolved by this document)

| ID | Decision | Options |
|---|---|---|
| OD-01 | The differentiator — accept as hypothesis or fund validation | (a) Accept unverified absence claim with G-R10 label; (b) fund a validation work order ahead of P5 copy |
| OD-02 | `PLAN.md` §3/§17 reconciliation | Amend `PLAN.md` text to match `PRODUCT.md`, or mark §3/§17 superseded by pointer |
| OD-03 | Stale `AGENTS.md` model list | Update `AGENTS.md` + `free-model-rotation.json` to live catalog, or delete rotation policy |
| OD-04 | Ownership of the PowerShell scripts | Human reviews `*dead-employee*`/`rehire` scripts; agents take no action |
