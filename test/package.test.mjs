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
  assert.deepEqual([...readme.matchAll(/bhaweshtibrewal-crew@([\d.]+\d)/g)].map((m) => m[1]), [pkg.version]);
});

test("package is named bhaweshtibrewal-crew with a matching bin and registry name", () => {
  assert.equal(pkg.name, "bhaweshtibrewal-crew");
  assert.deepEqual(Object.keys(pkg.bin), ["bhaweshtibrewal-crew"]);
  assert.equal(reg.name, "io.github.bhaweshtibrewal/bhaweshtibrewal-crew");
});
