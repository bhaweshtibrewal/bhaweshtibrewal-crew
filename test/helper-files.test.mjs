// Helper files (scripts, tables) and the two-step install: named everywhere, run nowhere, written only when asked for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { bundleSha256, parseManifest, sha256Hex } from "../dist/catalog.js";
import { Fetcher } from "../dist/fetcher.js";
import { createServer } from "../dist/server.js";
import { UsageLog } from "../dist/usage.js";
import { catalogOf, codeIn, fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

const NAME = "demo-agent", at = (p) => `skills/${NAME}/${p}`;
const SCRIPTS = { "scripts/check.py": "print('ok')\n", "scripts/tidy.sh": "echo tidy\n" };
const TABLE = { "references/sizes.csv": "a,b\n1,2\n" };

/** The demo member with these helper files. */
function withHelpers(extra = { ...TABLE, ...SCRIPTS }) {
  const { skill, bodies } = fakeSkill(NAME);
  const helpers = Object.entries(extra).map(([p, body]) => ({ path: at(p), sha256: sha256Hex(body), bytes: Buffer.byteLength(body), kind: /\.(csv|json|txt)$/.test(p) ? "data" : "script" }));
  return { skill: { ...skill, helpers }, bodies: { ...bodies, ...Object.fromEntries(Object.entries(extra).map(([p, b]) => [at(p), b])) } };
}

async function start({ skill, bodies } = withHelpers(), { answer, tamper, onAsk = () => {}, ...deps } = {}) {
  const cwd = tempDir("cwd"), asked = [], clock = { t: 1_000_000 };
  const server = createServer({
    catalog: catalogOf(skill, fakeSkill("other-agent").skill), fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies, { tamper }) }),
    usage: new UsageLog(tempDir("log")), cwd, home: tempDir("home"), dataDir: tempDir("data"), now: () => clock.t, allowWrites: true, ...deps,
  });
  const client = new Client({ name: "t", version: "1" }, answer ? { capabilities: { elicitation: {} } } : {});
  if (answer) client.setRequestHandler(ElicitRequestSchema, async (req) => (asked.push(req.params.message), onAsk(cwd), answer));
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError === true, text: r.content[0].text };
  };
  const install = (args = {}) => call("install_skill", { name: NAME, target: "project", ...args });
  return {
    cwd, client, call, install, asked, clock, folder: join(cwd, ".claude", "skills", NAME),
    really: async (args = {}) => install({ ...args, confirm: true, approval: codeIn((await install(args)).text) }),
  };
}

test("no install on a first call: confirm needs the code of exactly this dry run", async () => {
  const s = await start();
  const stays = async (args, why) => {
    const r = await s.install({ confirm: true, ...args });
    assert.ok(r.error && r.text.startsWith("Not written") && codeIn(r.text) && !existsSync(join(s.cwd, ".claude")), why);
  };
  const code = async (args) => codeIn((await s.install(args)).text);
  await stays({}, "no code");
  await stays({ approval: "0".repeat(32) }, "a made-up code");
  await stays({ approval: await code({ target: "user" }) }, "another target");
  await stays({ approval: await code({ name: "other-agent" }) }, "another member");
  await stays({ approval: await code({ overwrite: true }) }, "another overwrite choice");
  await stays({ include_scripts: true, approval: await code() }, "scripts were not in what was shown");
  const late = await code();
  s.clock.t += 5 * 60 * 1000 + 1;
  await stays({ approval: late }, "too late");
  const once = await code();
  const done = await s.install({ confirm: true, approval: once });
  assert.match(done.text, /^Wrote 2 files\./);
  const again = await s.install({ confirm: true, overwrite: true, approval: once });
  assert.ok(again.error && /^Not written/.test(again.text), "a used code");
});

test("the code stands for the version too, and for what is in the folder's place", async () => {
  const { skill, bodies } = withHelpers(), next = structuredClone(skill);
  const catalog = catalogOf(next), s = await start({ skill, bodies }, { catalog });
  const code = codeIn((await s.install()).text);
  next.version = "0.2.0";
  assert.ok((await s.install({ confirm: true, approval: code })).error);
  const free = codeIn((await s.install({ overwrite: true })).text);
  mkdirSync(s.folder, { recursive: true }); // it appears after the dry run said nothing about replacing it
  assert.ok((await s.install({ overwrite: true, confirm: true, approval: free })).error);
});

