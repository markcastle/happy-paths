import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Paths only render when MapLibre's worker is bundled; without it the
// published/preview build shows the street map but never draws any paths.
describe("map worker", () => {
  it("bundles the MapLibre worker and registers it before creating the map", () => {
    const src = readFileSync(new URL("../src/components/RowMapView.tsx", import.meta.url), "utf8");
    assert.match(src, /maplibre-gl-worker\.mjs\?worker&url/);
    assert.match(src, /setWorkerUrl\(/);
  });
});
