import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PATH_LAYER_IDS,
  PATH_SOURCE_ID,
  applyPathFilter,
  buildPathFilter,
  createBaseStyle,
  defaultEnabledKinds,
  ensurePathLayers,
  hasPathLayers,
  keepPathOverlay,
  pathLayerDefinitions,
} from "../src/lib/mapStyle.ts";
import type { RowKind } from "../src/lib/rowKinds.ts";

function fakeMap(existing: string[] = [], sourceIds: string[] = ["paths", "path-overview"]) {
  const layers = new Map<string, unknown>();
  for (const id of existing) layers.set(id, { id });
  const sources = new Map<string, unknown>();
  for (const id of sourceIds) sources.set(id, { id });
  const filters = new Map<string, unknown>();
  return {
    layers,
    filters,
    sources,
    getLayer(id: string) {
      return layers.get(id);
    },
    addLayer(layer: { id: string }) {
      if (layers.has(layer.id)) {
        throw new Error(`Layer ${layer.id} already exists`);
      }
      layers.set(layer.id, layer);
    },
    getSource(id: string) {
      return sources.get(id);
    },
    addSource(id: string, source: unknown) {
      sources.set(id, source);
    },
    setFilter(id: string, filter: unknown) {
      filters.set(id, filter);
    },
  };
}

describe("createBaseStyle", () => {
  it("bakes the path overlay into the initial style", () => {
    const style = createBaseStyle();
    const ids = style.layers.map((layer) => layer.id);
    assert.deepEqual(ids, ["bg", "osm", ...PATH_LAYER_IDS]);
    assert.ok(style.sources[PATH_SOURCE_ID]);
  });

  it("returns an independent copy so MapLibre mutations cannot leak", () => {
    const first = createBaseStyle();
    first.layers.pop();
    const second = createBaseStyle();
    assert.ok(second.layers.map((layer) => layer.id).includes("row-hit"));
    assert.equal(first.layers.map((layer) => layer.id).includes("row-hit"), false);
  });
});

describe("ensurePathLayers", () => {
  it("is a no-op when the overlay is already present", () => {
    const map = fakeMap([...PATH_LAYER_IDS]);
    assert.deepEqual(ensurePathLayers(map), []);
    assert.equal(hasPathLayers(map), true);
  });

  it("restores layers after a style wipe", () => {
    const map = fakeMap(["bg", "osm"]);
    assert.equal(hasPathLayers(map), false);
    assert.deepEqual(ensurePathLayers(map), [...PATH_LAYER_IDS]);
    assert.equal(hasPathLayers(map), true);
  });

  it("does not throw when asked to restore twice", () => {
    const map = fakeMap();
    ensurePathLayers(map);
    assert.doesNotThrow(() => ensurePathLayers(map));
  });

  it("puts the vector source back if a style wipe removed it", () => {
    const map = fakeMap([], []);
    ensurePathLayers(map);
    assert.ok(map.getSource("paths"));
    assert.equal(hasPathLayers(map), true);
  });
});

describe("buildPathFilter", () => {
  const literalKinds = (filter: unknown): string[] => {
    const top = filter as unknown[];
    const inExpr = top[2] as unknown[];
    const literal = inExpr[2] as unknown[];
    return literal[1] as string[];
  };

  it("keeps only the enabled kinds", () => {
    const enabled = { ...defaultEnabledKinds(), track: false, other_path: false };
    assert.deepEqual(literalKinds(buildPathFilter(enabled)), ["footpath", "bridleway", "cycleway"]);
  });

  it("hides every path when no kinds are enabled", () => {
    const none = Object.fromEntries(
      (Object.keys(defaultEnabledKinds()) as RowKind[]).map((kind) => [kind, false]),
    ) as Record<RowKind, boolean>;
    assert.deepEqual(literalKinds(buildPathFilter(none)), []);
  });
});

describe("applyPathFilter", () => {
  it("does nothing when the overlay is missing", () => {
    const map = fakeMap();
    applyPathFilter(map, defaultEnabledKinds());
    assert.equal(map.filters.size, 0);
  });

  it("updates every overlay layer when present", () => {
    const map = fakeMap([...PATH_LAYER_IDS]);
    applyPathFilter(map, defaultEnabledKinds());
    assert.equal(map.filters.size, PATH_LAYER_IDS.length);
  });
});

describe("keepPathOverlay", () => {
  it("does nothing when the overlay is intact", () => {
    const map = fakeMap([...PATH_LAYER_IDS]);
    assert.equal(keepPathOverlay(map), false);
  });

  it("restores source and layers after a full style wipe", () => {
    const map = fakeMap(["bg", "osm"], []);
    assert.equal(keepPathOverlay(map), true);
    assert.ok(map.getSource("paths"));
    assert.equal(hasPathLayers(map), true);
    assert.equal(map.filters.size, PATH_LAYER_IDS.length);
  });
});

describe("pathLayerDefinitions", () => {
  it("draws the overlay above a transportation source layer", () => {
    for (const layer of pathLayerDefinitions()) {
      const overview = layer.id.startsWith("row-overview");
      assert.equal((layer as { source?: string }).source, overview ? "path-overview" : PATH_SOURCE_ID);
      assert.equal(layer.minzoom, overview ? 10 : 12);
      if (overview) assert.equal(layer.maxzoom, 12.5);
    }
  });
});
