import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// layers.js calls the editor's upload(file). A local function of the same name would silently replace it.
test("layers.js does not hide the video upload", () => {
  const code = readFileSync(new URL("../public/layers.js", import.meta.url), "utf8");
  assert.doesNotMatch(code, /(function|const|let|var)\s+upload\b/);
});
