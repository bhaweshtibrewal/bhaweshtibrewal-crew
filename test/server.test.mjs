import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";
import { Fetcher } from "../dist/fetcher.js";
import { UsageLog } from "../dist/usage.js";
import { restrictCatalog } from "../dist/catalog.js";
import { catalogOf, fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

async function connect(only) {
  const { skill, bodies } = fakeSkill();
  const hooked = fakeSkill("hooked-mode", "plugin-with-hooks").skill;
  const full = catalogOf(skill, hooked);
  const usage = new UsageLog(tempDir("data"));
  const cwd = tempDir("cwd");
  const server = createServer({
    catalog: only ? restrictCatalog(full, only) : full,
    fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }),
    usage, cwd, home: tempDir("home"),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, usage, skill, bodies, cwd };
}

const textOf = (r) => r.content.map((c) => c.text).join("");

test("tools, prompts and resources are listed", async () => {
  const { client } = await connect();
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(tools, ["company_card", "get_skill", "install_skill", "installed_crew", "list_crew", "remove_skill", "search_crew", "suggest_crew", "suggest_improvement"]);
  assert.ok((await client.listPrompts()).prompts.some((p) => p.name === "demo-agent"));
  assert.ok((await client.listResources()).resources.some((r) => r.uri === "crew://skill/demo-agent"));
});

test("the three finding tools each say when not to use them and name the other one", async () => {
  const { client } = await connect();
  const about = Object.fromEntries((await client.listTools()).tools.map((t) => [t.name, t.description]));
  assert.match(about.suggest_crew, /^Start here with a task\. .*Do not use it when you already know the member's name: call get_skill\.$/);
  assert.match(about.search_crew, /^Look a crew member up by a word .*Do not use it for a whole task in a sentence: suggest_crew does that\.$/);
  assert.match(about.list_crew, /^Browse one area .*Do not use it to find who fits a task: suggest_crew does that\.$/);
});

test("list, get, reference and resource calls work and are logged locally", async () => {
  const { client, usage, bodies } = await connect();
  assert.match(textOf(await client.callTool({ name: "list_crew", arguments: { area: "operations" } })), /demo-agent/);
  assert.equal((await client.callTool({ name: "list_crew", arguments: { area: "nowhere" } })).isError, true);
  const skillText = textOf(await client.callTool({ name: "get_skill", arguments: { name: "demo-agent" } }));
  assert.ok(skillText.startsWith(bodies["skills/demo-agent/SKILL.md"]));
  assert.match(skillText, /references\/checklist\.md/);
  assert.equal(textOf(await client.callTool({ name: "get_skill", arguments: { name: "demo-agent", reference: "references/checklist.md" } })), bodies["skills/demo-agent/references/checklist.md"]);
  assert.equal((await client.callTool({ name: "get_skill", arguments: { name: "demo-agent", reference: "../../etc/passwd" } })).isError, true);
  assert.equal((await client.callTool({ name: "get_skill", arguments: { name: "nobody" } })).isError, true);
  for (const uri of ["crew://skill/demo-agent", "xtarvrse://skill/demo-agent"]) {
    const res = await client.readResource({ uri });
    assert.equal(res.contents[0].uri, uri);
    assert.equal(res.contents[0].text, bodies["skills/demo-agent/SKILL.md"]);
  }
  assert.ok((await client.listResources()).resources.every((r) => r.uri.startsWith("crew://")), "the old addresses answer but are not listed");
  const tools = usage.read().map((e) => e.tool);
  assert.ok(tools.includes("list_crew") && tools.includes("get_skill") && tools.includes("resource"));
});

test("install_skill is a dry run until confirm and refuses skills with hooks", async () => {
  const { client } = await connect();
  const dry = await client.callTool({ name: "install_skill", arguments: { name: "demo-agent", target: "project" } });
  assert.match(textOf(dry), /^Dry run/);
  const done = await client.callTool({ name: "install_skill", arguments: { name: "demo-agent", target: "project", confirm: true } });
  assert.match(textOf(done), /^Wrote 2 files/);
  const hooked = await client.callTool({ name: "install_skill", arguments: { name: "hooked-mode", target: "user", confirm: true } });
  assert.equal(hooked.isError, true);
});

test("suggest_crew ranks without a model call", async () => {
  const { client } = await connect();
  assert.match(textOf(await client.callTool({ name: "suggest_crew", arguments: { task: "a demo skill please" } })), /Demo Agent/);
});

test("search_crew says when nothing matches and offers the list", async () => {
  const { client } = await connect();
  const t = textOf(await client.callTool({ name: "search_crew", arguments: { query: "lasagne" } }));
  assert.match(t, /^No crew member /);
  assert.match(t, /list_crew/);
  assert.ok(!t.includes("Demo Agent"));
});

test("suggest_crew always hands over the whole crew, because the asking model chooses better than a word match", async () => {
  const { client } = await connect();
  const ask = async (task) => textOf(await client.callTool({ name: "suggest_crew", arguments: { task } }));
  const none = await ask("cook lasagne tonight");
  assert.match(none, /^No crew member clearly fits by words alone/);
  assert.match(none, /- demo-agent: A demo skill/);
  assert.match(none, /If none fits, say so/);
  const loose = await ask("demo lasagne chess");
  assert.match(loose, /^No clear fit\./);
  assert.match(loose, /pick the member whose job it is from the whole crew/);
  const { client: few } = await connect(["demo-agent"]);
  assert.ok(!textOf(await few.callTool({ name: "suggest_crew", arguments: { task: "cook lasagne tonight" } })).includes("hooked-mode"), "--only limits the list too");
});

test("install_skill is marked destructive and not idempotent; overwrite needs both flags", async () => {
  const { client } = await connect();
  const t = (await client.listTools()).tools.find((x) => x.name === "install_skill");
  assert.equal(t.annotations.destructiveHint, true);
  assert.equal(t.annotations.idempotentHint, false);
  await client.callTool({ name: "install_skill", arguments: { name: "demo-agent", target: "project", confirm: true } });
  const again = await client.callTool({ name: "install_skill", arguments: { name: "demo-agent", target: "project", confirm: true } });
  assert.equal(again.isError, true);
  const noConfirm = await client.callTool({ name: "install_skill", arguments: { name: "demo-agent", target: "project", overwrite: true } });
  assert.match(textOf(noConfirm), /^Dry run/);
  const ok = await client.callTool({ name: "install_skill", arguments: { name: "demo-agent", target: "project", confirm: true, overwrite: true } });
  assert.match(textOf(ok), /moved to .*demo-agent\.bak-/);
});

test("--only limits tools, prompts and resources to the named members", async () => {
  const { client } = await connect(["demo-agent"]);
  assert.deepEqual((await client.listPrompts()).prompts.map((p) => p.name), ["demo-agent"]);
  assert.deepEqual((await client.listResources()).resources.map((r) => r.uri), ["crew://skill/demo-agent"]);
  assert.match(textOf(await client.callTool({ name: "list_crew", arguments: {} })), /^1 crew member:/);
  assert.equal((await client.callTool({ name: "get_skill", arguments: { name: "hooked-mode" } })).isError, true);
  assert.equal((await client.callTool({ name: "install_skill", arguments: { name: "hooked-mode", target: "user" } })).isError, true);
});
