import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CatalogError, defaultCatalogDir, loadCatalog, parseManifest, isSafeSkillPath } from "../dist/catalog.js";
import { tempDir } from "./helpers.mjs";

test("bundled catalogue parses, matches its pin and lists the crew", () => {
  const c = loadCatalog();
  assert.equal(c.pin.tag, "catalog-v2");
  assert.match(c.pin.commit, /^[0-9a-f]{40}$/);
  assert.ok(c.skills.length >= 100, `expected the whole crew, got ${c.skills.length}`);
  for (const s of c.skills) {
    assert.ok(s.files.some((f) => f.path === `skills/${s.name}/SKILL.md`));
    assert.ok(s.title && s.area);
  }
  assert.equal(c.byName.get("frontier-mode").kind, "plugin-with-hooks");
});

test("a changed bundled manifest is refused by the pin check", () => {
  const dir = tempDir("cat");
  cpSync(defaultCatalogDir(), dir, { recursive: true });
  const p = join(dir, "manifest.json");
  writeFileSync(p, readFileSync(p, "utf8").replace('"schema": 1', '"schema": 1 '));
  assert.throws(() => loadCatalog(dir), CatalogError);
});

function oneSkillManifest(mut) {
  const doc = JSON.parse(readFileSync(join(defaultCatalogDir(), "manifest.json"), "utf8"));
  const s = structuredClone(doc.skills[0]);
  mut(s);
  return JSON.stringify({ schema: 1, hub: doc.hub, skills: [s] });
}

test("manifest parse refuses bad refs, unsafe paths, foreign repos and a wrong bundle hash", () => {
  assert.doesNotThrow(() => parseManifest(oneSkillManifest(() => {})));
  assert.throws(() => parseManifest(oneSkillManifest((s) => { s.ref = "main"; })), /bad ref/);
  assert.throws(() => parseManifest(oneSkillManifest((s) => { s.files[1].path = `skills/${s.name}/../../x.md`; })), /unsafe path/);
  assert.throws(() => parseManifest(oneSkillManifest((s) => { s.repo = "someone-else/" + s.name; })), /bad repo/);
  assert.throws(() => parseManifest(oneSkillManifest((s) => { s.files[0].sha256 = "0".repeat(64); })), /bundle_sha256/);
  assert.throws(() => parseManifest("not json"), CatalogError);
});

test("safe skill paths", () => {
  assert.ok(isSafeSkillPath("a-b", "skills/a-b/SKILL.md"));
  assert.ok(isSafeSkillPath("a-b", "skills/a-b/references/x.md"));
  assert.ok(!isSafeSkillPath("a-b", "skills/a-b/../c/SKILL.md"));
  assert.ok(!isSafeSkillPath("a-b", "skills/other/SKILL.md"));
  assert.ok(!isSafeSkillPath("a-b", "skills/a-b/.hidden"));
});
