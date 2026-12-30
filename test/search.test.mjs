import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog } from "../dist/catalog.js";
import { readFileSync } from "node:fs";
import { LOOSE_SHARE, rank, splitDescription, stem, tokens } from "../dist/search.js";
import { fakeSkill } from "./helpers.mjs";

const catalog = loadCatalog();

test("search ranks the obvious crew member first", () => {
  assert.equal(rank(catalog.skills, "technical writer")[0].skill.name, "technical-writer-agent");
  assert.equal(rank(catalog.skills, "code review")[0].skill.name, "code-reviewer-agent");
  assert.ok(rank(catalog.skills, "seo", 5).every((r) => /seo|search/i.test(r.skill.name + r.skill.title + r.skill.tagline + r.skill.keywords.join(" ") + r.skill.description)));
});

test("a task sentence suggests a fitting crew member", () => {
  const top = rank(catalog.skills, "I need help to write the release notes and API docs for my library", 3).map((r) => r.skill.name);
  assert.ok(top.includes("technical-writer-agent"), top.join(","));
});

test("empty or stop-word queries return nothing", () => {
  assert.deepEqual(rank(catalog.skills, ""), []);
  assert.deepEqual(rank(catalog.skills, "the and of"), []);
  assert.deepEqual(tokens("Hello, World!"), ["hello", "world"]);
});

test("limit is respected", () => {
  assert.equal(rank(catalog.skills, "marketing", 4).length, 4);
});

test("the words inside a product go to the UX writer, not to the homepage strategist", () => {
  assert.equal(rank(catalog.skills, "write clearer error messages for my checkout page")[0].skill.name, "ux-writer-agent");
});

test("a description splits into what it is for and what it is not for", () => {
  const d = splitDescription("Use when a leaflet needs folding. Not for posters (use poster-agent) or big signs (use sign-agent or print-lead-agent).");
  assert.equal(d.use.trim(), "Use when a leaflet needs folding.");
  assert.deepEqual(d.not.map((n) => [n.text.replace(/^[^a-z]*(or )?/, "").trim(), n.use]), [
    ["posters", ["poster-agent"]],
    ["big signs", ["sign-agent", "print-lead-agent"]],
  ]);
  assert.deepEqual(splitDescription("Folds leaflets."), { use: "Folds leaflets.", not: [] });
  assert.equal(splitDescription("Use when it rains. Not for quick answers.").not[0].text.trim(), "quick answers.");
});

const member = (name, skill_description) => ({ ...fakeSkill(name).skill, title: name, tagline: "", keywords: [], description: "", skill_description });

test("Not for counts against a member and for the one it names", () => {
  const crew = [
    member("alpha-agent", "Use when leaflets need folding. Not for posters (use beta-agent)."),
    member("beta-agent", "Use when large prints are due."),
  ];
  assert.deepEqual(rank(crew, "posters").map((r) => r.skill.name), ["beta-agent"]);
  assert.equal(rank(crew, "leaflets")[0].skill.name, "alpha-agent");
});

test("a rare word beats common ones", () => {
  const crew = Array.from({ length: 60 }, (_, n) => member(`m${n}-agent`, "Use when a message or a page is due."));
  crew.push(member("rare-agent", "Use when payroll is due."));
  assert.equal(rank(crew, "a payroll message page")[0].skill.name, "rare-agent");
});

test("word families share one form", () => {
  assert.equal(new Set(["price", "prices", "pricing", "priced"].map(stem)).size, 1);
  assert.equal(new Set(["translate", "translated", "translation"].map(stem)).size, 1);
  assert.equal(new Set(["reply", "replies"].map(stem)).size, 1);
});

test("a request no member fits returns nothing, and ranking a long one stays fast", () => {
  for (const q of ["how do I cook lasagne", "play chess with me", "solve this integral for my maths homework"]) assert.deepEqual(rank(catalog.skills, q), [], q);
  const t0 = performance.now();
  rank(catalog.skills, "fix the slow page and write the release notes ".repeat(90).slice(0, 4000));
  assert.ok(performance.now() - t0 < 500);
  assert.ok(LOOSE_SHARE > 0 && LOOSE_SHARE < 1);
});

// The floors sit a little under what was measured, so a later change cannot quietly make the picks worse.
// Today's bundled text is thin; the higher floor applies once the catalogue carries skill_description.
test("everyday requests keep finding the right member", () => {
  const full = catalog.skills.filter((s) => s.skill_description).length > catalog.skills.length / 2;
  for (const [file, thin, rich] of [["40", 10, 19], ["20", 4, 10], ["work-36", 10, 12]]) {
    const { requests } = JSON.parse(readFileSync(new URL(`fixtures/match-requests-${file}.json`, import.meta.url), "utf8"));
    const right = requests.filter((r) => r.expect.includes(rank(catalog.skills, r.ask, 1)[0]?.skill.name)).length;
    assert.ok(right >= (full ? rich : thin), `${file}: ${right} right`);
  }
});

test("a founder's launch goes to the launch planner, refunds and complaints to support", () => {
  const { requests } = JSON.parse(readFileSync(new URL("fixtures/match-requests-founder-2.json", import.meta.url), "utf8"));
  for (const { ask, expect } of requests) assert.deepEqual([rank(catalog.skills, ask, 1)[0]?.skill.name], expect, ask);
});

test("refunds as money the company loses stay a finance question", () => {
  for (const q of ["how many refunds did we give last month", "what do refunds cost us per month", "are we ready for refunds and chargebacks before we take the first payment"]) {
    assert.equal(rank(catalog.skills, q, 1)[0].skill.name, "chief-financial-officer-agent", q);
  }
});

test("limits on a task do not count, unless they are the task", () => {
  const first = (q) => rank(catalog.skills, q, 1)[0];
  for (const q of ["plan a launch within 3 days", "plan a launch by Friday without any budget", "plan a launch on a tight budget"]) assert.equal(first(q).skill.name, "launch-planner-agent", q);
  assert.ok(first("plan the budget for next year").matched.includes("budget"));
  assert.ok(rank(catalog.skills, "with no budget").length > 0, "nothing else is left, so the words count");
});

test("a job title names its own member, with or without the word agent", async () => {
  const { loadCatalog } = await import("../dist/catalog.js");
  const { rank } = await import("../dist/search.js");
  const { skills } = loadCatalog();
  for (const s of skills) {
    const title = s.title.replace(/ Agent$/, "");
    for (const q of [title, `${title} agent`, `ask the ${title.toLowerCase()} to help me`]) assert.equal(rank(skills, q)[0]?.skill.name, s.name, q);
  }
});
