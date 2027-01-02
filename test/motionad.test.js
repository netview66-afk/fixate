import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PRESETS, renderAd } from "../motionad.js";

test("every motion preset renders a video", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mt-"));
  try {
    for (const name of ["photo", "shade", "words"])
      execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=red@0.5:s=1080x1080,format=rgba", "-frames:v", "1", join(dir, `${name}.png`)]);
    for (const preset of PRESETS) assert.ok(statSync(await renderAd(dir, "1080x1080", preset)).size > 1000, preset);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
