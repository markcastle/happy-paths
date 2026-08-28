import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createCenterResolver, sameCenter } from "../src/lib/geolocationCenter.ts";

const WELWYN: [number, number] = [-0.2, 51.8];

describe("createCenterResolver", () => {
  it("uses the first successful fix", () => {
    const resolve = createCenterResolver(WELWYN);
    assert.deepEqual(resolve.fromSuccess({ longitude: -0.21, latitude: 51.81 }), [-0.21, 51.81]);
    assert.equal(resolve.fromError(), null);
    assert.equal(resolve.isSettled(), true);
  });

  it("ignores a late success after the 5s timeout", () => {
    const resolve = createCenterResolver(WELWYN);
    assert.deepEqual(resolve.fromError(), WELWYN);
    assert.equal(resolve.fromSuccess({ longitude: -0.21, latitude: 51.81 }), null);
  });

  it("ignores a timeout after a success already settled", () => {
    const resolve = createCenterResolver(WELWYN);
    resolve.fromSuccess({ longitude: -0.18, latitude: 51.79 });
    assert.equal(resolve.fromError(), null);
  });
});

describe("sameCenter", () => {
  it("treats identical coordinates as the same place", () => {
    assert.equal(sameCenter(WELWYN, [-0.2, 51.8]), true);
  });

  it("rejects a different location", () => {
    assert.equal(sameCenter(WELWYN, [-0.21, 51.8]), false);
  });
});
