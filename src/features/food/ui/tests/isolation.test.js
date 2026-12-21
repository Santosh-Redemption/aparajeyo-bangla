// What reaches the browser (ADR-F14). Plain JS, because the host app's `tsc` has no Bun types.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url)).replaceAll("\\", "/");

/** The files that a browser bundle of `entry` holds, relative to the Food folder. */
async function bundled(entry) {
  const result = await Bun.build({
    entrypoints: [root + entry], target: "browser", sourcemap: "external", external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  });
  const map = JSON.parse(await result.outputs.find((output) => output.kind === "sourcemap").text());
  return map.sources.map((path) => path.replaceAll("\\", "/"));
}

const isFrom = (folder) => (path) => new RegExp(`(^|/)${folder}/`).test(path) && !path.includes("node_modules/");

describe("the browser bundle", () => {
  it("of ui/ holds no API code, and no Node or Bun module", async () => {
    const files = await bundled("ui/index.ts");
    assert.ok(files.some((path) => path.endsWith("ui/DistrictFoodCommunity.tsx")), files.join("\n"));
    // v0.8: the menu component ships in the same bundle, under the same rules.
    assert.ok(files.some((path) => path.endsWith("ui/PlaceMenu.tsx")), files.join("\n"));
    assert.deepEqual(files.filter(isFrom("api")), []);
    assert.deepEqual(files.filter((path) => /^(node|bun):/.test(path)), []);
  });

  it("of the Food barrel holds no React component", async () => {
    const files = await bundled("index.ts");
    assert.ok(files.some((path) => path.endsWith("foodService.ts")), files.join("\n"));
    assert.deepEqual(files.filter(isFrom("ui")), []);
    assert.deepEqual(files.filter(isFrom("api")), []);
  });
});
