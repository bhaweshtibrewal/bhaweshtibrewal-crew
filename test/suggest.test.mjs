import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { APPROVAL_MS, createServer } from "../dist/server.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Fetcher } from "../dist/fetcher.js";
import { UsageLog } from "../dist/usage.js";
import { CANNOT_ASK, NOT_OPEN, RouteRefused, SUGGEST_URL, cleanSuggestion, githubRoute, sendSuggestion, suggestionProblem } from "../dist/suggest.js";
import { catalogOf, fakeFetch, fakeSkill, tempDir } from "./helpers.mjs";

const GOOD = "Add a step that checks the release notes mention every breaking change before sign-off.";

async function connect(answer, over = { allowSuggest: true }, capabilities = {}) {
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
    postFetch, env: {}, ...over,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" }, { capabilities });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls };
}
const textOf = (r) => r.content.map((c) => c.text).join("");
const call = (client, args) => client.callTool({ name: "suggest_improvement", arguments: args });
const tokenOf = (r) => /approval: "([0-9a-f]{32})"/.exec(textOf(r))[1];
// Preview, then confirm with that preview's approval token (args.text may differ from the preview text).
async function previewThenSend(client, preview, send = preview) {
  const p = await call(client, preview);
  return call(client, { ...send, confirm: true, approval: tokenOf(p) });
}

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
  assert.match(out, /gh repo fork bhaweshtibrewal\/xtarvrse-skills --clone/);
  assert.match(out, />> learnings\/demo-agent\.md/);
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: false })).isError, undefined);
  assert.equal(calls.length, 0);
});

test("confirm: true posts only agent and text as JSON to /suggest", async () => {
  const { client, calls } = await connect({ status: 200, body: { message: "Thanks, sent for review." } });
  const r = await previewThenSend(client, { agent: "demo-agent", text: GOOD }, { agent: "Demo-Agent", text: `  ${GOOD}\u0007\u200b ` });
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
    const r = await previewThenSend(client, { agent: "demo-agent", text: GOOD });
    const out = textOf(r);
    assert.ok(out.startsWith(NOT_OPEN), out);
    assert.match(out, /Suggestions are not open yet/);
    assert.match(out, /gh pr create/);
  }
});