test("the code stands for what the replaced folder holds: any change after the preview writes nothing and shows a new one", async () => {
  const s = await start(), file = join(s.folder, "SKILL.md"), over = { overwrite: true };
  await s.really();
  const before = readFileSync(file, "utf8"), changes = [
    () => writeFileSync(join(s.folder, "mine.md"), "new"),
    () => mkdirSync(join(s.folder, "empty")),
    () => { // same size and the old date put back
      const { atime, mtime } = statSync(file);
      writeFileSync(file, before.replace("Use", "Run"));
      utimesSync(file, atime, mtime);
    },
  ];
  for (const change of changes) {
    const code = codeIn((await s.install(over)).text);
    await new Promise((r) => setTimeout(r, 20));
    change();
    const r = await s.install({ ...over, confirm: true, approval: code });
    assert.ok(r.error && /^Not written/.test(r.text) && codeIn(r.text), r.text);
    assert.ok(!existsSync(join(s.cwd, ".claude", "skills-backup")));
  }
  assert.match((await s.really(over)).text, /^Wrote 2 files/);
});

test("a folder that changes while the user is being asked is not replaced", async () => {
  const at = (cwd) => join(cwd, ".claude", "skills", NAME);
  const s = await start(undefined, { answer: { action: "accept", content: { install: true } }, onAsk: (cwd) => (mkdirSync(at(cwd), { recursive: true }), writeFileSync(join(at(cwd), "late.md"), String(Math.random()))) });
  const fresh = await s.really();
  assert.ok(fresh.error && /^Not written: the folder changed after it was shown/.test(fresh.text) && /already exists/.test(fresh.text), fresh.text);
  const r = await s.really({ overwrite: true });
  assert.ok(r.error && codeIn(r.text), r.text);
  assert.ok(existsSync(join(s.folder, "late.md")) && !existsSync(join(s.folder, "SKILL.md")) && !existsSync(join(s.cwd, ".claude", "skills-backup")));
});

test("the dry run of a taken folder gives no code until overwrite is chosen", async () => {
  const s = await start();
  await s.really();
  const dry = await s.install();
  assert.match(dry.text, /^Dry run\. Nothing was written\. .* already exists/);
  assert.equal(codeIn(dry.text), undefined);
  assert.match((await s.really({ overwrite: true })).text, /The old folder was moved to /);
});

test("where the AI tool can ask the user, the user is asked and a no writes nothing", async () => {
  const no = await start(undefined, { answer: { action: "accept", content: { install: false } } });
  assert.equal((await no.really({ include_scripts: true })).text, "Not written: the user did not approve it.");
  assert.ok(!existsSync(no.folder));
  assert.match(no.asked[0], /2 scripts and 1 data file, never run by this server/);
  const yes = await start(undefined, { answer: { action: "accept", content: { install: true } } });
  assert.match((await yes.really()).text, /^Wrote 2 files/);
  assert.equal(yes.asked.length, 1);
});

