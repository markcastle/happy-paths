# Tasks

## In progress

## Done

- [x] 2026-08-23 — Path overlay disappears ~5s after load (map remount / style wipe)
- [x] 2026-08-23 — Bake path layers into the MapLibre style and create the map once
- [x] 2026-08-24 — Keep overlay on style.load/styledata/sourcedata and restore after wipes

- [x] 2026-11-30 — No paths at all on preview: MapLibre worker missing from built bundle
- [x] 2026-11-30 — Add to Home Screen button under the offline maps section (manifest + icons)

## Discovered During Work
- Preview/published run a built bundle; maplibre's worker wasn't emitted there, so vector tiles never loaded (dev server worked).

- Path layers were added in the `load` handler, so any style reapply dropped them.
- `initialCenter` was an effect dependency, so the 5s geolocation timeout destroyed and recreated the map.
- Geolocation success and timeout can both fire; neither callback settled the other.
- `queryRenderedFeatures({ layers: ["row-lines"] })` throws once the overlay is gone.
- No test runner was set up for the TypeScript app.
