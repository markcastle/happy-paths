import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cappedOverview, overviewTiles, planOverview, workerSafeFeature, OVERVIEW_MIN_ZOOM, DETAIL_MIN_ZOOM, OVERVIEW_TILE_LIMIT } from "../src/lib/pathOverview.ts";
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
  it("keeps paths from zoom 10 and only uses the vector detail source at full-detail zoom 14", () => {
    assert.equal(OVERVIEW_MIN_ZOOM, 10);
    assert.equal(DETAIL_MIN_ZOOM, 14);
  });
  it("uses full-detail zoom-14 tiles for a phone-sized view at zoom 12", () => {
    // About 402x800 px at zoom 12 around Welwyn.
    const tiles = planOverview({ west: -0.245, east: -0.167, north: 51.84, south: 51.76 });
    assert.ok(tiles.length > 0 && tiles.length <= OVERVIEW_TILE_LIMIT);
    assert.ok(tiles.every((tile) => tile.z === 14));
  });
  it("falls back to coarser tiles rather than exceeding the tile cap", () => {
    const tiles = planOverview({ west: -1.5, east: 1, north: 52.5, south: 51 });
    assert.ok(tiles.length <= OVERVIEW_TILE_LIMIT);
    assert.ok(tiles.every((tile) => tile.z < 14));
  });
  it("caps a huge view at the tile limit with unique tiles", () => {
    const tiles = overviewTiles({ west: -180, east: 180, north: 85, south: -85 }, 12);
    assert.equal(tiles.length, OVERVIEW_TILE_LIMIT);
    assert.equal(new Set(tiles.map((tile) => tile.key)).size, OVERVIEW_TILE_LIMIT);
  });
  it("never sends more than 30000 paths to the overview renderer", () => {
    const feature: Feature = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } };
    assert.equal(cappedOverview(Array.from({ length: 31000 }, () => feature)).features.length, 30000);
  });
});