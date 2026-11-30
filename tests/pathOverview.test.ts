import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cappedOverview, overviewTiles, workerSafeFeature, OVERVIEW_MIN_ZOOM, DETAIL_MIN_ZOOM } from "../src/lib/pathOverview.ts";
import type { Feature } from "geojson";

describe("bounded path overview", () => {
  it("makes decoded property bags safe for the map drawing worker", () => {
    const properties = Object.assign(Object.create(null), { class: "path", subclass: "footway" });
    const feature: Feature = { type: "Feature", properties, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };
    const safe = workerSafeFeature(feature);
    assert.equal(Object.getPrototypeOf(safe.properties), Object.prototype);
    assert.equal(safe.properties?.["class"], "path");
    assert.equal(safe.properties?.["subclass"], "footway");
  });
  it("extends simplified paths to zoom 10 without changing detail zoom 12", () => {
    assert.equal(OVERVIEW_MIN_ZOOM, 10);
    assert.equal(DETAIL_MIN_ZOOM, 12);
  });
  it("caps a large view at 64 unique zoom-12 tiles", () => {
    const tiles = overviewTiles({ west: -180, east: 180, north: 85, south: -85 });
    assert.equal(tiles.length, 64);
    assert.equal(new Set(tiles.map((tile) => tile.key)).size, 64);
    assert.ok(tiles.every((tile) => tile.key.startsWith("12/")));
  });
  it("covers the Welwyn view rather than requesting the whole region", () => {
    const tiles = overviewTiles({ west: -0.22, east: -0.18, north: 51.82, south: 51.78 });
    assert.ok(tiles.length > 0 && tiles.length < 10);
    assert.ok(tiles.every((tile) => tile.x === 2045 && tile.y >= 1356 && tile.y <= 1357));
  });
  it("never sends more than 12000 paths to the overview renderer", () => {
    const feature: Feature = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };
    assert.equal(cappedOverview(Array.from({ length: 13000 }, () => feature)).features.length, 12000);
  });
});