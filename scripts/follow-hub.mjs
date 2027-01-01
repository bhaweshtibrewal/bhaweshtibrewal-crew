// Follow the crew hub: does it carry a newer catalogue tag, or merged learnings, than this package bundles? If so, write the
// new catalogue, learnings, pin, version and changelog. It only changes files here: it never commits, pushes or publishes.
//
//   node scripts/follow-hub.mjs                 say what would change
//   node scripts/follow-hub.mjs --write         change the files
//   options: --hub <git url or folder>, --report <file> (what happened, as Markdown)
//
// GitHub Actions outputs: state=nothing|waiting|changed, version, tag. Exit 1 = something is wrong and nothing was written.
// Everything read from the hub is data: it is parsed, checked and written to files, never run and never put in a command.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The package's own parser is the judge of what the package will accept. Node that reads TypeScript needs no build for it.
const { HUB, INVISIBLE, parseLearnings, parseManifest, sha256Hex } = await import(process.features.typescript ? "../src/catalog.ts" : "../dist/catalog.js");

export const CREW_KEYS = ["name", "title", "repo", "area", "tagline", "description", "keywords", "type", "skill_description"];
const HUB_CHECKS = ["lint", "validate"]; // the hub's check.yml jobs: both must be green on a commit before it is used
const MAX_LEARNING_BYTES = 64 * 1024; // the hub's own limit
const DAY = 24 * 3600;
/** Hub text with a character nobody can see. A Windows line end is fine. */
const hidden = (text) => text.replaceAll("\r\n", "\n").search(INVISIBLE) >= 0;

export class Stop extends Error {}
const stop = (why) => {
  throw new Stop(why);
};
/** Hub text in a message: plain characters only, short, nobody gets mentioned. */
const plain = (s, max = 80) => String(s).replace(/[^\w .,()/&+-]/g, "?").slice(0, max);

// ---- the hub, read with git

const git = (dir, ...args) =>
  execFileSync("git", ["-C", dir, ...args], { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });

/** Clone the hub (no working tree) and hand back the few reads this script needs. */
export function openHub(url) {
  const dir = mkdtempSync(join(tmpdir(), "hub-"));
  execFileSync("git", ["clone", "--quiet", "--bare", "--filter=blob:none", "--", url, dir], { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const commit = (ref) => git(dir, "rev-parse", "--verify", `${ref}^{commit}`).toString().trim();
  const numbers = git(dir, "tag", "--list", "catalog-v*").toString().split("\n").map((t) => /^catalog-v([1-9]\d{0,5})$/.exec(t)?.[1]).filter(Boolean).map(Number);
  if (!numbers.length) stop("the hub has no catalog-vN tag");
  const number = Math.max(...numbers), tag = `catalog-v${number}`;
  return {
    number, tag, commit: commit(`refs/tags/${tag}`), main: commit("refs/heads/main"),
    isOnMain: (c) => {
      try {
        git(dir, "merge-base", "--is-ancestor", c, "refs/heads/main");
        return true;
      } catch {
        return false;
      }
    },
    age: (c) => Date.now() / 1000 - Number(git(dir, "log", "-1", "--format=%ct", c)),
    read: (c, path) => git(dir, "cat-file", "blob", `${c}:${path}`),
    /** The plain files of learnings/ at a commit: [name, bytes]. */
    learnings: (c) =>
      git(dir, "ls-tree", "-z", c, "--", "learnings/").toString().split("\0").filter(Boolean).map((row) => {
        const [meta, path] = row.split("\t"), [mode, , oid] = meta.split(" "), file = path.slice("learnings/".length);
        if (file === "README.md") return null;
        if (!/^100(644|755)$/.test(mode) || !/^[a-z0-9][a-z0-9-]{0,80}\.md$/.test(file)) stop(`learnings/${plain(file)} is not a plain <name>.md file`);
        return [file.slice(0, -3), git(dir, "cat-file", "blob", oid)];
      }).filter(Boolean),
    close: () => rmSync(dir, { recursive: true, force: true }),
  };
}

// ---- the network, replaceable in tests

async function get(url, headers = {}) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(20000) });
      if (r.ok || r.status === 404) return r;
      throw new Error(`answered ${r.status}`);
    } catch (e) {
      if (n === 3) stop(`${url} could not be read: ${plain(e.message)}`);
      await new Promise((done) => setTimeout(done, 2000 * n));
    }
  }
}