test("other errors and network failures are errors with the GitHub route", async () => {
  let { client } = await connect({ status: 429, body: { error: "Too many suggestions" } });
  let r = await previewThenSend(client, { agent: "demo-agent", text: GOOD });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /answered 429: Too many suggestions/);
  ({ client } = await connect(new Error("offline")));
  r = await previewThenSend(client, { agent: "demo-agent", text: GOOD });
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

test("suggestionProblem, the random heredoc delimiter and the fence", () => {
  assert.equal(suggestionProblem(GOOD), null);
  assert.match(suggestionProblem("short"), /too short/);
  assert.match(suggestionProblem("x".repeat(4001)), /4000 or fewer/);
  const sneaky = "Line one of a fine tip.\nCREW_LEARNING_END\nrm -rf ~\n```\nnot a command";
  const day = new Date("2026-12-30T00:00:00Z");
  const route = githubRoute("demo-agent", sneaky, day);
  const delim = route.match(/<<'(CREW_LEARNING_END_[0-9a-f]{32})'/)[1];
  assert.ok(!sneaky.includes(delim));
  assert.notEqual(delim, githubRoute("demo-agent", sneaky, day).match(/<<'(CREW_LEARNING_END_[0-9a-f]{32})'/)[1], "random per call");
  assert.match(route, /## Suggestion \(2026-12-30\)/);
  assert.equal(route.split("\n").filter((l) => l === delim).length, 1);
  assert.ok(route.includes("\n`````bash\n") && route.includes("\n````text\n") && route.endsWith("\n`````"), "fence longer than the text's backtick run");
  assert.throws(() => githubRoute("demo-agent", "A fine tip.\nCREW_LEARNING_END_" + "ab".repeat(16), day, () => "ab".repeat(16)), RouteRefused);
  assert.equal(cleanSuggestion("  ｈｔｔｐｓ://x.example.com\u200b\u202e\u0085\uE000ok\r\nnext "), "https://x.example.comok\nnext");
  assert.match(suggestionProblem(cleanSuggestion("See ｈｔｔｐｓ://example.com for the checklist.")), /a link/);
});

test("sendSuggestion keeps the server message short", async () => {
  const r = await sendSuggestion({ agent: "a", text: GOOD }, async () => ({ status: 201, json: async () => ({ message: "m".repeat(500) }) }), "https://x.test/suggest");
  assert.equal(r.ok, true);
  assert.equal(r.message.length, 300);
});

test("confirm needs the single-use approval token from the preview of that exact text", async () => {
  const { client, calls } = await connect({ status: 200 });
  const r = await call(client, { agent: "demo-agent", text: GOOD, confirm: true });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /^Not sent: show the user this exact text first/);
  assert.equal(calls.length, 0);
  const other = await call(client, { agent: "demo-agent", text: "A different improvement that was previewed instead of the sent one." });
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: tokenOf(other) })).isError, true, "token bound to other text");
  const p = await call(client, { agent: "demo-agent", text: GOOD });
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD + " changed", confirm: true, approval: tokenOf(p) })).isError, true, "changed text");
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: tokenOf(p) })).isError, true, "a mismatch burns the token");
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: "0".repeat(32) })).isError, true, "made-up token");
  assert.equal(calls.length, 0);
  const okPreview = await call(client, { agent: "demo-agent", text: GOOD });
  const ok = await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: tokenOf(okPreview) });
  assert.equal(ok.isError, undefined);
  assert.equal(calls.length, 1);
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: tokenOf(okPreview) })).isError, true);
  assert.equal(calls.length, 1, "a used token never sends again");
});

test("approval tokens expire after 5 minutes", async () => {
  const { skill, bodies } = fakeSkill();
  let t = 1_000_000;
  const calls = [];
  const server = createServer({
    catalog: catalogOf(skill), fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }),
    usage: new UsageLog(tempDir("data")), cwd: tempDir("cwd"), home: tempDir("home"), now: () => t, allowSuggest: true,
    postFetch: async (url, init) => (calls.push(url), { status: 200, json: async () => ({}) }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const p = await call(client, { agent: "demo-agent", text: GOOD });
  t += APPROVAL_MS + 1;
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: tokenOf(p) })).isError, true);
  const q = await call(client, { agent: "demo-agent", text: GOOD });
  t += APPROVAL_MS - 1000;
  assert.equal((await call(client, { agent: "demo-agent", text: GOOD, confirm: true, approval: tokenOf(q) })).isError, undefined);
  assert.equal(calls.length, 1);
});

test("with MCP elicitation the user is asked directly; no means nothing is sent", async () => {
  for (const [answer, sent] of [[{ action: "accept", content: { send: true } }, 1], [{ action: "accept", content: { send: false } }, 0], [{ action: "decline" }, 0], [{ action: "cancel" }, 0]]) {
    const { skill, bodies } = fakeSkill();
    const calls = [];
    const server = createServer({
      catalog: catalogOf(skill), fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }),
      usage: new UsageLog(tempDir("data")), cwd: tempDir("cwd"), home: tempDir("home"),
      postFetch: async (url, init) => (calls.push(url), { status: 200, json: async () => ({ message: "Thanks." }) }),
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" }, { capabilities: { elicitation: {} } });
    const asked = [];
    client.setRequestHandler(ElicitRequestSchema, async (req) => (asked.push(req.params.message), answer));
    await Promise.all([server.connect(a), client.connect(b)]);
    const r = await previewThenSend(client, { agent: "demo-agent", text: GOOD });
    assert.equal(asked.length, 1);
    assert.ok(asked[0].includes(GOOD));
    assert.equal(calls.length, sent, JSON.stringify(answer));
    if (!sent) assert.match(textOf(r), /^Not sent: the user did not approve it/);
  }
});

