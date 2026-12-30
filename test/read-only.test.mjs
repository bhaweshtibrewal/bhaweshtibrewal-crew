import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { PassThrough } from "node:stream";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { startDashboard } from "../dist/dashboard.js";
import { Fetcher } from "../dist/fetcher.js";
import { createServer } from "../dist/server.js";
import { READ_ONLY, runJoin, TIP } from "../dist/signup.js";
import { UsageLog } from "../dist/usage.js";
import { catalogOf, fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

const READS = ["company_card", "get_skill", "installed_crew", "list_crew", "search_crew", "suggest_crew"];

async function start(readOnly) {
  const { skill, bodies } = fakeSkill(), cwd = tempDir("cwd"), tipDir = tempDir("tip");
  const server = createServer({
    catalog: catalogOf(skill), fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }), usage: new UsageLog(tempDir("data")),
    cwd, home: tempDir("home"), tipDir, env: { CREW_SUGGEST: "on" }, allowSuggest: true, allowWrites: true, readOnly,
  });
  const client = new Client({ name: "t", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError === true, text: r.content[0].text };
  };
  return { client, call, cwd, tipDir };
}

test("read-only offers no tool that installs, removes, writes or sends, whatever else is switched on", async () => {
  const s = await start(true), { tools } = await s.client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), READS);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint === true));
  assert.deepEqual(tools.find((t) => t.name === "company_card").inputSchema.properties ?? {}, {});
  for (const name of ["install_skill", "remove_skill", "suggest_improvement"]) {
    const r = await s.call(name, { name: "demo-agent", agent: "demo-agent", target: "project", text: "A general improvement.", confirm: true }).catch((e) => ({ error: true, text: e.message }));
    assert.ok(r.error, name);
  }
  assert.match(s.client.getInstructions(), /read-only: it installs, writes and sends nothing/);
  assert.equal((await (await start(false)).client.listTools()).tools.length, READS.length + 3);
});

test("read-only: the card is shown, never written, and nobody is told to write it", async () => {
  const s = await start(true);
  const none = await s.call("company_card", { text: "# Card", confirm: true, overwrite: true, approval: "0".repeat(32) });
  assert.match(none.text, /^There is no company card at .* read-only, so it does not write one/);
  assert.doesNotMatch(none.text, /approval/);
  assert.doesNotMatch((await s.call("get_skill", { name: "demo-agent" })).text, /Offer to make it/);
  assert.deepEqual(readdirSync(s.cwd), []);
  writeFileSync(join(s.cwd, "COMPANY.md"), "We sell tea.");
  assert.match((await s.call("company_card", { text: "We sell coffee.", confirm: true, overwrite: true })).text, /We sell tea\./);
  assert.match((await s.call("get_skill", { name: "demo-agent" })).text, /call company_card to read it/);
  assert.equal(readFileSync(join(s.cwd, "COMPANY.md"), "utf8"), "We sell tea.");
});

test("read-only shows no tip, writes no tip flag and the dashboard has no sign-up box", async () => {
  const s = await start(true);
  for (const name of ["list_crew", "installed_crew"]) assert.ok(!(await s.call(name)).text.includes(TIP));
  assert.deepEqual(readdirSync(s.tipDir), []);
  assert.ok((await (await start(false)).call("list_crew")).text.includes(TIP), "without the switch the tip is there");
  const d = await startDashboard(catalogOf(fakeSkill().skill), new UsageLog(tempDir("data")), { readOnly: true });
  assert.ok(!(await (await fetch(d.url)).text()).includes("<form"));
  await d.close();
});

test("the real command takes --read-only and CREW_READ_ONLY=1", async () => {
  for (const [args, env] of [[["--read-only", "--pack", "founder"], {}], [[], { CREW_READ_ONLY: "1" }]]) {
    const home = tempDir("home");
    const client = new Client({ name: "t", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [new URL("../dist/cli.js", import.meta.url).pathname, ...args], env: { PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: join(home, "claude"), CREW_HOME: join(home, "crew"), CREW_OFFLINE: "1", ...env }, cwd: home }));
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), READS);
    await client.close();
    assert.ok(!existsSync(join(home, ".claude")));
  }
});

test("join refuses in read-only mode: it asks for nothing and sends nothing", async () => {
  const input = new PassThrough(), output = new PassThrough();
  input.end("a@example.com\n\n\nyes\n");
  assert.equal(await runJoin({ input, output, isTTY: true, readOnly: true, fetch: async () => assert.fail("nothing may be sent") }), 1);
  assert.equal(String(output.read()), `${READ_ONLY}\n`);
  for (const [args, env] of [[["join", "--read-only"], {}], [["join"], { CREW_READ_ONLY: "1" }]]) {
    const r = spawnSync(process.execPath, [new URL("../dist/cli.js", import.meta.url).pathname, ...args], { env: { PATH: process.env.PATH, HOME: tempDir("home"), CREW_OFFLINE: "1", ...env }, encoding: "utf8" });
    assert.deepEqual([r.status, r.stderr], [1, `${READ_ONLY}\n`]);
  }
});
