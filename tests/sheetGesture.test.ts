import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SHEET_FLICK_VELOCITY_PX_PER_MS,
  SHEET_SWIPE_DISTANCE_PX,
  shouldFinishSheetSwipe,
} from "../src/lib/sheetGesture.ts";

describe("bottom sheet swipe completion", () => {
  it("closes after an 80px downward drag", () => {
    assert.equal(SHEET_SWIPE_DISTANCE_PX, 80);
    assert.equal(shouldFinishSheetSwipe(79, 0, "close"), false);
    assert.equal(shouldFinishSheetSwipe(80, 0, "close"), true);
  });

  it("opens after an 80px upward drag", () => {
    assert.equal(shouldFinishSheetSwipe(-79, 0, "open"), false);
    assert.equal(shouldFinishSheetSwipe(-80, 0, "open"), true);
  });

  it("accepts a quick flick in the gesture direction", () => {
    assert.equal(SHEET_FLICK_VELOCITY_PX_PER_MS, 0.5);
    assert.equal(shouldFinishSheetSwipe(20, 0.5, "close"), true);
    assert.equal(shouldFinishSheetSwipe(-20, -0.5, "open"), true);
  });

  it("springs back after a slow short drag or a flick the wrong way", () => {
    assert.equal(shouldFinishSheetSwipe(30, 0.2, "close"), false);
    assert.equal(shouldFinishSheetSwipe(30, -0.8, "close"), false);
    assert.equal(shouldFinishSheetSwipe(-30, 0.8, "open"), false);
  });
});
