import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { DISCOVER_APPS } from "../src/lib/discoverApps.ts";

// The "Discover other apps" list has to open with live bus times, and every
// entry has to be a real https link with copy to show beside it.
describe("discover other apps list", () => {
  it("recommends live bus times first", () => {
    const first = DISCOVER_APPS[0];
    assert.ok(first, "the list must not be empty");
    assert.equal(first.url, "https://omnibus.thesparkyworld.com/");
    assert.match(first.tagline, /bus times/i);
  });

  it("recommends Omnibus and nothing else", () => {
    assert.equal(DISCOVER_APPS.length, 1);
    assert.deepEqual(
      DISCOVER_APPS.map((app) => app.id),
      ["omnibus"],
    );
  });

  it("lists only https links with a name, tagline and description", () => {
    for (const app of DISCOVER_APPS) {
      assert.ok(app.url.startsWith("https://"), `${app.id} must use https`);
      assert.ok(app.name.length > 0, `${app.id} needs a name`);
      assert.ok(app.tagline.length > 0, `${app.id} needs a tagline`);
      assert.ok(app.description.length > 0, `${app.id} needs a description`);
    }
  });

});