const validId = (id) => Number.isSafeInteger(id) && id > 0;

// Request numbered pages on the original endpoint so a Link cannot redirect our token.
async function actionsPages(path, key, headers) {
  const url = new URL(`https://api.github.com/repos/${HUB}/actions/${path}`);
  url.searchParams.set("per_page", "100");
  const rows = [], seen = new Set();
  let total;
  for (let page = 1; ; page++) {
    url.searchParams.set("page", String(page));
    const r = await get(url.href, headers);
    if (!r.ok) return null;
    const data = await r.json();
    total ??= data?.total_count;
    if (!Number.isSafeInteger(total) || total !== data.total_count || !Array.isArray(data[key])) return null;
    for (const row of data[key]) {
      if (seen.has(row?.id)) return null;
      seen.add(row?.id);
      rows.push(row);
    }
    if (!/rel="next"/i.test(r.headers.get("link"))) return rows.length === total ? rows : null;
    if (!data[key].length || rows.length >= total) return null;
  }
}

/** Latest jobs of each check.yml run. The run itself must succeed; duplicate names are independent jobs. */
export function hubChecksVerdict(runs) {
  if (!Array.isArray(runs) || !runs.length) return "waiting";
  let waiting = false;
  for (const run of runs) {
    if (!Array.isArray(run?.jobs)) {
      waiting = true;
      continue;
    }
    if (run.status !== "completed" || !run.conclusion || run.conclusion === "skipped") waiting = true;
    else if (run.conclusion !== "success") return "red";
    const missing = new Set(HUB_CHECKS);
    for (const job of run.jobs) {
      if (!validId(job?.id)) waiting = true;
      if (!HUB_CHECKS.includes(job?.name)) continue;
      if (job.status !== "completed" || job.conclusion === "skipped") waiting = true;
      else if (job.conclusion !== "success") return "red";
      else missing.delete(job.name);
    }
    if (missing.size) waiting = true;
  }
  return waiting ? "waiting" : "green";
}

export const network = {
  /** One agent file at its pinned commit. */
  file: async (repo, ref, path) => {
    const r = await get(`https://raw.githubusercontent.com/${repo}/${ref}/${path}`);
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  },
  /** green, red or waiting: what the hub's own checks say about a commit. */
  checks: async (commit) => {
    const token = process.env.GITHUB_TOKEN;
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    // Scope at the source: hourly auto-publish also creates jobs named lint and validate.
    const runs = await actionsPages(`workflows/check.yml/runs?head_sha=${encodeURIComponent(commit)}`, "workflow_runs", headers);
    if (!runs) return "waiting";
    const attempts = [];
    for (const run of runs) {
      if (!validId(run?.id) || !validId(run.run_attempt) || run.head_sha !== commit) {
        attempts.push(null);
        continue;
      }
      // filter=latest keeps jobs that passed in an earlier attempt after "Re-run failed jobs".
      const jobs = await actionsPages(`runs/${run.id}/jobs?filter=latest`, "jobs", headers);
      attempts.push({ status: run.status, conclusion: run.conclusion, jobs });
    }
    return hubChecksVerdict(attempts);
  },
  onNpm: async (name, version) => (await get(`https://registry.npmjs.org/${name}/${version}`)).ok,
};

// ---- the catalogue

function json(data, what) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  } catch {
    return stop(`${what} is not valid UTF-8 JSON`);
  }
}

