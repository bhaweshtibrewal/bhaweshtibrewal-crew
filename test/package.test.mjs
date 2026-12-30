import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VERSION } from "../dist/server.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const reg = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));

test("registry file, package and server agree on name and version", () => {
  assert.equal(reg.name, pkg.mcpName);
  assert.match(reg.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.ok(reg.description.length <= 100);
  assert.equal(reg.packages[0].identifier, pkg.name);
  assert.equal(reg.packages[0].transport.type, "stdio");
  assert.equal(reg.version, pkg.version);
  assert.equal(reg.packages[0].version, pkg.version);
  assert.equal(VERSION, pkg.version);
});

test("the fixed-version command in the README is this version", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(/^claude mcp add .*$/m.exec(readme)[0], `claude mcp add crew -- npx -y bhaweshtibrewal-crew@${pkg.version} --read-only --pack founder`, "the first install command: fixed version, read-only, the founder pack");
  assert.deepEqual([...readme.matchAll(/bhaweshtibrewal-crew@([\d.]+\d)/g)].map((m) => m[1]), [pkg.version]);
});

test("package is named bhaweshtibrewal-crew with a matching bin and registry name", () => {
  assert.equal(pkg.name, "bhaweshtibrewal-crew");
  assert.deepEqual(Object.keys(pkg.bin), ["bhaweshtibrewal-crew"]);
  assert.equal(reg.name, "io.github.bhaweshtibrewal/bhaweshtibrewal-crew");
});

test("the tool table in the README holds exactly the tools in the code", () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const table = read("README.md").split(/^## Tools$/m)[1].split(/^## /m)[0];
  const listed = [...table.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
  const registered = [...read("src/server.ts").matchAll(/registerTool\(\s*"(\w+)"/g)].map((m) => m[1]);
  assert.ok(registered.length > 0);
  assert.deepEqual(listed.sort(), registered.sort());
});

test("NOTICE carries the product's own name", () => {
  assert.match(readFileSync(new URL("../NOTICE", import.meta.url), "utf8"), /^Bhawesh Tibrewal's AI Crew MCP, Copyright 2026 Bhawesh Tibrewal\.\n/);
});

test("glama.json names the maintainer", () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL("../glama.json", import.meta.url), "utf8")), { $schema: "https://glama.ai/mcp/schemas/server.json", maintainers: ["bhaweshtibrewal"] });
});