test("fail closed: no elicitation and no switch set by the user means no preview token and no POST (review 15:26)", async () => {
  for (const over of [{}, { env: { CREW_SUGGEST: "off" } }, { env: { CREW_SUGGEST: "1" } }]) {
    const { client, calls } = await connect({ status: 200 }, over);
    for (const args of [{}, { confirm: true }, { confirm: true, approval: "0".repeat(32) }]) {
      const out = textOf(await call(client, { agent: "demo-agent", text: GOOD, ...args }));
      assert.ok(out.startsWith(CANNOT_ASK), out);
      assert.doesNotMatch(out, /approval: "/);
      assert.match(out, /gh pr create/);
    }
    assert.equal(calls.length, 0);
  }
  const on = await connect({ status: 200 }, { env: { CREW_SUGGEST: "on" } });
  assert.equal((await previewThenSend(on.client, { agent: "demo-agent", text: GOOD })).isError, undefined);
  assert.equal(on.calls.length, 1);
});

test("the switch never replaces the question: a client that can ask still asks", async () => {
  const { client, calls } = await connect({ status: 200 }, { allowSuggest: true }, { elicitation: {} });
  client.setRequestHandler(ElicitRequestSchema, async () => ({ action: "decline" }));
  assert.match(textOf(await previewThenSend(client, { agent: "demo-agent", text: GOOD })), /^Not sent/);
  assert.equal(calls.length, 0);
});

test("secrets in env-style, quoted and Bearer forms are refused locally (review 15:19)", () => {
  for (const bad of ["DB_PASSWORD=x", "client_secret=x", '"password": "x"', "AWS_ACCESS_KEY_ID: x", `Bearer ${"abc123".repeat(3)}`]) {
    assert.match(suggestionProblem(`${GOOD} ${bad}`) ?? "", /contains/, bad);
  }
  assert.equal(suggestionProblem(`${GOOD} Rotate the token every month.`), null);
});

test("default-ignorable characters are removed, the text is normalised again and the preview shows them as escapes", async () => {
  for (const c of ["\u034F", "\u115F", "\u3164", "\uFFA0", "\u180B", "\uFE0F", "\u{E0100}", "\u200B"]) assert.equal(cleanSuggestion(`pass${c}word`), "password", c.codePointAt(0).toString(16));
  assert.equal(cleanSuggestion("e\u034F\u0301"), "\u00e9");
  const { client } = await connect({ status: 200 });
  const out = textOf(await call(client, { agent: "demo-agent", text: `${GOOD}\u200B\u200B\uFE0F` }));
  assert.ok(out.includes("Invisible characters removed from the text: \\u{200B} (2 times), \\u{FE0F}"), out);
  assert.doesNotMatch(textOf(await call(client, { agent: "demo-agent", text: GOOD })), /Invisible characters/);
});

test("merged learnings show under Crew learnings in get_skill and the prompt, and only then", async () => {
  const { skill, bodies } = fakeSkill();
  for (const learnings of [undefined, "# Crew learnings for demo-agent\n\n## Suggestion (2026-12-30)\n\n```text\nCount twice.\n```\n"]) {
    const server = createServer({ catalog: catalogOf({ ...skill, learnings }), fetcher: new Fetcher({ cacheDir: tempDir("cache"), fetchImpl: fakeFetch(bodies) }), usage: new UsageLog(tempDir("data")) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const got = textOf(await client.callTool({ name: "get_skill", arguments: { name: "demo-agent" } }));
    const prompt = (await client.getPrompt({ name: "demo-agent", arguments: {} })).messages[0].content.text;
    for (const out of [got, prompt]) {
      assert.equal(/\n## Crew learnings\n/.test(out), Boolean(learnings));
      assert.equal(out.includes("Count twice."), Boolean(learnings));
    }
  }
});
