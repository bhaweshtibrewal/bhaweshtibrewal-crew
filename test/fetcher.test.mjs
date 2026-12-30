import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fetcher, IntegrityError, UnavailableError, rawUrl } from "../dist/fetcher.js";
import { OWNER } from "../dist/catalog.js";
import { fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

test("raw URL uses the pinned commit, never a branch", () => {
  const { skill } = fakeSkill();
  assert.equal(rawUrl(skill, skill.files[0]), `https://raw.githubusercontent.com/${OWNER}/demo-agent/${"a".repeat(40)}/skills/demo-agent/SKILL.md`);
});

test("a sha256 mismatch is refused and nothing is cached", async () => {
  const { skill, bodies } = fakeSkill();
  const cache = tempDir("cache");
  const f = new Fetcher({ cacheDir: cache, fetchImpl: fakeFetch(bodies, { tamper: true }) });
  await assert.rejects(f.getText(skill, `skills/${skill.name}/SKILL.md`), IntegrityError);
  assert.ok(!existsSync(join(cache, "files")) || readdirSync(join(cache, "files")).length === 0);
});

test("verified files are cached and read offline afterwards", async () => {
  const { skill, bodies } = fakeSkill();
  const cache = tempDir("cache");
  const calls = [];
  const online = new Fetcher({ cacheDir: cache, fetchImpl: fakeFetch(bodies, { calls }) });
  const first = await online.getText(skill, `skills/${skill.name}/SKILL.md`);
  assert.equal(first, bodies[`skills/${skill.name}/SKILL.md`]);
  const offline = new Fetcher({ cacheDir: cache, offline: true, fetchImpl: async () => { throw new Error("network used"); } });
  assert.equal(await offline.getText(skill, `skills/${skill.name}/SKILL.md`), first);
  assert.equal(calls.length, 1);
});

test("offline with an empty cache says so instead of fetching", async () => {
  const { skill } = fakeSkill();
  const f = new Fetcher({ cacheDir: tempDir("cache"), offline: true, fetchImpl: async () => { throw new Error("network used"); } });
  await assert.rejects(f.getText(skill, `skills/${skill.name}/SKILL.md`), UnavailableError);
});

test("a changed cache file is not trusted", async () => {
  const { skill, bodies } = fakeSkill();
  const cache = tempDir("cache");
  await new Fetcher({ cacheDir: cache, fetchImpl: fakeFetch(bodies) }).getText(skill, `skills/${skill.name}/SKILL.md`);
  writeFileSync(join(cache, "files", skill.files[0].sha256), "changed on disk");
  const offline = new Fetcher({ cacheDir: cache, offline: true });
  await assert.rejects(offline.getText(skill, `skills/${skill.name}/SKILL.md`), UnavailableError);
});

test("a path outside the manifest is refused", async () => {
  const { skill, bodies } = fakeSkill();
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  await assert.rejects(f.getText(skill, `skills/${skill.name}/scripts/run.sh`), IntegrityError);
});
