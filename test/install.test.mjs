import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Fetcher } from "../dist/fetcher.js";
import { InstallRefused, installSkill } from "../dist/install.js";
import { fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

test("dry run is the default and writes nothing", async () => {
  const { skill, bodies } = fakeSkill();
  const cwd = tempDir("cwd");
  const calls = [];
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies, { calls }) });
  const r = await installSkill({ skill, target: "project", cwd }, f);
  assert.equal(r.dryRun, true);
  assert.equal(r.written, false);
  assert.deepEqual(r.files.map((x) => x.path).sort(), ["SKILL.md", "references/checklist.md"]);
  assert.ok(!existsSync(join(cwd, ".claude")));
  assert.equal(calls.length, 0);
});

test("confirm: true writes the verified files into the chosen target", async () => {
  const { skill, bodies } = fakeSkill();
  const cwd = tempDir("cwd");
  const home = tempDir("home");
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  const r = await installSkill({ skill, target: "project", confirm: true, cwd, home }, f);
  assert.equal(r.written, true);
  assert.equal(readFileSync(join(cwd, ".claude", "skills", skill.name, "SKILL.md"), "utf8"), bodies[`skills/${skill.name}/SKILL.md`]);
  assert.ok(existsSync(join(cwd, ".claude", "skills", skill.name, "references", "checklist.md")));
  const u = await installSkill({ skill, target: "user", confirm: true, cwd, home }, f);
  assert.equal(u.folder, join(realpathSync(home), ".claude", "skills", skill.name));
  assert.ok(existsSync(join(home, ".claude", "skills", skill.name, "SKILL.md")));
});

test("an existing folder needs confirm and overwrite, and is moved to a backup first", async () => {
  const { skill, bodies } = fakeSkill();
  const cwd = tempDir("cwd");
  const old = join(cwd, ".claude", "skills", skill.name);
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "SKILL.md"), "old copy");
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  await assert.rejects(installSkill({ skill, target: "project", confirm: true, cwd }, f), InstallRefused);
  const dry = await installSkill({ skill, target: "project", overwrite: true, cwd }, f);
  assert.equal(dry.written, false);
  assert.equal(readFileSync(join(old, "SKILL.md"), "utf8"), "old copy");
  const r = await installSkill({ skill, target: "project", confirm: true, overwrite: true, cwd, now: new Date(Date.UTC(2026, 11, 30, 11, 5, 9)) }, f);
  assert.equal(r.written, true);
  assert.match(r.backup, /skills-backup[\\/]demo-agent\.bak-20261230T110509Z$/);
  assert.equal(readdirSync(join(cwd, ".claude", "skills")).filter((n) => n.includes(".bak-")).length, 0);
  assert.equal(readFileSync(join(r.backup, "SKILL.md"), "utf8"), "old copy");
  assert.equal(readFileSync(join(old, "SKILL.md"), "utf8"), bodies[`skills/${skill.name}/SKILL.md`]);
  const again = await installSkill({ skill, target: "project", confirm: true, overwrite: true, cwd, now: new Date(Date.UTC(2026, 11, 30, 11, 5, 9)) }, f);
  assert.match(again.backup, /bak-20261230T110509Z-2$/);
  assert.equal(readdirSync(join(cwd, ".claude", "skills")).filter((n) => n.endsWith(".tmp")).length, 0);
});

test("a symlinked folder on the way to the target is refused, dry run included", async () => {
  const { skill, bodies } = fakeSkill();
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  for (const linkAt of [[".claude"], [".claude", "skills"], [".claude", "skills", skill.name], [".claude", "skills", skill.name, "references"]]) {
    const cwd = tempDir("cwd");
    const outside = tempDir("outside");
    mkdirSync(join(cwd, ...linkAt.slice(0, -1)), { recursive: true });
    symlinkSync(outside, join(cwd, ...linkAt), "dir");
    await assert.rejects(installSkill({ skill, target: "project", cwd }, f), (e) => e instanceof InstallRefused && /symlink/.test(e.message), linkAt.join("/"));
    await assert.rejects(installSkill({ skill, target: "project", confirm: true, overwrite: true, cwd }, f), InstallRefused);
    assert.deepEqual(readdirSync(outside), [], `nothing written through ${linkAt.join("/")}`);
  }
});

test("a symlink planted at a final file is refused and its target is untouched", async () => {
  const { skill, bodies } = fakeSkill();
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  const cwd = tempDir("cwd");
  const victim = join(tempDir("outside"), "victim.txt");
  writeFileSync(victim, "keep me");
  const folder = join(cwd, ".claude", "skills", skill.name);
  mkdirSync(folder, { recursive: true });
  symlinkSync(victim, join(folder, "SKILL.md"));
  await assert.rejects(installSkill({ skill, target: "project", confirm: true, overwrite: true, cwd }, f), (e) => e instanceof InstallRefused && /symlink/.test(e.message));
  assert.equal(readFileSync(victim, "utf8"), "keep me");
  assert.ok(lstatSync(join(folder, "SKILL.md")).isSymbolicLink());
});

test("the dry run shows the real target path", async () => {
  const { skill, bodies } = fakeSkill();
  const cwd = tempDir("cwd");
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  const r = await installSkill({ skill, target: "project", cwd }, f);
  assert.equal(r.folder, join(realpathSync(cwd), ".claude", "skills", skill.name));
});

test("a tampered file stops the install before any write", async () => {
  const { skill, bodies } = fakeSkill();
  const cwd = tempDir("cwd");
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies, { tamper: true }) });
  await assert.rejects(installSkill({ skill, target: "project", confirm: true, cwd }, f));
  assert.ok(!existsSync(join(cwd, ".claude", "skills", skill.name)));
});

test("a skill with hooks is never written", async () => {
  const { skill, bodies } = fakeSkill("hooked-mode", "plugin-with-hooks");
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  await assert.rejects(installSkill({ skill, target: "project", confirm: true, cwd: tempDir("cwd") }, f), InstallRefused);
});

test("a skill with hooks hands back the two exact plugin lines", async () => {
  const { skill, bodies } = fakeSkill("hooked-mode", "plugin-with-hooks");
  const f = new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) });
  const err = await installSkill({ skill, target: "user", confirm: false, cwd: tempDir("cwd") }, f).catch((e) => e);
  assert.ok(err instanceof InstallRefused);
  const [owner, repo] = skill.repo.split("/");
  assert.ok(err.message.includes(`\n/plugin marketplace add ${owner}/${repo}\n`), err.message);
  assert.ok(err.message.includes(`\n/plugin install hooked-mode@${repo}\n`), err.message);
});
