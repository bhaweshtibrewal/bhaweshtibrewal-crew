import { test } from "node:test";
import assert from "node:assert/strict";
import { ArgsError, parseArgs } from "../dist/args.js";
import { CatalogError, parseOnly, restrictCatalog } from "../dist/catalog.js";
import { catalogOf, fakeSkill } from "./helpers.mjs";

test("parseArgs reads --only, --only=, --open and the CREW_ONLY fallback", () => {
  assert.deepEqual(parseArgs(["--only", "a,b"], {}), { open: false, help: false, version: false, only: "a,b" });
  assert.equal(parseArgs(["--only=a"], {}).only, "a");
  assert.equal(parseArgs([], { CREW_ONLY: "x" }).only, "x");
  assert.equal(parseArgs(["--only", "a"], { CREW_ONLY: "x" }).only, "a");
  assert.equal(parseArgs([], { CREW_ONLY: "  " }).only, undefined);
  const d = parseArgs(["dashboard", "--open"], {});
  assert.equal(d.cmd, "dashboard");
  assert.equal(d.open, true);
  assert.equal(parseArgs(["--allow-suggest"], {}).allowSuggest, true);
  assert.equal(d.allowSuggest, undefined);
  assert.throws(() => parseArgs(["--only"], {}), ArgsError);
  assert.throws(() => parseArgs(["--nope"], {}), ArgsError);
});

test("parseOnly cleans names and refuses an empty list", () => {
  assert.deepEqual(parseOnly(" Demo-Agent , other-agent,demo-agent,"), ["demo-agent", "other-agent"]);
  assert.equal(parseOnly(undefined), undefined);
  assert.throws(() => parseOnly(" , "), CatalogError);
});

test("restrictCatalog keeps only the named members and hints on unknown names", () => {
  const a = fakeSkill("demo-agent").skill;
  const b = fakeSkill("writer-agent").skill;
  const c = catalogOf(a, b);
  const r = restrictCatalog(c, ["writer-agent"]);
  assert.deepEqual(r.skills.map((s) => s.name), ["writer-agent"]);
  assert.equal(r.byName.has("demo-agent"), false);
  assert.throws(
    () => restrictCatalog(c, ["writer"]),
    (err) => err instanceof CatalogError && /did you mean writer-agent\?/.test(err.message) && /All 2 names: demo-agent, writer-agent/.test(err.message),
  );
});
