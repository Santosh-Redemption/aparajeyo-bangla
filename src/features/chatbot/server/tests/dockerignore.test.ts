// The image's build context is an allowlist (../.dockerignore). Docker's classic builder only walks
// into an excluded directory named literally in a `!` pattern (a `**` or `*` directory part is not
// enough), so every runtime directory is listed by name. This test keeps that list complete: a new
// server directory left out would ship an image that can't import it.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const SERVER = fileURLToPath(new URL("..", import.meta.url));
const NOT_SHIPPED = new Set(["tests", "node_modules"]);

function runtimeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return NOT_SHIPPED.has(name) && dir === SERVER ? [] : runtimeFiles(path);
    return /\.(ts|json|md|sql)$/.test(name) && !/^(vitest\.config\.ts|tsconfig\.json|package\.json)$/.test(name) ? [path] : [];
  });
}

test("every runtime file of server/ is admitted by a literal-directory pattern in .dockerignore", () => {
  const rules = readFileSync(join(SERVER, "..", ".dockerignore"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.startsWith("!server/"))
    .map((l) => l.slice(1));
  const admitted = (file: string) =>
    rules.some((rule) => {
      const dir = rule.slice(0, rule.lastIndexOf("/"));
      const ext = rule.slice(rule.lastIndexOf("/") + 1);
      const fileDir = file.slice(0, file.lastIndexOf("/"));
      const name = file.slice(file.lastIndexOf("/") + 1);
      return !dir.includes("*") && fileDir === dir && (ext === name || (ext.startsWith("*.") && name.endsWith(ext.slice(1))));
    });

  const missing = runtimeFiles(SERVER)
    .map((f) => `server/${relative(SERVER, f).replace(/\\/g, "/")}`)
    .filter((f) => !admitted(f));
  expect(missing).toEqual([]);
});
