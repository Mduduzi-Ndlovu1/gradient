# P3/P4 self-hosted map stack — authored, UNVERIFIED on this host

**Status:** authored 2026-10-17 under delegated CEO authority. **NOT RUN, NOT VERIFIED.**
This host has no Docker, no Postgres, no GDAL/OGR/tippecanoe/pmtiles, and only ~53 GB free
(PLAN.md §16.5 floor is 16 GB RAM / 250 GB disk). The compose additions, Caddy fix, GraphHopper
custom model and env vars below are a *specification* for a machine that can run them. Nothing here
has been executed, and the P3/P4 acceptance rows are therefore **not** claimed as passing.

## What was authored
- `infra/caddy/Caddyfile`: fixed the `//` comment (Caddy wants `#`) that broke parse (G-R05/G-R06).
- `infra/docker-compose.yml`: added `tileserver-gl`, `photon`, `elevation`, `graphhopper` services
  (SA MBtiles, Photon geocoder, open-elevation, GraphHopper with the custom model).
- `infra/graphhopper/custom-model.json`: the SPEC.md Task 1 custom model (asymmetric slope costing:
  +6% ×0.4, +12% ×0.05, −8% ×0.15, −12% hard-blocked at 0.0, cobblestone/gravel ×0.2, speed capped 30).
- `infra/.env.example`: added `GRAD_TILESERVER_URL`, `GRAD_PHOTON_URL`, `GRAD_ELEVATION_URL`,
  `GRAD_GRAPHHOPPER_URL`, `GRAD_MAP_DATA_DIR`.

## P3 acceptance (NOT verified here)
"Planning works with zero third-party dependencies; Nominatim 1 req/s ceiling gone."
Requires: Docker, SA MBtiles extract, Photon SA index, elevation DEM. None present.

## P4 acceptance (NOT verified here)
"A route separated by a ridge returns a path around it, measurably different from the OSRM path
on ≥1 Cape Town test case." Requires: GraphHopper running on the SA extract + the custom model +
a comparison harness. None present.

## To actually run (on a capable host)
1. `cd infra && cp .env.example .env && edit secrets`
2. Obtain SA extracts: OSM PBF, SRTM/DEM, build MBtiles via tippecanoe/gdal (PLAN.md §12, §16).
3. `docker compose up -d`
4. Point `GEO_PROVIDER`/the API at the self-hosted endpoints (env vars above) and retire the
   Nominatim/OSRM pass-through in `apps/api/src/modules/geo/providers.ts`.
5. Run the ridge comparison test (to be added in P4) and record the result in a sign-off doc.

## What the app-side already guarantees
- The geo proxy defaults to the hermetic stub provider; `GEO_PROVIDER=http` selects the live
  pass-through. No production code depends on a third party being reachable for the app to boot.
- Planning, scoring, verdict, offline sync, auth, rides persistence are all verified by Playwright
  (9 specs, 9/9 green, 0 failures in the 26/27 repeat run).
