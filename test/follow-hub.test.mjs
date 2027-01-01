import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HUB, bundleSha256, loadCatalog, sha256Hex } from "../dist/catalog.js";
import { bundleLearnings, crewFrom, hubChecksVerdict, network, openHub, plan } from "../scripts/follow-hub.mjs";
import { cleanSuggestion } from "../dist/suggest.js";
import { tempDir } from "./helpers.mjs";

const REPO = new URL("..", import.meta.url).pathname;
const VERSION = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version;
const NEXT = VERSION.replace(/\d+$/, (n) => Number(n) + 1);
const blobs = new Map(); // repo/ref/path -> bytes: what the agent repos would answer

function member(name, version = "0.1.0", body = "do the job") {
  const text = Buffer.from(`# ${name} ${version}\n${body}\n`), path = `skills/${name}/SKILL.md`, ref = sha256Hex(name + version).slice(0, 40);
  const files = [{ path, sha256: sha256Hex(text), bytes: text.length }];
  blobs.set(`bhaweshtibrewal/${name}/${ref}/${path}`, text);
  return {
    row: { name, repo: `bhaweshtibrewal/${name}`, version, ref, kind: "instructions", bundle_sha256: bundleSha256(files), files },
    card: { name, title: name.replace(/-agent$/, "").toUpperCase() + " Agent", repo: `bhaweshtibrewal/${name}`, description: "d", area: "design", status: "live", version, keywords: ["k"], tagline: "t", type: "crew", skill_description: "Use when", topics: ["not bundled"] },
  };
}
const docs = (members) => ({
  manifest: JSON.stringify({ schema: 1, hub: HUB, skills: members.map((m) => m.row) }, null, 2) + "\n",
  skills: JSON.stringify({ hub: HUB, skills: members.map((m) => m.card) }, null, 2) + "\n",
});