/** crew.json from the hub's catalog/skills.json: live members only, the keys this package knows, plain text only. */
export function crewFrom(skillsJson, manifest) {
  const doc = json(skillsJson, "the hub's skills.json");
  if (doc?.hub !== HUB || !Array.isArray(doc.skills)) stop("the hub's skills.json is not this hub's crew list");
  const skills = doc.skills.filter((s) => s?.status === "live").map((s) => {
    const m = manifest.get(s.name);
    if (!m) stop(`${plain(s.name)} is live in skills.json but missing in the manifest`);
    if (s.repo !== m.repo || s.version !== m.version) stop(`${s.name}: skills.json and the manifest disagree on its repo or version`);
    const out = Object.fromEntries(CREW_KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
    for (const k of CREW_KEYS) {
      const good = k === "keywords" ? Array.isArray(s[k]) && s[k].every((w) => typeof w === "string") : typeof s[k] === "string" && s[k].trim();
      if (!good) stop(`${s.name}: ${k} is missing or not text`);
      if (hidden([s[k]].flat().join(" "))) stop(`${s.name}: ${k} has an invisible or control character`);
    }
    return out;
  });
  if (skills.length !== manifest.size || new Set(skills.map((s) => s.name)).size !== skills.length) stop("skills.json and the manifest do not list the same members");
  return { hub: doc.hub, skills };
}

/** The same JSON as the hub's `tools/sync_learnings.py --bundle`. */
export function bundleLearnings(files) {
  const rows = [...files].sort((a, b) => (a[0] + ".md" < b[0] + ".md" ? -1 : 1)).map(([name, data]) => {
    if (data.length > MAX_LEARNING_BYTES) stop(`learnings/${name}.md is over ${MAX_LEARNING_BYTES} bytes`);
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    } catch {
      stop(`learnings/${name}.md is not UTF-8`);
    }
    if (hidden(text)) stop(`learnings/${name}.md has an invisible or control character`);
    return { name, text };
  });
  return JSON.stringify({ schema: 1, learnings: rows }, null, 2) + "\n";
}

