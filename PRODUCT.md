> **STATUS (Wave 1):** Draft product definition. **Supersedes** the product framing in `PLAN.md` §3 (scope/non-goals) and §17 (delivery plan), pending reconciliation. `SPEC.md` stays canonical for physics and the legal note. Evidence strength is weak: a few fetched sources, many unfetched URLs, one claim resting only on `SPEC.md`.
>
> **Do not treat the positioning as established; the core differentiator is an unverified absence claim.**

# Gradient — product definition draft (WO-07 corrected)

## Target user

**Primary (v1):** The Cape Town e-skate rider who rides outside OEM apps today — the enthusiast already holding together Strava (https://press.strava.com/articles/strava-adds-five-new-sports-to-enable-more-comprehensive-activity-tracking, press release verified) and forum threads asking which tracker is "MOST ACCURATE" ([UNVERIFIED — not fetched]: https://forum.esk8.news/t/ride-tracking-app/64681). Board type left open per WO-06 (no verified market-share data). Distribution signal: Evolve SA (https://rideevolve.co.za/collections/all-electric-skateboards, [UNVERIFIED — not fetched]).

**Evidence strength: WEAK.** WO-02's pain points come from truncated snippets of overseas threads; no SA rider threads surfaced in its degraded search budget. The SA rider base is an assumption.

## Core job

*"When I plan or ride a route, tell me whether my battery will survive it — on my board, on these hills — and keep an accurate record of what I actually rode."* Both top WO-02 jobs (never stranded; rides counted accurately), inferred from snippets, not interviews.

## Positioning

- **vs OEM apps (ExSkate by Exway; Hobbywing app):** pages load-verified only ([ExSkate](https://apps.apple.com/us/app/exskate/id1634367689) verified; [Hobbywing](https://apps.apple.com/us/app/electric-skateboard/id1348726739) and vendor pages [UNVERIFIED — not fetched]: https://www.exwayboard.com/pages/smart-phone-enabled-app-exway-app). Feature lists unverified: "show battery % and a logged route trace" [UNVERIFIED]; any feature-absence claim [UNVERIFIED].
- **vs Metr:** telemetry-first third-party app ([metr.at](https://metr.at) et al. [UNVERIFIED — not fetched]). Its tagline "Probably the most advanced telemetry app for electric skateboards" is vendor marketing, not independent.
- **vs Ride with GPS:** elevation and climb-grades planner for cyclists (site [UNVERIFIED — not fetched]: https://ridewithgps.com/route-planner).
- **vs Komoot:** e-bike planning exists (pages [UNVERIFIED — not fetched](https://support.komoot.com/hc/en-us/articles/10194685010970-Supported-sport-types)); no e-board battery planning [UNVERIFIED].
- **vs Strava:** Skateboarding exists as a sport type (press release verified); battery/range input absent [UNVERIFIED](https://support.strava.com/en-us/articles/15402005-what-sport-types-does-strava-support).
**Differentiator:** *[ASSUMPTION — unverified absence claim]* At launch, Gradient may be the only product predicting remaining range for a planned route from its gradient profile for electric skateboards, using zero-clamped energy math (no descent regen credit). Falsified by any shipped product computing eSkate range from route gradient. WO-01's flagged ASSUMPTION, inferred from feature descriptions — no source confirms a competitor lacks this.

## v1 scope

Seven features, SOLO CORE only (record + history + plan), all evidenced by SPEC.md physics; venue data is v0-grade, partly unverified.

1. **Ride recording (GPS + elevation).** *As a rider, I record a ride so I have a true log.* AC: path, time, speed post-save; no absurd artifacts above a plausible eSkate ceiling; recording survives backgrounding on the homelab PWA.
2. **Physics-accurate energy estimate per recorded ride.** AC: SPEC regression cases reproduce (flat 25 km/h = 14.5 Wh/km; 1.9 km/60 m = 51.4 Wh) within 5%; descent-only segments add 0 Wh (zero-clamp).
3. **History list + per-ride stats.** AC: saved rides with date, distance, max/avg speed, Wh; opens persisted record; self-hosted backend; exportable (JSON/GPX).
4. **Route planner with gradient profile.** AC: elevation profile with asymmetric gradient bands per SPEC (uphill bands weighted more; descent counted at zero demand).
5. **Range-on-route verdict.** AC: verdict = predicted Wh ≤ board capacity × USABLE (0.87); inputs rider-editable (mass incl. 6.8 kg vehicle, board Wh, speed); 5%-drift regression on the three SPEC cases.
6. **Board profiles.** AC: per-board battery and mass; crud retained locally; changing profile changes the verdict.
7. **Rideable-venue hints (Cape Town, v0 data).** AC: venues render only where a venue's own policy is directly sourced; public-road segments flagged, never encouraged. Candidates (Battery Park, Wiesenhof, municipal skateparks) come from a retailer blog (page verified; venue policies [UNVERIFIED]) — none asserted rideable until its policy is confirmed.

## Non-goals (v1)

1. **Social / feeds / followers / leaderboards** — out; Strava already owns the generic social lane.
2. **Segments** — out (WO-01: Strava's feature; also out of SOLO CORE).
3. **Clubs / group rides / challenges** — out. ("Promenade Mondays" scene claim: [UNVERIFIED], excluded.)
4. **Buying guidance / board recommendations** — WO-02 job #3; deferred.
5. **Hardware telemetry (BLE live data)** — deferred; phone GPS + manual Wh input is enough to falsify demand.

## Legal framing

Per WO-03 and SPEC: `{"public_road_legal": false, "private_venue_option_viable": true, "confidence": "medium"}`. Primary regulation: National Road Traffic Regulations (GNR.225 of 2000), Part 1 — Regulation 5(j) names "a type of motor cycle … generally known as a motorised skateboard" as not operable on a public road (http://www.kzntransport.gov.za/reading_room/acts/national/NRTA%20Regs%20Part%201.pdf). Act 93 of 1996 — per SPEC.md, not a fetched source — makes anything self-propelled a motor vehicle that must be registered; as no registration category exists, there is no compliance route. The National Road Traffic Amendment Act 8 of 2024 (https://www.gov.za/documents/acts/national-road-traffic-amendment-act-8-2024-english-afrikaans-10-dec-2024) is gazetted but uncommenced; no skateboard category. Exposure is personal liability/insurance, not a fine. This product **may not** encourage or present public-road or pavement riding as permissible; it **may** support private/controlled venues with owner permission and sourced venue policy (indoor parks may ban motorised boards: [UNVERIFIED] — its only source was dropped during remediation). The SPEC legal footer (`gradient-legal-v1`, collapsible but one tap away) is mandatory in every surface showing a route.

## Success metric

**Planner-to-ride conversion:** % of planner sessions ending in a completed recorded ride within 48 h, for users with ≥1 saved board profile. Target from post-launch baseline; not invented.

## Evidence status

Fetched web sources cited: **4 verified real** (NRT Regulations Part 1 PDF; Act 8 of 2024 gov.za page; ExSkate App Store page; Strava press release), **1 broken** (Sea Point Promenade URL, HTTP 404 — the "8 km/h protocol" claim has no support and was removed), and **~10 unverified and not fetched** (Exway, Hobbywing, metr.at, Ride with GPS, Komoot, Strava support article, esk8.news forum, rideevolve.co.za, sascootershop venue details, iroll details). Separately, SPEC.md (canonical, in-repo) carries the physics and the Act 93 position; it is not fetched verification — no verification row exists for that Act.

## Assumptions

1. A Cape Town/SA e-skate rider base exists at a usable size — distribution signals only.
2. WO-01's absence claim (no product predicts eSkate range from upcoming hills) — inferred, not proven.
3. Riders will accept manual entry of battery Wh and mass — untested.
4. Strava/Relive inaccuracy and app lock-in (WO-02 pains) are the most actionable pains — weak snippet evidence.
5. WO-01's OEM app description is stable as of 2026-10-17; the market can move before launch.

## Sources

- SPEC.md §§The physics model, Gradient bands are deliberately asymmetric, Legal note (canonical, in-repo; carries the Act 93 of 1996 claim — not independently fetched)
- National Road Traffic Regulations, GNR.225 of 2000, Part 1 (Reg 5(j)): http://www.kzntransport.gov.za/reading_room/acts/national/NRTA%20Regs%20Part%201.pdf
- Act 93 of 1996: rests on SPEC.md — no fetched verification. Reference: gov.za PDF https://www.gov.za/sites/default/files/gcis_document/201409/act93of1996.pdf [UNVERIFIED — not fetched]
- Amendment Act 8 of 2024 (uncommenced): https://www.gov.za/documents/acts/national-road-traffic-amendment-act-8-2024-english-afrikaans-10-dec-2024
- https://apps.apple.com/us/app/exskate/id1634367689 — verified real (loads; feature list not verified)
- https://press.strava.com/articles/strava-adds-five-new-sports-to-enable-more-comprehensive-activity-tracking — verified real
- [UNVERIFIED — not fetched]: https://support.strava.com/en-us/articles/15402005-what-sport-types-does-strava-support ; https://ridewithgps.com/route-planner ; https://support.komoot.com/hc/en-us/articles/10194685010970-Supported-sport-types ; https://www.komoot.com/ebikes ; https://metr.at ; https://apps.apple.com/us/app/metr-at/id1165745913 ; https://apps.apple.com/us/app/electric-skateboard/id1348726739 ; https://www.exwayboard.com/pages/smart-phone-enabled-app-exway-app ; https://forum.esk8.news/t/ride-tracking-app/64681 ; https://rideevolve.co.za/collections/all-electric-skateboards
- https://www.sascootershop.co.za/blogs/news/scooter-hoverboard-friendly-parks-cape-town — page real; venue policies unverified
- https://iroll.co.za/blogs/news/electric-scooters-legal-public-roads-south-africa — page real; details unverified
