<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Map
- Below detail zoom, load simplified provider path tiles through the bounded overview loader (limited concurrency, tile/feature caps and an LRU cache); never reset the detail vector source to keep paths visible while zooming.
- OpenFreeMap ships the full path network only in zoom-14 tiles (z12 ≈3%, z13 ≈16% of paths), so the detail source starts at z14 and the overview loader prefers z14 tiles, falling back to coarser zooms only when the view exceeds the tile cap.
- Preload the bounded overview at detail zoom and overlap its visibility with detail layers so zooming out never switches to an unprepared source.
- Register MapLibre's worker via `maplibre-gl-worker.mjs?worker&url` + `setWorkerUrl` before creating any map: production builds don't emit the worker otherwise, so vector (path) tiles silently never load while raster tiles still show. Verify path rendering against a built bundle, not only the dev server.

## Map options
- Keep map options in a viewport-bounded sheet with a fixed header, tabs and one scrolling content area, so controls remain reachable on short phone screens without remounting the map.
- Render recommendation data directly in the More tab rather than mounting another dialog, avoiding redundant navigation and popup state.
