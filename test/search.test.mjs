import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog } from "../dist/catalog.js";
import { rank, tokens } from "../dist/search.js";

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
