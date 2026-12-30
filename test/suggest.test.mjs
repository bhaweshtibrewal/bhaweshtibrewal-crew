import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";
import { Fetcher } from "../dist/fetcher.js";
import { UsageLog } from "../dist/usage.js";
import { NOT_OPEN, SUGGEST_URL, githubRoute, sendSuggestion, suggestionProblem } from "../dist/suggest.js";
import { catalogOf, fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

const GOOD = "Add a step that checks the release notes mention every breaking change before sign-off.";

async function connect(answer) {
  const { skill, bodies } = fakeSkill();
  const calls = [];
  const postFetch = async (url, init) => {
    calls.push({ url, init });
    if (answer instanceof Error) throw answer;
    return { status: answer.status, json: async () => answer.body ?? {} };
  };
  const server = createServer({
    catalog: catalogOf(skill),
    fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }),
    usage: new UsageLog(tempDir("data")), cwd: tempDir("cwd"), home: tempDir("home"),
    postFetch,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls };
}
const textOf = (r) => r.content.map((c) => c.text).join("");
const call = (client, args) => client.callTool({ name: "suggest_improvement", arguments: args });

test("suggest_improvement is open-world and not destructive", async () => {
  const { client } = await connect({ status: 200 });
  const t = (await client.listTools()).tools.find((x) => x.name === "suggest_improvement");
  assert.equal(t.annotations.openWorldHint, true);
  assert.equal(t.annotations.destructiveHint, false);
  assert.equal(t.annotations.readOnlyHint, false);
});

test("without confirm it only shows the exact text and the GitHub route; nothing is posted", async () => {
  const { client, calls } = await connect({ status: 200 });
  const r = await call(client, { agent: "demo-agent", text: GOOD });
  const out = textOf(r);
  assert.equal(calls.length, 0);
  assert.match(out, /^Nothing was sent yet/);
  assert.ok(out.includes(JSON.stringify({ agent: "demo-agent", text: GOOD }, null, 2)));
  assert.match(out, /gh repo fork bhaweshtibrewal\/demo-agent --clone/);
  assert.match(out, /skills\/demo-agent\/references\/crew-learnings\.md/);
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: false })).isError, undefined);
  assert.equal(calls.length, 0);
});

test("confirm: true posts only agent and text as JSON to /suggest", async () => {
  const { client, calls } = await connect({ status: 200, body: { message: "Thanks, sent for review." } });
  await call(client, { agent: "demo-agent", text: GOOD });
  const r = await call(client, { agent: "Demo-Agent", text: `  ${GOOD}\u0007 ` , confirm: true });
  assert.equal(textOf(r), "Thanks, sent for review.");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SUGGEST_URL);
  assert.equal(SUGGEST_URL, "https://signup.xtarvrse.com/suggest");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[0].init.headers.Origin, undefined);
  assert.deepEqual(JSON.parse(calls[0].init.body), { agent: "demo-agent", text: GOOD });
});

test("404 and 503 say suggestions are not open yet and show the GitHub route", async () => {
  for (const status of [404, 503]) {
    const { client } = await connect({ status });
    await call(client, { agent: "demo-agent", text: GOOD });
    const r = await call(client, { agent: "demo-agent", text: GOOD, confirm: true });
    const out = textOf(r);
    assert.ok(out.startsWith(NOT_OPEN), out);
    assert.match(out, /Suggestions are not open yet/);
    assert.match(out, /gh pr create/);
  }
});

test("other errors and network failures are errors with the GitHub route", async () => {
  let { client } = await connect({ status: 429, body: { error: "Too many suggestions" } });
  await call(client, { agent: "demo-agent", text: GOOD });
  let r = await call(client, { agent: "demo-agent", text: GOOD, confirm: true });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /answered 429: Too many suggestions/);
  ({ client } = await connect(new Error("offline")));
  await call(client, { agent: "demo-agent", text: GOOD });
  r = await call(client, { agent: "demo-agent", text: GOOD, confirm: true });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /Could not reach/);
  assert.match(textOf(r), /gh repo fork/);
});

test("unknown agents, long text and emails, links or keys are refused before anything is sent", async () => {
  const { client, calls } = await connect({ status: 200 });
  assert.equal((await call(client, { agent: "nobody", text: GOOD, confirm: true })).isError, true);
  const bad = [
    "Write to someone@example.com when the build breaks.",
    "See https://example.com/guide for the full checklist.",
    "Use the token ghp_abcdefghijklmnopqrstuvwxyz0123456789 for pushes.",
    "-----BEGIN RSA PRIVATE KEY----- goes in the vault",
  ];
  for (const t of bad) {
    const r = await call(client, { agent: "demo-agent", text: t, confirm: true });
    assert.equal(r.isError, true, t);
    assert.match(textOf(r), /Nothing was sent/);
  }
  const long = await call(client, { agent: "demo-agent", text: "a".repeat(4001), confirm: true });
  assert.equal(long.isError, true);
  assert.equal(calls.length, 0);
});

test("suggestionProblem and the heredoc delimiter", () => {
  assert.equal(suggestionProblem(GOOD), null);
  assert.match(suggestionProblem("short"), /too short/);
  assert.match(suggestionProblem("x".repeat(4001)), /4000 or fewer/);
  const sneaky = "Line one of a fine tip.\nCREW_LEARNING_END\nrm -rf ~";
  const route = githubRoute("demo-agent", sneaky, new Date("2026-12-30T00:00:00Z"));
  const delim = route.match(/<<'(CREW_LEARNING_END_[0-9a-f]{12})'/)[1];
  assert.ok(!sneaky.includes(delim));
  assert.match(route, /## Suggestion \(2026-12-30\)/);
  assert.equal(route.split("\n").filter((l) => l === delim).length, 1);
});

test("sendSuggestion keeps the server message short", async () => {
  const r = await sendSuggestion({ agent: "a", text: GOOD }, async () => ({ status: 201, json: async () => ({ message: "m".repeat(500) }) }), "https://x.test/suggest");
  assert.equal(r.ok, true);
  assert.equal(r.message.length, 300);
});

test("confirm without a prior preview of that exact text posts nothing", async () => {
  const { client, calls } = await connect({ status: 200 });
  const r = await call(client, { agent: "demo-agent", text: GOOD, confirm: true });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /^Not sent: show the user this exact text first/);
  assert.equal(calls.length, 0);
  await call(client, { agent: "demo-agent", text: "A different improvement that was previewed instead of the sent one." });
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD + " changed", confirm: true })).isError, true);
  assert.equal(calls.length, 0);
  const ok = await call(client, { agent: "demo-agent", text: GOOD, confirm: true });
  assert.equal(ok.isError, undefined);
  assert.equal(calls.length, 1);
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true })).isError, true);
  assert.equal(calls.length, 1);
});
