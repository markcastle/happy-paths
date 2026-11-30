import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { installHint } from "../src/lib/installPrompt.ts";

// The "Add to Home Screen" button only works where the browser offers its own
// dialog; everywhere else the user has to be told the manual steps.
describe("home screen install hint", () => {
  it("tells iPhone and iPad users to use Share", () => {
    const hint = installHint({ standalone: false, ios: true, android: false, canPrompt: false });
    assert.equal(hint, "In Safari: tap the Share button, then Add to Home Screen.");
  });

  it("tells other users to use the browser menu", () => {
    const hint = installHint({ standalone: false, ios: false, android: true, canPrompt: false });
    assert.equal(
      hint,
      "Open your browser's menu, then tap Install app or Add to Home Screen.",
    );
  });

  it("gives no instructions when the browser can show its own dialog", () => {
    assert.equal(
      installHint({ standalone: false, ios: false, android: true, canPrompt: true }),
      null,
    );
  });

  it("gives no instructions once the app is installed", () => {
    assert.equal(
      installHint({ standalone: true, ios: false, android: false, canPrompt: false }),
      null,
    );
  });
});

describe("home screen manifest", () => {
  it("declares a standalone app with icons at every required size", () => {
    const raw = readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8");
    const manifest = JSON.parse(raw);
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.start_url, "/");
    assert.ok(manifest.icons.some((i: { sizes: string }) => i.sizes === "192x192"));
    assert.ok(manifest.icons.some((i: { sizes: string }) => i.sizes === "512x512"));
    assert.ok(manifest.icons.some((i: { purpose: string }) => i.purpose === "maskable"));
  });

  it("is linked from the app head with an apple touch icon", () => {
    const src = readFileSync(new URL("../src/routes/__root.tsx", import.meta.url), "utf8");
    assert.match(src, /manifest\.webmanifest/);
    assert.match(src, /apple-touch-icon/);
  });
});
