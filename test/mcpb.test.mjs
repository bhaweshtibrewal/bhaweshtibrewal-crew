import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const file = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const read = (p) => readFileSync(file(p), "utf8");

test("the Claude Desktop manifest names every tool the server registers", () => {
  const registered = [...read("src/server.ts").matchAll(/registerTool\(\s*"(\w+)"/g)].map((m) => m[1]);
  assert.ok(registered.length > 0);
  assert.deepEqual(JSON.parse(read("mcpb/manifest.json")).tools.map((t) => t.name).sort(), registered.sort());
});

test("build-mcpb takes version and description from the package and refuses another version", () => {
  const dir = mkdtempSync(join(tmpdir(), "mcpb-"));
  copyFileSync(file("package.json"), join(dir, "package.json"));
  const pkg = JSON.parse(read("package.json"));
  const run = (v) => execFileSync(process.execPath, [file("scripts/build-mcpb.mjs"), dir, v], { stdio: "pipe" });
  run(pkg.version);
  const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  assert.equal(m.version, pkg.version);
  assert.equal(m.description, pkg.description);
  assert.throws(() => run("9.9.9"));
});

test("the install buttons in the README decode to the published command", () => {
  const readme = read("README.md");
  const want = { command: "npx", args: ["-y", "bhaweshtibrewal-crew"] };
  const cursor = new URL(readme.match(/https:\/\/cursor\.com\/install-mcp\?[^)\s"]+/)[0]);
  assert.deepEqual(JSON.parse(Buffer.from(cursor.searchParams.get("config"), "base64").toString()), want);
  assert.equal(cursor.searchParams.get("name"), "crew");
  const code = new URL(readme.match(/https:\/\/vscode\.dev\/redirect\?[^)\s"]+/)[0]).searchParams.get("url");
  assert.ok(code.startsWith("vscode:mcp/install?"));
  assert.deepEqual(JSON.parse(decodeURIComponent(code.split("?")[1])), { name: "crew", ...want });
});
