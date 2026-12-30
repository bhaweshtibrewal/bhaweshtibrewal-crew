import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CatalogError, loadCatalog, restrictCatalog } from "../dist/catalog.js";
import { Fetcher } from "../dist/fetcher.js";
import { findPack, loadPacks, packCatalog } from "../dist/packs.js";
import { createServer } from "../dist/server.js";
import { UsageLog } from "../dist/usage.js";
import { tempDir } from "./helpers.mjs";

const full = loadCatalog(), packs = loadPacks(), founder = findPack(packs, "founder");

async function ask(deps) {
  const server = createServer({ fetcher: new Fetcher({ cacheDir: tempDir("cache"), offline: true }), usage: new UsageLog(tempDir("data")), cwd: tempDir("cwd"), packs, crewSize: full.skills.length, ...deps });
  const client = new Client({ name: "t", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, call: async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text };
}
const listed = (t) => [...t.matchAll(/^- ([a-z0-9-]+):/gm)].map((m) => m[1]);

test("every name in every pack is in the catalogue, once", () => {
  assert.ok(packs.length > 0);
  for (const p of packs) {
    assert.match(p.name, /^[a-z]+$/);
    assert.ok(p.title && p.about && p.members.length > 0, p.name);
    assert.equal(new Set(p.members).size, p.members.length, p.name);
    assert.deepEqual(p.members.filter((n) => !full.byName.has(n)), [], p.name);
  }
});

test("the founder pack is these seven, an unknown pack is refused with the names", () => {
  assert.deepEqual(founder.members, ["positioning-strategist-agent", "homepage-messaging-strategist-agent", "launch-planner-agent", "sales-development-representative-agent", "customer-support-agent", "core-product-manager-agent", "finance-manager-agent"]);
  assert.equal(findPack(packs, " Founder "), founder);
  assert.throws(() => findPack(packs, "nope"), (e) => e instanceof CatalogError && /Packs: founder/.test(e.message));
});

test("--pack loads only the pack and says how to get the rest", async () => {
  const { client, call } = await ask({ catalog: packCatalog(full, founder), pack: founder });
  assert.deepEqual((await client.listPrompts()).prompts.map((p) => p.name), founder.members);
  assert.equal((await client.listResources()).resources.length, 7);
  const list = await call("list_crew");
  assert.match(list, /^7 crew members, the Founder starter pack/);
  assert.deepEqual(listed(list), founder.members);
  assert.match(list, new RegExp(`whole crew of ${full.skills.length} .*--pack founder`));
  assert.match(await call("get_skill", { name: "technical-writer-agent" }), /takes "--pack founder"/);
  assert.match(await call("suggest_crew", { task: "cook lasagne tonight" }), /If none fits, say so\. This server was started with the Founder starter pack only/);
});

test("list_crew shows the pack first and nobody twice; one area or --only shows no pack", async () => {
  const { call } = await ask({ catalog: full });
  const t = await call("list_crew");
  assert.match(t, /^\d+ crew members/);
  assert.deepEqual(listed(t).slice(0, 7), founder.members);
  assert.deepEqual(listed(t).sort(), full.skills.map((s) => s.name).sort());
  assert.ok(!(await call("list_crew", { area: "marketing" })).includes("--pack"));
  const few = await ask({ catalog: restrictCatalog(full, ["launch-planner-agent"]) });
  assert.ok(!(await few.call("list_crew")).includes("--pack"));
});
