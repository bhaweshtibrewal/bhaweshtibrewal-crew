import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadCatalog } from "../dist/catalog.js";
import { Fetcher } from "../dist/fetcher.js";
import { createServer, scriptsNamed } from "../dist/server.js";
import { UsageLog } from "../dist/usage.js";
import { tempDir } from "./helpers.mjs";

test("the scripts a skill names are found once each, references are not scripts", () => {
  assert.deepEqual(scriptsNamed("Run `python3 scripts/b_check.py x`, then scripts/a.sh. See references/scripts.md and scripts/b_check.py."), ["a.sh", "b_check.py"]);
  assert.deepEqual(scriptsNamed("No tools here. Read references/list.md"), []);
});

test("a task in another language is told to ask in English", async () => {
  const server = createServer({ catalog: loadCatalog(), fetcher: new Fetcher({ cacheDir: tempDir("cache"), offline: true }), usage: new UsageLog(tempDir("data")) });
  const client = new Client({ name: "t", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const ask = async (task) => (await client.callTool({ name: "suggest_crew", arguments: { task } })).content[0].text;
  assert.match(await ask("हमारे कार्यक्रम के लिए निमंत्रण लिखो"), /reads English only and skipped the words in another script/);
  assert.match(await ask("mujhe kal ke liye kuch likhna hai"), /reads English only/);
  await client.close();
});
