// The one search. src/find.js and catalog/search-words.json are the hub's files, and test/fixtures/search-sentences.json is the
// same file in both repos: what people type, and who fits. The floors sit just under what was measured.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadCatalog } from "../dist/catalog.js";
import { find, whichOne } from "../dist/search.js";

const at = (p) => new URL(`../${p}`, import.meta.url);
const S = JSON.parse(readFileSync(at("test/fixtures/search-sentences.json"), "utf8"));
const { skills } = loadCatalog();
const names = (q, n = 8) => find(skills, q, n).hits.map((h) => h.skill.name);

test("the search and its words are the hub's, byte for byte", () => {
  const sha = (p) => createHash("sha256").update(readFileSync(at(p))).digest("hex");
  assert.equal(sha("src/find.js"), S.engine, "src/find.js differs from tools/search.js in the hub");
  assert.equal(sha("dist/find.js"), S.engine);
  assert.equal(sha("catalog/search-words.json"), S.words);
});

test("what people type finds the right member", () => {
  for (const set of ["own-work", "own-locked", "blind-work", "blind-locked"]) {
    let first = 0, three = 0, wrong = 0;
    const missed = [];
    for (const [q, ...fine] of S[set]) {
      const r = find(skills, q), got = r.hits.map((h) => h.skill.name);
      const ok = fine[0] ? fine.includes(got[0]) : r.close;
      first += ok;
      three += fine[0] ? got.slice(0, 3).some((n) => fine.includes(n)) : r.close;
      // a note names the second member too, so only a miss of both is a wrong answer given with confidence
      if (!ok && !r.close && !(r.note && fine.includes(got[1]))) wrong++;
      if (!ok) missed.push(`${q} -> ${got.slice(0, 3)}`);
    }
    const n = S[set].length, said = `${set}: first ${first}, first three ${three}, wrong and sure ${wrong} of ${n}\n${missed.join("\n")}`;
    assert.ok(first >= n * 0.95 && three >= n * 0.98 && wrong <= n * 0.02, said);
  }
});

test("when nothing fits it says so and still offers the nearest", () => {
  const loud = S["nothing-fits"].filter(([q]) => !find(skills, q).close);
  assert.ok(loud.length <= S["nothing-fits"].length * 0.15, loud.join("\n"));
  const r = find(skills, "is this mushroom safe to eat for my grandmother");
  assert.ok(r.close && r.hits.length === 3 && /No agent clearly fits/.test(r.note));
});

test("two jobs are named in the order they were asked", () => {
  const right = S["two-jobs"].filter(([q, a, b]) => /More than one job/.test(find(skills, q).note) && names(q)[0] === a && names(q)[1] === b);
  assert.ok(right.length >= S["two-jobs"].length - 3, `${right.length} of ${S["two-jobs"].length}`);
});

test("a typing mistake, a joined word and a plural still find it", () => {
  for (const [q, want] of [["transalte my app", "localization-engineer-agent"], ["pitchdeck", "presentation-designer-agent"], ["logos", "brand-designer-agent"], ["refnud", "customer-support-agent"], ["custmer wants a refund", "customer-support-agent"]]) assert.equal(names(q)[0], want, q);
});

test("a big area says which one, in the members' own words", () => {
  for (const area of ["marketing", "engineering"]) {
    const rows = whichOne(skills, area);
    assert.ok(rows.length > 10, area);
    for (const { need, take, not } of rows) assert.ok(need && take.area === area && not.area === area && not.skill_description.includes(need) && not.skill_description.includes(take.name), need);
    assert.equal(new Set(rows.map((r) => r.take.name)).size, rows.length);
  }
});