/** A hub repo and a package that bundles its catalog-v5, both throwaway. */
function world(t, members = [member("alpha-agent"), member("beta-agent")]) {
  const base = tempDir("hub"), hub = join(base, "hub"), pkg = join(base, "pkg");
  const git = (...a) => execFileSync("git", ["-C", hub, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).trim();
  const release = (tag, now, over = {}) => {
    const d = { ...docs(now), ...over };
    writeFileSync(join(hub, "catalog/manifest.json"), d.manifest);
    writeFileSync(join(hub, "catalog/skills.json"), d.skills);
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", tag);
    git("tag", tag);
    return git("rev-parse", "HEAD");
  };
  const learn = (name, text) => {
    writeFileSync(join(hub, `learnings/${name}.md`), text);
    git("add", "-A");
    git("commit", "-q", "-m", "learned");
  };
  for (const d of ["catalog", "learnings"]) mkdirSync(join(hub, d), { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", hub]);
  writeFileSync(join(hub, "learnings/README.md"), "about\n");
  const commit = release("catalog-v5", members), d = docs(members);
  mkdirSync(join(pkg, "catalog"), { recursive: true });
  mkdirSync(join(pkg, "src"));
  for (const f of ["package.json", "package-lock.json", "server.json", "README.md", "CHANGELOG.md", "src/server.ts"]) cpSync(join(REPO, f), join(pkg, f));
  const learnings = bundleLearnings([]), crew = { hub: HUB, skills: members.map(({ card: { status, version, topics, ...keep } }) => keep) };
  writeFileSync(join(pkg, "catalog/manifest.json"), d.manifest);
  writeFileSync(join(pkg, "catalog/crew.json"), JSON.stringify(crew, null, 2) + "\n");
  writeFileSync(join(pkg, "catalog/learnings.json"), learnings);
  writeFileSync(join(pkg, "catalog/pin.json"), JSON.stringify({ hub: HUB, tag: "catalog-v5", commit, manifest_sha256: sha256Hex(d.manifest), skills_json_sha256: sha256Hex(d.skills), learnings_sha256: sha256Hex(learnings) }, null, 2) + "\n");
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const look = async (net = {}) => {
    const h = openHub(hub);
    try {
      return await plan(pkg, h, { file: async (repo, ref, path) => blobs.get(`${repo}/${ref}/${path}`) ?? null, checks: async () => "green", ...net });
    } finally {
      h.close();
    }
  };
  const write = (p) => p.files.forEach((text, f) => writeFileSync(join(pkg, f), text));
  return { hub, pkg, git, release, learn, look, write, members };
}

test("nothing new: no file changes", async (t) => {
  const p = await world(t).look();
  assert.equal(p.state, "nothing");
  assert.equal(p.files.size, 0);
});

test("a new tag with the same agents makes no new version", async (t) => {
  const w = world(t), crew = [...w.members, member("gamma-agent")];
  w.release("catalog-v6", crew);
  w.write(await w.look());
  w.release("catalog-v7", crew);
  const p = await w.look();
  assert.deepEqual([p.state, p.tag, p.files.size], ["nothing", "catalog-v7", 0]);
});

test("a new member: catalogue, pin, size and version move together, and a second look finds nothing", async (t) => {
  const w = world(t), commit = w.release("catalog-v6", [...w.members, member("gamma-agent")]);
  w.release("catalog-v6-draft", w.members); // not a catalog-vN tag: ignored
  const p = await w.look();
  assert.deepEqual([p.state, p.version, p.size, p.tag], ["changed", NEXT, 3, "catalog-v6"]);
  w.write(p);
  const c = loadCatalog(join(w.pkg, "catalog")), read = (f) => readFileSync(join(w.pkg, f), "utf8");
  assert.equal(c.pin.commit, commit);
  assert.deepEqual(c.skills.map((s) => s.name), ["alpha-agent", "beta-agent", "gamma-agent"]);
  assert.equal(c.byName.get("gamma-agent").skill_description, "Use when");
  assert.ok(!read("catalog/crew.json").includes("not bundled"));
  assert.match(read("README.md"), /AI Crew MCP: 3 free AI agents/);
  assert.match(read("README.md"), /at tag `catalog-v6`/);
  assert.ok(read("README.md").includes(`npx -y bhaweshtibrewal-crew@${NEXT} --read-only --pack founder\n`));
  assert.match(read("package.json"), /AI Crew: 3 AI agents/);
  assert.match(read("server.json"), /"3 AI agents: list/);
  assert.match(read("src/server.ts"), new RegExp(`VERSION = "${NEXT}"`));
  assert.equal(JSON.parse(read("package-lock.json")).packages[""].version, NEXT);
  assert.ok(read("CHANGELOG.md").startsWith(`# Changelog\n\n## ${NEXT}\n\n- New crew catalogue (\`catalog-v6\`): 3 agents.\n- New members: GAMMA Agent.\n\n## ${VERSION}\n`));
  assert.equal((await w.look()).state, "nothing");
});

test("a removed member leaves the bundle and the changelog says so", async (t) => {
  const w = world(t);
  w.release("catalog-v6", [w.members[0]]);
  const p = await w.look();
  assert.equal(p.size, 1);
  assert.match(p.files.get("CHANGELOG.md"), /No longer in the crew: BETA Agent\./);
});

test("an updated member is fetched and must be the file the manifest names", async (t) => {
  const w = world(t), beta = member("beta-agent", "0.2.0");
  w.release("catalog-v6", [w.members[0], beta]);
  const asked = [];
  const p = await w.look({ file: async (repo, ref, path) => (asked.push(repo), blobs.get(`${repo}/${ref}/${path}`)) });
  assert.deepEqual(asked, ["bhaweshtibrewal/beta-agent"]);
  assert.match(p.files.get("CHANGELOG.md"), /Updated members \(1\): BETA Agent\./);
  await assert.rejects(w.look({ file: async () => Buffer.from("# something else\n") }), /beta-agent: .*sha256 or size differs/);
  await assert.rejects(w.look({ file: async () => null }), /not in its repo/);
});

test("helper files: a first empty list is no news, a real one is checked file by file and told as what it is", async (t) => {
  const w = world(t), body = Buffer.from("print(1)\n"), path = "skills/beta-agent/scripts/x.py", { row } = w.members[1];
  const release = (tag, helpers) => w.release(tag, [{ ...w.members[0], row: { ...w.members[0].row, helpers: [] } }, { ...w.members[1], row: { ...row, helpers } }]);
  release("catalog-v6", []);
  assert.doesNotMatch((await w.look()).files.get("CHANGELOG.md").split("## ")[1], /Same version|Helper|Updated/);
  release("catalog-v7", [{ path, sha256: sha256Hex(body), bytes: body.length, kind: "script" }]);
  await assert.rejects(w.look(), /beta-agent: .*x\.py is not in its repo/);
  blobs.set(`${row.repo}/${row.ref}/${path}`, body);
  const p = await w.look();
  assert.match(p.files.get("CHANGELOG.md"), /- Helper scripts and tables are now listed with their sha256 for 1 member\.\n/);
  w.write(p);
  assert.equal(loadCatalog(join(w.pkg, "catalog")).byName.get("beta-agent").helpers[0].kind, "script");
  release("catalog-v8", [{ path, sha256: sha256Hex(body), bytes: body.length, kind: "data" }]);
  await assert.rejects(w.look(), /manifest was refused: bad helper file/);
});

test("a tampered manifest is refused", async (t) => {
  const w = world(t), bad = docs(w.members);
  w.release("catalog-v6", w.members, { manifest: bad.manifest.replace(/"sha256": "../, '"sha256": "00') });
  await assert.rejects(w.look(), /manifest was refused: bundle_sha256/);
});

test("skills.json has to agree with the manifest and carry plain text only", async (t) => {
  for (const [change, why] of [
    [(s) => (s[0].version = "9.9.9"), /disagree/],
    [(s) => s.pop(), /same members/],
    [(s) => (s[0].title = "Hi‮dden"), /invisible/],
    [(s) => delete s[0].tagline, /tagline is missing/],
  ]) {
    const w = world(t), doc = JSON.parse(docs(w.members).skills);
    change(doc.skills);
    w.release("catalog-v6", w.members, { skills: JSON.stringify(doc) });
    await assert.rejects(w.look(), why);
  }
});

test("hidden characters: learnings and crew text use the same list as suggestions", async (t) => {
  for (const c of ["\u{E0100}", "\u3164", "\u034F", "\uFFA0", "\u200B", "\uFE0F", "\u{E0041}", "\uE000", "\u0007", "\u0085"]) {
    const what = c.codePointAt(0).toString(16);
    assert.equal(cleanSuggestion(`a${c}b`), "ab", what);
    assert.throws(() => bundleLearnings([["alpha-agent", Buffer.from(`Ask${c} first.\n`)]]), /invisible/, what);
    for (const [k, v] of [["title", `Hi${c}dden`], ["skill_description", `Use when${c}`], ["keywords", ["k", `a${c}b`]]]) {
      const m = member("alpha-agent");
      m.card[k] = v;
      assert.throws(() => crewFrom(Buffer.from(docs([m]).skills), new Map([["alpha-agent", m.row]])), /invisible/, `${k} ${what}`);
    }
  }
  assert.match(bundleLearnings([["alpha-agent", Buffer.from("Ask first.\r\n\tहिन्दी, café ✓\n")]]), /हिन्दी/);
  const w = world(t);
  w.learn("alpha-agent", "Ask\u3164 first\n");
  await assert.rejects(w.look(), /invisible/);
});

test("a moved tag, a tag outside main and an older hub are refused", async (t) => {
  const moved = world(t);
  moved.git("commit", "-q", "--allow-empty", "-m", "x");
  moved.git("tag", "-f", "catalog-v5");
  await assert.rejects(moved.look(), /moved to another commit/);
  const aside = world(t);
  aside.git("checkout", "-q", "-b", "side");
  aside.release("catalog-v6", aside.members);
  await assert.rejects(aside.look(), /not on the hub's main/);
  const older = world(t);
  older.git("tag", "catalog-v4", "catalog-v5");
  older.git("tag", "-d", "catalog-v5");
  await assert.rejects(older.look(), /older than the bundled/);
});

test("the hub's own checks decide: red stops, not finished waits", async (t) => {
  const w = world(t);
  w.release("catalog-v6", [w.members[0]]);
  await assert.rejects(w.look({ checks: async () => "red" }), /checks failed on catalog-v6/);
  const p = await w.look({ checks: async () => "waiting" });
  assert.deepEqual([p.state, p.files.size], ["waiting", 0]);
});

test("learnings only: the catalogue stays, learnings, pin and version move", async (t) => {
  const w = world(t);
  w.learn("alpha-agent", "Ask first. हिन्दी \"ok\"\n");
  w.learn("nobody-agent", "not in the crew yet\n");
  const held = await w.look({ checks: async () => "waiting" });
  assert.deepEqual([held.state, held.notes.length], ["nothing", 2]);
  const p = await w.look();
  assert.deepEqual([p.state, p.version], ["changed", NEXT]);
  assert.ok(!p.files.has("catalog/manifest.json") && !p.files.has("catalog/crew.json"));
  w.write(p);
  const c = loadCatalog(join(w.pkg, "catalog"));
  assert.match(c.byName.get("alpha-agent").learnings, /^Ask first/);
  assert.equal(c.pin.tag, "catalog-v5");
  assert.equal(c.pin.learnings_commit, w.git("rev-parse", "HEAD"));
  assert.match(p.files.get("CHANGELOG.md"), new RegExp(`## ${NEXT}\\n\\n- Crew learnings updated for: ALPHA Agent\\.\\n`));
  assert.equal((await w.look()).state, "nothing");
  w.learn("alpha-agent", "zero​width\n");
  await assert.rejects(w.look(), /invisible/);
});

const job = (id, name, conclusion = "success", status = "completed") => ({ id, name, conclusion, status });
const passing = [job(2, "lint"), job(3, "validate")];
const attempt = (...jobs) => ({ status: "completed", conclusion: "success", jobs });

test("duplicate job names cannot hide failures or unfinished jobs", () => {
  for (const check_suite of [undefined, { id: 7 }]) {
    for (const conclusion of ["failure", "cancelled"]) {
      const jobs = [job(1, "lint", conclusion), ...passing].map((j) => ({ ...j, check_suite }));
      assert.equal(hubChecksVerdict([attempt(...jobs)]), "red");
    }
  }
  const queued = job(4, "lint", null, "queued");
  assert.equal(hubChecksVerdict([attempt(...passing, queued)]), "waiting");
  assert.equal(hubChecksVerdict([attempt(queued, job(1, "lint", "failure"))]), "red");
  assert.equal(hubChecksVerdict(undefined), "waiting");
});

test("invalid job IDs fail closed even before a later failure", () => {
  for (const id of ["x", NaN, Infinity, undefined]) {
    const jobs = [job(id, "lint"), passing[1]];
    assert.equal(hubChecksVerdict([attempt(...jobs)]), "waiting");
    assert.equal(hubChecksVerdict([attempt(...jobs, job(2, "lint", "failure"))]), "red");
  }
});

const run = { id: 7, head_sha: "abc", run_attempt: 1, status: "completed", conclusion: "success" };
function mockActions(t, respond) {
  t.mock.method(globalThis, "fetch", async (href) => {
    const url = new URL(href);
    const path = url.pathname.slice(`/repos/${HUB}/actions/`.length);
    const key = path.endsWith("/jobs") ? "jobs" : "workflow_runs";
    const { rows, total = rows.length, next } = respond(path, url.searchParams);
    url.searchParams.set("page", "2");
    return Response.json({ total_count: total, [key]: rows }, {
      headers: next ? { link: `<${url}>; rel="next"` } : {},
    });
  });
}

test("only check.yml can supply the required jobs", async (t) => {
  let runs = [], jobs = passing, hourly = passing;
  mockActions(t, (path, params) => {
    if (path === "workflows/check.yml/runs" && params.get("head_sha") === "abc") return { rows: runs };
    if (path === "runs/7/jobs") return { rows: jobs };
    return { rows: hourly };
  });
  assert.equal(await network.checks("abc"), "waiting");
  runs = [run];
  jobs = passing.map((j) => ({ ...j, conclusion: "skipped" }));
  assert.equal(await network.checks("abc"), "waiting");
  hourly = jobs;
  jobs = passing;
  assert.equal(await network.checks("abc"), "green");
});

test("a successful rerun replaces a cancelled attempt", async (t) => {
  const current = { ...run };
  mockActions(t, (path, params) => {
    if (path === "workflows/check.yml/runs") return { rows: [current] };
    if (path === "runs/7/jobs" && params.get("filter") === "latest") {
      // After "Re-run failed jobs" the latest list keeps lint from attempt 1 and the re-run validate.
      return { rows: current.run_attempt === 1 ? [passing[0], job(1, "validate", "cancelled")] : passing };
    }
    return { rows: [] };
  });
  current.conclusion = "cancelled";
  assert.equal(await network.checks("abc"), "red");
  current.run_attempt++;
  current.conclusion = "success";
  assert.equal(await network.checks("abc"), "green");
});

test("later pages of runs and jobs block green and missing pages wait", async (t) => {
  const first = [...passing, ...Array.from({ length: 98 }, (_, i) => job(i + 4, "build"))];
  let last, next = true;
  mockActions(t, (path, params) => {
    const second = params.get("page") === "2";
    if (path === "workflows/check.yml/runs") {
      return { rows: [second ? { ...run, id: 8 } : run], total: 2, next: !second };
    }
    if (path === "runs/7/jobs") return { rows: passing };
    return { rows: second ? [last] : first, total: 101, next: !second && next };
  });
  for (const conclusion of ["failure", "cancelled"]) {
    last = job(102, "lint", conclusion);
    assert.equal(await network.checks("abc"), "red");
  }
  last = job(102, "validate", null, "in_progress");
  assert.equal(await network.checks("abc"), "waiting");
  last = job(102, "validate");
  assert.equal(await network.checks("abc"), "green");
  next = false;
  assert.equal(await network.checks("abc"), "waiting");
});

test("a check.yml run that did not succeed is never green", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "startup_failure", "action_required"]) {
    assert.equal(hubChecksVerdict([{ ...attempt(...passing), conclusion }]), "red");
  }
  assert.equal(hubChecksVerdict([{ ...attempt(...passing), conclusion: null }]), "waiting");
  assert.equal(hubChecksVerdict([{ ...attempt(...passing), conclusion: "skipped" }]), "waiting");
});