async function checkFiles(members, file) {
  const jobs = members.flatMap((m) => [...m.files, ...(m.helpers ?? [])].map((f) => [m, f]));
  const worker = async () => {
    for (let j = jobs.pop(); j; j = jobs.pop()) {
      const [m, f] = j, data = await file(m.repo, m.ref, f.path);
      if (!data) stop(`${m.name}: ${f.path} is not in its repo at the pinned commit`);
      if (data.length !== f.bytes || sha256Hex(data) !== f.sha256) stop(`${m.name}: ${f.path} is not the file the manifest names (sha256 or size differs)`);
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
}

// ---- the files that name a version, a tag or a crew size

const bump = (v) => (/^\d+\.\d+\.\d+$/.test(v) ? v.replace(/\d+$/, (n) => Number(n) + 1) : stop(`odd version ${plain(v)}`));

function swap(text, what, ...pairs) {
  for (const [re, to] of pairs) {
    if ([...text.matchAll(new RegExp(re.source, re.flags + "g"))].length !== 1) stop(`${what}: expected exactly one place that matches ${re}`);
    text = text.replace(re, (_, before) => before + to);
  }
  return text;
}

function names(list, titles) {
  return list.map((n) => (/^[A-Za-z0-9][A-Za-z0-9 &+/.,()-]{0,80}$/.test(titles.get(n) ?? "") ? titles.get(n) : n)).sort((a, b) => a.localeCompare(b, "en")).join(", ");
}

/** One changelog bullet, wrapped like the rest of the file. */
function bullet(text) {
  const lines = ["-"];
  for (const w of text.split(" ")) {
    if (lines.at(-1).length + w.length + 1 > 118) lines.push(" ");
    lines[lines.length - 1] += " " + w;
  }
  return lines.join("\n") + "\n";
}

/** What to do now: { state, version?, tag, notes, files: Map(path -> new text) }. Throws Stop when anything is wrong. */
export async function plan(root, hub, net = network) {
  const here = (f) => readFileSync(join(root, f), "utf8");
  const pin = JSON.parse(here("catalog/pin.json")), pinned = Number(/^catalog-v(\d+)$/.exec(pin.tag)?.[1] ?? stop("pin.json has an odd tag"));
  if (sha256Hex(here("catalog/manifest.json")) !== pin.manifest_sha256) stop("the bundled manifest does not match pin.json");
  if (hub.number < pinned) stop(`the hub's newest catalogue tag (${hub.tag}) is older than the bundled one (${pin.tag})`);
  if (hub.number === pinned && hub.commit !== pin.commit) stop(`${hub.tag} was moved to another commit after it was bundled`);
  const notes = [], fresh = hub.number > pinned;
  let checked;
  if (fresh) {
    if (!hub.isOnMain(hub.commit)) stop(`${hub.tag} is not on the hub's main branch`);
    checked = await net.checks(hub.commit);
    if (checked === "red") stop(`the hub's own checks failed on ${hub.tag}`);
    if (checked === "waiting") {
      if (hub.age(hub.commit) > DAY) stop(`${hub.tag} is over a day old and the hub's checks (${HUB_CHECKS.join(", ")}) never went green on it`);
      return { state: "waiting", tag: hub.tag, notes: [`${hub.tag} is out, its checks on the hub are not green yet. Next run looks again.`], files: new Map() };
    }
  }

  // The catalogue. Unchanged unless there is a newer tag.
  const manifestText = fresh ? hub.read(hub.commit, "catalog/manifest.json").toString("utf8") : here("catalog/manifest.json");
  const skillsJson = fresh ? hub.read(hub.commit, "catalog/skills.json") : null;
  let next;
  const old = parseManifest(here("catalog/manifest.json"));
  try {
    next = parseManifest(manifestText);
  } catch (e) {
    stop(`the hub's manifest was refused: ${plain(e.message, 200)}`);
  }
  if (fresh && json(Buffer.from(manifestText), "the hub's manifest").hub !== HUB) stop("the manifest belongs to another hub");
  const oldCrew = JSON.parse(here("catalog/crew.json"));
  const crew = fresh ? crewFrom(skillsJson, next) : oldCrew;
  const added = [...next.keys()].filter((n) => !old.has(n)), left = [...old.keys()].filter((n) => !next.has(n));
  const print = (m) => JSON.stringify({ ...m, helpers: m.helpers ?? [] }); // no list yet is the same as an empty one
  const moved = [...next.keys()].filter((n) => old.has(n) && print(old.get(n)) !== print(next.get(n)));
  await checkFiles([...added, ...moved].map((n) => next.get(n)), net.file);
  if (added.length + moved.length) notes.push(`${added.length + moved.length} new or updated members: every file at its pinned commit has the manifest's sha256 and size.`);

  // Learnings: what is merged on the hub's main, once main's checks are green. Until then the bundled ones stay.
  const known = ([n]) => next.has(n);
  const bundled = parseLearnings(here("catalog/learnings.json"));
  const kept = [...bundled].map(([n, t]) => [n, Buffer.from(t)]).filter(known);
  let learningsText = bundleLearnings(kept), learningsCommit = pin.learnings_commit;
  const merged = bundleLearnings(hub.learnings(hub.main).filter(known));
  if (merged !== learningsText) {
    const state = hub.main === hub.commit && checked ? checked : await net.checks(hub.main);
    if (state === "green") [learningsText, learningsCommit] = [merged, hub.main];
    else notes.push("The hub has newer merged learnings, but its main branch is not green, so the bundled ones stay for now.");
  }
  const now = parseLearnings(learningsText);
  const taught = [...new Set([...now.keys(), ...bundled.keys()])].filter((n) => next.has(n) && now.get(n) !== bundled.get(n));

  // A new tag can stand for new pages of the hub only. Nothing in it changes this package, so there is no new version of it.
  if (fresh && sha256Hex(manifestText) === pin.manifest_sha256 && JSON.stringify(crew) === JSON.stringify(oldCrew) && sha256Hex(learningsText) === pin.learnings_sha256)
    return { state: "nothing", tag: hub.tag, notes: [`Nothing new for this package: ${hub.tag} has the same agents as ${pin.tag}.`], files: new Map() };
  if (!fresh && sha256Hex(learningsText) === pin.learnings_sha256) return { state: "nothing", tag: hub.tag, notes: [`Nothing new: ${hub.tag} is bundled.`, ...notes], files: new Map() };

  const pkg = JSON.parse(here("package.json")), version = bump(pkg.version), size = crew.skills.length;
  const files = new Map();
  if (fresh) files.set("catalog/manifest.json", manifestText).set("catalog/crew.json", JSON.stringify(crew, null, 2) + "\n");
  files.set("catalog/learnings.json", learningsText);
  files.set("catalog/pin.json", JSON.stringify({
    hub: HUB, tag: hub.tag, commit: hub.commit,
    manifest_sha256: sha256Hex(manifestText),
    skills_json_sha256: fresh ? sha256Hex(skillsJson) : pin.skills_json_sha256,
    learnings_sha256: sha256Hex(learningsText),
    ...(learningsCommit && { learnings_commit: learningsCommit }),
  }, null, 2) + "\n");

  const v = [/("version": ")\d+\.\d+\.\d+(?=")/, version];
  files.set("package.json", swap(here("package.json"), "package.json", v, [/("description": "[^"\n]*AI Crew: )\d+(?= AI agents)/, size]));
  const server = JSON.parse(here("server.json"));
  server.version = server.packages[0].version = version;
  server.description = swap(server.description, "server.json", [/^()\d+(?= AI agents)/, size]);
  files.set("server.json", JSON.stringify(server, null, 2) + "\n");
  const lock = JSON.parse(here("package-lock.json"));
  lock.version = lock.packages[""].version = version;
  files.set("package-lock.json", JSON.stringify(lock, null, 2) + "\n");
  files.set("src/server.ts", swap(here("src/server.ts"), "src/server.ts", [/(export const VERSION = ")\d+\.\d+\.\d+(?=")/, version]));
  files.set("README.md", swap(here("README.md"), "README.md",
    [/(# Bhawesh Tibrewal's AI Crew MCP: )\d+(?= free AI agents)/, size],
    [/(at tag `)catalog-v\d+(?=`)/, hub.tag],
    [/(\[!\[Version )\d+\.\d+\.\d+(?=\])/, version],
    [/(badge\/version-)\d+\.\d+\.\d+(?=-)/, version],
    [/(npx -y bhaweshtibrewal-crew@)\d+\.\d+\.\d+(?= --read-only --pack founder\n)/, version]));

  const titles = new Map([...oldCrew.skills, ...crew.skills].map((s) => [s.name, s.title]));
  const upgraded = moved.filter((n) => old.get(n).version !== next.get(n).version), still = moved.filter((n) => old.get(n).version === next.get(n).version);
  const same = still.filter((n) => old.get(n).ref !== next.get(n).ref), listed = still.length - same.length;
  let entry = `## ${version}\n\n`;
  if (fresh) entry += bullet(`New crew catalogue (\`${hub.tag}\`): ${size} agents.`);
  if (added.length) entry += bullet(`New members: ${names(added, titles)}.`);
  if (upgraded.length) entry += bullet(upgraded.length > 25 ? `${upgraded.length} members updated.` : `Updated members (${upgraded.length}): ${names(upgraded, titles)}.`);
  if (same.length) entry += bullet(`Same version, newer commit: ${same.length > 25 ? `${same.length} members` : names(same, titles)}.`);
  if (listed) entry += bullet(`Helper scripts and tables are now listed with their sha256 for ${listed} member${listed === 1 ? "" : "s"}.`);
  if (left.length) entry += bullet(`No longer in the crew: ${names(left, titles)}.`);
  if (taught.length) entry += bullet(`Crew learnings updated for: ${names(taught, titles)}.`);
  if (!here("CHANGELOG.md").startsWith("# Changelog\n\n## ")) stop("CHANGELOG.md does not start with a version entry");
  files.set("CHANGELOG.md", here("CHANGELOG.md").replace("# Changelog\n\n", () => `# Changelog\n\n${entry}\n`));
  return { state: "changed", version, tag: hub.tag, size, notes: [...notes, "", entry.trim()], files };
}

/** Nothing new here, but did the last version ever reach npm? A run started by a workflow mails nobody when it fails. */
async function released(root, net) {
  const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const age = Date.now() / 1000 - Number(git(root, "log", "-1", "--format=%ct"));
  if (age > 3 * 3600 && !(await net.onNpm(name, version))) stop(`${version} is on main for over three hours but not on npm: look at the last run of release.yml`);
}

async function main(argv) {
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const root = fileURLToPath(new URL("..", import.meta.url));
  const report = (text) => {
    console.log(text);
    if (value("--report")) writeFileSync(value("--report"), text + "\n");
  };
  let hub;
  try {
    hub = openHub(value("--hub") ?? `https://github.com/${HUB}.git`);
    const p = await plan(root, hub);
    if (p.state === "nothing") await released(root, network);
    if (argv.includes("--write")) for (const [f, text] of p.files) writeFileSync(join(root, f), text);
    report([p.state === "changed" ? `**${p.version}** follows the hub at \`${p.tag}\`.` : "", ...p.notes].join("\n").trim());
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `state=${p.state}\nversion=${p.version ?? ""}\ntag=${p.tag}\n`);
  } catch (e) {
    // Only our own words go into the report. Anything unforeseen is in the run's log.
    if (!(e instanceof Stop)) console.error(e);
    report(`Stopped, nothing was changed: ${e instanceof Stop ? e.message : "the script failed, see the run"}`);
    process.exitCode = 1;
  } finally {
    hub?.close();
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
