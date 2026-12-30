import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CatalogError, defaultCatalogDir, loadCatalog, parseLearnings, parseManifest, sha256Hex, isSafeSkillPath } from "../dist/catalog.js";
import { rank } from "../dist/search.js";
import { tempDir } from "./helpers.mjs";

test("bundled catalogue parses, matches its pin and lists the crew", () => {
  const c = loadCatalog();
  assert.match(c.pin.tag, /^catalog-v\d+$/);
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

test("bundled learnings are checked against the pin and reach only their own crew member", () => {
  const dir = tempDir("cat");
  cpSync(defaultCatalogDir(), dir, { recursive: true });
  const body = JSON.stringify({ schema: 1, learnings: [{ name: "frontier-mode", text: "tip" }] });
  writeFileSync(join(dir, "learnings.json"), body);
  assert.throws(() => loadCatalog(dir), /learnings do not match/);
  const pin = JSON.parse(readFileSync(join(dir, "pin.json"), "utf8"));
  writeFileSync(join(dir, "pin.json"), JSON.stringify({ ...pin, learnings_sha256: sha256Hex(body) }));
  const c = loadCatalog(dir);
  assert.deepEqual(c.skills.filter((s) => s.learnings).map((s) => [s.name, s.learnings]), [["frontier-mode", "tip"]]);
  assert.throws(() => parseLearnings('{"schema":1,"learnings":[{"name":"../x","text":"t"}]}'), CatalogError);
});

test("skill_description is optional: read when it is text, ignored when it is not", () => {
  const dir = tempDir("cat");
  cpSync(defaultCatalogDir(), dir, { recursive: true });
  const p = join(dir, "crew.json");
  const crew = JSON.parse(readFileSync(p, "utf8"));
  for (const s of crew.skills) delete s.skill_description;
  crew.skills[0].skill_description = "Use when a zeppelin needs mooring.";
  crew.skills[1].skill_description = 7;
  writeFileSync(p, JSON.stringify(crew));
  const c = loadCatalog(dir);
  assert.deepEqual(c.skills.filter((s) => s.skill_description).map((s) => s.name), [crew.skills[0].name]);
  assert.equal(rank(c.skills, "moor a zeppelin")[0].skill.name, crew.skills[0].name);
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
