// What does main carry that the world does not have yet? Prints GitHub Actions outputs: version, npm=yes|no, registry=yes|no, release=yes|no.
// Refuses (exit 1) when the version fields disagree or package.json gained a script that would run on a user's machine.
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
const pkg = read("package.json"), server = read("server.json"), lock = read("package-lock.json");
const v = pkg.version;
const stop = (why) => {
  console.error(`release-plan: ${why}`);
  process.exit(1);
};
if (!/^\d+\.\d+\.\d+$/.test(v)) stop(`odd version ${v}`);
const places = [server.version, ...server.packages.map((p) => p.version), lock.version, lock.packages[""].version];
if (places.some((x) => x !== v)) stop(`the version is not the same everywhere: ${[v, ...places].join(", ")}`);
if (!readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").includes(`## ${v}\n`)) stop(`CHANGELOG.md has no entry for ${v}`);
const pinned = [...readFileSync(new URL("../README.md", import.meta.url), "utf8").matchAll(/bhaweshtibrewal-crew@(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
if (!pinned.length || pinned.some((x) => x !== v)) stop(`README.md names version ${pinned.join(", ") || "nothing"} in its fixed-version command, not ${v}`);
const onInstall = ["preinstall", "install", "postinstall", "prepare", "prepublish", "prepublishOnly", "prepack", "postpack"].filter((s) => pkg.scripts?.[s]);
if (onInstall.length) stop(`scripts that run on install or publish are not allowed: ${onInstall.join(", ")}`);

if (server.name !== pkg.mcpName) stop("server.json name is not package.json mcpName");
if (server.remotes || server.packages.length !== 1 || server.packages[0].identifier !== pkg.name) stop("server.json must offer this npm package and nothing else");
if (Object.keys(pkg.dependencies).sort().join() !== "@modelcontextprotocol/sdk,zod") stop("the runtime dependencies changed: review them, then update this line");

// --files: what is about to be packed, against the list agreed here. A new file has to be added on purpose.
if (process.argv.includes("--files")) {
  const { execFileSync } = await import("node:child_process");
  const packed = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { encoding: "utf8" }))[0].files.map((f) => f.path);
  const agreed = /^(package\.json|README\.md|LICENSE|NOTICE|SECURITY\.md|CHANGELOG\.md|catalog\/(crew|learnings|manifest|packs|pin|search-words)\.json|dist\/[a-z]+\.js)$/;
  const odd = packed.filter((f) => !agreed.test(f));
  if (odd.length) stop(`files that do not belong in the package: ${odd.join(", ")}`);
  console.log(`${packed.length} files, all expected`);
  process.exit(0);
}

const get = async (url, headers) => {
  const r = await fetch(url, { headers: headers || {}, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return null;
  if (!r.ok) stop(`${url} answered ${r.status}`);
  return r.json();
};
const npm = await get(`https://registry.npmjs.org/${pkg.name}/${v}`);
const listed = await get(`https://registry.modelcontextprotocol.io/v0/servers?search=${encodeURIComponent(server.name)}`);
const onRegistry = (listed?.servers ?? []).some((s) => (s.server ?? s).name === server.name && (s.server ?? s).version === v);
// The Claude Desktop extension hangs on a GitHub release per version. GH_TOKEN only lifts the rate limit, reading needs no rights.
const release = await get(`https://api.github.com/repos/${server.repository.url.replace("https://github.com/", "")}/releases/tags/v${v}`,
  process.env.GH_TOKEN && { authorization: `Bearer ${process.env.GH_TOKEN}` });
const hasBundle = (release?.assets ?? []).some((a) => a.name === `${pkg.name}.mcpb`);
console.log(`version=${v}\nnpm=${npm ? "no" : "yes"}\nregistry=${onRegistry ? "no" : "yes"}\nrelease=${hasBundle ? "no" : "yes"}`);
