import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classifyTileFeature } from "../src/lib/rowKinds.ts";

describe("classifyTileFeature", () => {
  it("classifies a designated bridleway", () => {
    assert.equal(classifyTileFeature({ subclass: "bridleway" }), "bridleway");
    assert.equal(classifyTileFeature({ subclass: "path", horse: "designated" }), "bridleway");
  });

  it("treats steps as a footpath rather than other_path", () => {
    assert.equal(classifyTileFeature({ class: "path", subclass: "steps" }), "footpath");
  });

  it("falls back when the tile has no usable tags", () => {
    assert.equal(classifyTileFeature({}), "other_path");
  });
});