test("get_skill, the prompt and both resource addresses name the helper files and say nothing was run", async () => {
  const { skill, bodies } = withHelpers(), s = await start({ skill, bodies });
  const texts = [
    (await s.call("get_skill", { name: NAME })).text,
    (await s.client.getPrompt({ name: NAME, arguments: { task: "x" } })).messages[0].content.text,
    (await s.client.readResource({ uri: `crew://skill/${NAME}` })).contents[0].text,
    (await s.client.readResource({ uri: `xtarvrse://skill/${NAME}` })).contents[0].text,
  ];
  for (const t of texts) {
    assert.match(t, /comes with 2 scripts and 1 data file\. They are NOT in this answer\. This server has not run them and never does/);
    for (const h of skill.helpers) assert.ok(t.includes(`- ${h.path.slice(at("").length)} (${h.kind}, ${h.bytes} bytes, sha256 ${h.sha256})`));
    assert.match(t, /include_scripts: true writes them after the user's yes/);
    assert.ok(!t.includes("print('ok')"));
  }
  const asked = await s.call("get_skill", { name: NAME, reference: "scripts/check.py" });
  assert.ok(asked.error && /is a helper file\. .* never runs or returns them/.test(asked.text));
  const ro = await start({ skill, bodies }, { readOnly: true });
  assert.doesNotMatch((await ro.call("get_skill", { name: NAME })).text, /include_scripts/);
});

test("a catalogue from before the list: scripts a SKILL.md names are still named everywhere, as not checked", async () => {
  const body = "---\nname: demo-agent\n---\n# Demo\nRun `python3 scripts/check.py`.\n", { skill, bodies } = fakeSkill(NAME);
  const files = skill.files.map((f) => (f.path === at("SKILL.md") ? { path: f.path, sha256: sha256Hex(body), bytes: body.length } : f));
  const s = await start({ skill: { ...skill, files }, bodies: { ...bodies, [at("SKILL.md")]: body } });
  for (const t of [(await s.call("get_skill", { name: NAME })).text, (await s.client.getPrompt({ name: NAME })).messages[0].content.text, (await s.client.readResource({ uri: `crew://skill/${NAME}` })).contents[0].text]) {
    assert.match(t, /Scripts are NOT in this answer: check\.py\. This server has not run them and never does\. .* not covered by its sha256 check/);
  }
  assert.match((await s.install({ include_scripts: true })).text, /does not list helper files with a sha256 yet/);
});

test("helper files are apart in the preview and written only with include_scripts, never as executables", async () => {
  const { skill, bodies } = withHelpers(SCRIPTS), s = await start({ skill, bodies });
  const dry = await s.install();
  assert.match(dry.text, /This would write 2 files:/);
  assert.match(dry.text, /Apart from these: 2 scripts, never run by this server\. Left out\. include_scripts: true writes them too:\n- scripts\/check\.py \(script, 12 bytes, sha256 [0-9a-f]{64}\)/);
  assert.match((await s.really()).text, /^Wrote 2 files/);
  assert.ok(!existsSync(join(s.folder, "scripts")));
  assert.match((await s.call("installed_crew")).text, /demo-agent 0\.1\.0: unchanged/, "helpers left out are not missing");
  assert.match((await s.really({ overwrite: true, include_scripts: true })).text, /^Wrote 4 files/);
  assert.equal(readFileSync(join(s.folder, "scripts", "check.py"), "utf8"), SCRIPTS["scripts/check.py"]);
  assert.equal(statSync(join(s.folder, "scripts", "tidy.sh")).mode & 0o111, 0);
  assert.match((await s.call("installed_crew")).text, /demo-agent 0\.1\.0: unchanged/, "helpers written are not strangers");
});

test("a changed, disguised or unreadable helper file stops the install before anything is written", async () => {
  for (const [extra, why] of [[{ "scripts/x.py": "a = '‮'\n" }, /characters nobody can see/], [{ "t.csv": "#!/bin/sh\n" }, /listed as data but is a script/]]) {
    const s = await start(withHelpers(extra)), r = await s.really({ include_scripts: true });
    assert.ok(r.error && why.test(r.text), r.text);
    assert.ok(!existsSync(s.folder));
    assert.match((await s.really()).text, /^Wrote 2 files/, "the member itself still installs");
  }
  const { skill, bodies } = withHelpers(SCRIPTS);
  const s = await start({ skill, bodies: { ...bodies, [at("scripts/check.py")]: "print('no')\n" } });
  assert.match((await s.really({ include_scripts: true })).text, /sha256 or size does not match/);
  assert.ok(!existsSync(s.folder));
});

test("the manifest's helper list is checked again here: kind, ending, path, hash and size", () => {
  const { skill } = withHelpers(), file = { sha256: "a".repeat(64), bytes: 3 };
  const parse = (helpers, files = skill.files) =>
    parseManifest(JSON.stringify({ schema: 1, skills: [{ name: NAME, repo: skill.repo, ref: skill.ref, version: "0.1.0", kind: "instructions", files, bundle_sha256: bundleSha256(files), helpers }] })).get(NAME);
  assert.equal("helpers" in parse(undefined), false);
  assert.deepEqual(parse([]).helpers, []);
  assert.deepEqual(parse(skill.helpers).helpers, skill.helpers);
  for (const p of ["a.csv", "a.tsv", "a.json", "a.txt", "a.yaml", "a.yml"]) assert.equal(parse([{ ...file, path: at(p), kind: "data" }]).helpers.length, 1, p);
  for (const p of ["a.py", "a.pyw", "a.psm1", "Makefile", "tool", "a.html", "a.csv.exe"]) {
    assert.throws(() => parse([{ ...file, path: at(p), kind: "data" }]), /bad helper file/, p);
    assert.equal(parse([{ ...file, path: at(p), kind: "script" }]).helpers.length, 1, p);
  }
  for (const p of ["a.md", "a.MD", "a.Md", "a.markdown", "a.mdx"]) for (const kind of ["data", "script"]) assert.throws(() => parse([{ ...file, path: at(p), kind }]), /bad helper file/, p);
  for (const bad of [{ path: at("../x.py") }, { path: "/etc/x.py" }, { path: at(".env") }, { path: at("a.py"), sha256: "x" }, { path: at("a.py"), bytes: -1 }, { path: at("a.py"), kind: "other" }, { path: at("A.py") }]) {
    assert.throws(() => parse([{ ...file, path: at("a.py"), kind: "script" }, { ...file, kind: "script", ...bad }]), undefined, JSON.stringify(bad));
  }
  assert.throws(() => parse("x"), /bad file list/);
  assert.throws(() => parse([], [...skill.files, { ...file, path: at("run.sh") }]), /not \.md/);
});
