// Measure how often suggest_crew's ranking names the right crew member. Deterministic, no network.
// Run: npm run build && node scripts/eval-match.mjs test/fixtures/match-requests-40.json [--skills <dir>] [-v]
//   --skills <dir>   read each member's current SKILL.md description from <dir>/<repo>/skills/<name>/SKILL.md (repeatable),
//                    to try the ranking on text the bundled catalogue does not carry yet.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCatalog } from "../dist/catalog.js";
import { rank } from "../dist/search.js";

const args = process.argv.slice(2);
const verbose = args.includes("-v");
const dirs = args.flatMap((a, i) => (args[i - 1] === "--skills" ? [a] : []));
const files = args.filter((a, i) => a.endsWith(".json") && args[i - 1] !== "--skills");

/** The folded `description: >-` block of a SKILL.md front matter, as one line. */
function skillDescription(name) {
  for (const d of dirs) {
    const p = join(d, name, "skills", name, "SKILL.md");
    if (!existsSync(p)) continue;
    const front = readFileSync(p, "utf8").split(/^---$/m)[1] ?? "";
    const m = /^description:[ ]*(?:[>|][-+]?[ ]*\n((?:[ ]+.*\n?)+)|(.*))/m.exec(front);
    return (m?.[1] ?? m?.[2] ?? "").replace(/\s+/g, " ").trim().replace(/^"|"$/g, "");
  }
}

const catalog = loadCatalog();
let swapped = 0;
if (dirs.length) {
  for (const s of catalog.skills) {
    const text = skillDescription(s.name);
    if (text) (s.skill_description = text), swapped++;
  }
  console.log(`${swapped} of ${catalog.skills.length} members carry their SKILL.md description`);
}
for (const f of files) {
  const { requests, none = [] } = JSON.parse(readFileSync(f, "utf8"));
  let top1 = 0, top3 = 0, quiet = 0;
  const t0 = performance.now();
  for (const { ask, expect } of requests) {
    const got = rank(catalog.skills, ask, 3).map((r) => r.skill.name);
    const one = expect.includes(got[0]), three = got.some((n) => expect.includes(n));
    top1 += one; top3 += three;
    if (verbose && !one) console.log(`${three ? "top3" : "MISS"}  ${ask}\n      want ${expect.join(" | ")}\n      got  ${got.join(", ") || "(no match)"}`);
  }
  for (const ask of none) {
    const got = rank(catalog.skills, ask, 3);
    quiet += got.length === 0;
    if (verbose && got.length) console.log(`LOUD  ${ask} -> ${got.map((r) => `${r.skill.name} ${r.matched}`).join("; ")}`);
  }
  const ms = (performance.now() - t0) / (requests.length + none.length);
  console.log(`${f}: top-1 ${top1}/${requests.length}, top-3 ${top3}/${requests.length}, said "no match" ${quiet}/${none.length}, ${ms.toFixed(2)} ms each`);
}
